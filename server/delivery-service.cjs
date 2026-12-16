'use strict';

const { randomUUID } = require('node:crypto');
const { FieldPath } = require('firebase-admin/firestore');

const jobPath = id => 'request_outbox/' + id;
const leaseTime = 30000;
const deliveriesByStore = new WeakMap();

async function drainDeliveries(db) {
  const pending = deliveriesByStore.get(db);
  while (pending?.size) await Promise.all(pending);
}

const retryable = (job, instant) => job.state === 'failed' || (job.state === 'sending' && (job.lease_until || 0) <= instant);

function createDeliveryService(store, { now = Date.now, transport } = {}) {
  // Local delivery sink. A receipt is durable and keyed by the original job.
  // A real provider must honor the same key before automatic replay is safe.
  const send = transport || (async (id, token) => store.run(async tx => {
    const [record, receipt] = await Promise.all([tx.get(jobPath(id)), tx.get('notification_delivery_receipts/' + id)]);
    if (record?.admin_notification?.state !== 'sending' || record.admin_notification.lease_token !== token) return;
    if (!receipt) tx.create('notification_delivery_receipts/' + id, {
      idempotency_key:record.admin_notification.idempotency_key, simulated:true, created_at:new Date(now()).toISOString()
    });
  }));

  async function deliver(id, { retry = false, operator = null } = {}) {
    const token = randomUUID();
    const claimed = await store.run(async tx => {
      const record = await tx.get(jobPath(id));
      const job = record?.admin_notification;
      const instant = now();
      if (!job || !(job.state === 'pending' || retry && retryable(job,instant))) return { acquired:false, state:job?.state || 'missing' };
      const next = { ...job, state:'sending', lease_token:token, lease_until:instant + leaseTime,
        attempts:(job.attempts || 0) + 1, last_attempt_at:new Date(instant).toISOString(), last_error:null,
        ...(operator ? { retried_by:operator } : {}) };
      tx.update(jobPath(id),{ admin_notification:next });
      return { acquired:true };
    });
    if (!claimed.acquired) return claimed.state;
    let failure;
    try { await send(id,token); }
    catch { failure = 'DELIVERY_FAILED'; }
    return store.run(async tx => {
      const job = (await tx.get(jobPath(id)))?.admin_notification;
      if (job?.state !== 'sending' || job.lease_token !== token) return job?.state || 'missing';
      const state = failure ? 'failed' : 'sent';
      const finished = new Date(now()).toISOString();
      tx.update(jobPath(id),{ admin_notification:{ ...job, state, lease_token:null, lease_until:null,
        last_error:failure || null, finished_at:finished } });
      return state;
    });
  }

  async function list(after = null) {
    let query = store.db.collection('request_outbox').where('admin_notification.state','in',['pending','failed','sending'])
      .orderBy(FieldPath.documentId());
    if (after) query = query.startAfter(after);
    const size = 25;
    const page = await query.limit(size + 1).get();
    const docs = page.docs.slice(0,size);
    const instant = now();
    return { deliveries:docs.map(doc => {
      const { kind = 'request', public_reference, admin_notification:job } = doc.data();
      return { id:doc.id, kind, reference:public_reference || null, state:job.state, attempts:job.attempts || 0,
        last_attempt_at:job.last_attempt_at || null, error:job.last_error === 'DELIVERY_FAILED' ? job.last_error : null,
        can_retry:job.state === 'pending' || retryable(job,instant) };
    }), next:page.size > size ? docs.at(-1).id : null };
  }
  function dispatch(id) {
    const key = store.db || store;
    let pending = deliveriesByStore.get(key);
    if (!pending) deliveriesByStore.set(key,pending = new Set());
    const attempt = deliver(id).catch(() => {});
    pending.add(attempt);
    void attempt.then(() => pending.delete(attempt));
  }
  return { deliver,dispatch,list };
}

module.exports = { createDeliveryService,drainDeliveries };
