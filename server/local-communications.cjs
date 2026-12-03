'use strict';

const { createHash } = require('node:crypto');
const { FieldValue } = require('firebase-admin/firestore');
const { requireAdmin } = require('./local-admin-access.cjs');
const { ServiceError } = require('./request-service.cjs');
const { readBody } = require('./local-request-api.cjs');
const { createDeliveryService } = require('./delivery-service.cjs');

const messageKey = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const validUid = value => typeof value === 'string' && value.length <= 128 && /^[^/\x00-\x1f]+$/.test(value) && !['.','..'].includes(value);
const validJob = value => typeof value === 'string' && (messageKey.test(value) || /^(chat|appointment)-[a-f0-9]{64}$/.test(value));
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const invalid = () => new ServiceError('VALIDATION_FAILED',422);

function createChatService(store, now = Date.now) {
  async function send(actor, thread, from, body) {
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!validUid(thread) || typeof body.message_id !== 'string' || !messageKey.test(body.message_id) || !text || text.length > 2000) throw invalid();
    const receipt = 'chat_message_receipts/' + digest([thread,actor,from,body.message_id]);
    const job = 'chat-' + receipt.split('/').at(-1);
    const fingerprint = digest(text);
    const timestamp = now();
    return store.run(async tx => {
      const previous = await tx.get(receipt);
      if (previous) {
        if (previous.fingerprint !== fingerprint) throw new ServiceError('MESSAGE_CONFLICT',409);
        return { replayed:true, job };
      }
      const [profile, existing] = await Promise.all([tx.get('clients/' + thread), tx.get('chats/' + thread)]);
      if (!profile) throw new ServiceError('CHAT_UNAVAILABLE',404);
      const entry = { id:job, from, text, at:timestamp };
      const metadata = { client_uid:thread, last_message:from === 'admin' ? '🔧 ' + text : text, last_at:FieldValue.serverTimestamp(),
        ...(from === 'admin' ? { unread_by_client:true, unread_by_admin:false } : { unread_by_admin:true }) };
      const path = 'chats/' + thread;
      const messages = [...(Array.isArray(existing?.messages) ? existing.messages : []),entry];
      if (existing) tx.update(path,{ ...metadata,messages });
      else tx.create(path,{ ...metadata,messages,
        client_name:[profile.prenom,profile.nom].filter(Boolean).join(' '),client_email:profile.email || '' });
      tx.create(receipt,{ fingerprint,created_at:new Date(timestamp).toISOString() });
      tx.create('request_outbox/' + job,{
        kind:from === 'admin' ? 'chat_reply' : 'chat_message', created_at:new Date(timestamp).toISOString(),
        admin_notification:{ state:'pending',idempotency_key:job }
      });
      return { replayed:false, job };
    });
  }
  return { send };
}

function createLocalCommunicationsApi(store) {
  const chat = createChatService(store);
  const delivery = createDeliveryService(store);
  return async (req,res,path) => {
    const reply = (status,body) => res.writeHead(status,{ 'Content-Type':'application/json','Cache-Control':'no-store' }).end(JSON.stringify(body));
    try {
      const origin = 'http://' + req.headers.host;
      if (req.headers['sec-fetch-site'] === 'cross-site' || req.headers.origin && req.headers.origin !== origin) throw new ServiceError('ORIGIN_REJECTED',403);
      const authorization = req.headers.authorization;
      if (!authorization || authorization.length > 8192 || !/^Bearer \S+$/.test(authorization)) throw new ServiceError('AUTH_REQUIRED',401);
      const actor = await store.verifyToken(authorization.slice(7)).catch(() => null);
      if (!validUid(actor?.uid)) throw new ServiceError('AUTH_REQUIRED',401);
      const admin = path !== 'client-chat';
      if (admin) await requireAdmin(store,actor,path === 'deliveries' ? 'gestionnaire' : 'support');
      if (req.method === 'GET' && path === 'deliveries') {
        const after = new URL(req.url,origin).searchParams.get('after');
        if (after && !validJob(after)) throw invalid();
        return reply(200,await delivery.list(after));
      }
      if (req.method !== 'POST') throw new ServiceError('METHOD_NOT_ALLOWED',405);
      if (req.headers.origin !== origin) throw new ServiceError('ORIGIN_REJECTED',403);
      if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')) throw new ServiceError('JSON_REQUIRED',415);
      const body = await readBody(req);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid();
      if (path === 'deliveries') {
        if (!validJob(body.id) || Object.keys(body).length !== 1) throw invalid();
        return reply(200,{ state:await delivery.deliver(body.id,{ retry:true,operator:actor.uid }) });
      }
      if (Object.keys(body).some(key => !(admin ? ['uid','message_id','text'] : ['message_id','text']).includes(key))) throw invalid();
      const result = await chat.send(actor.uid,admin ? body.uid : actor.uid,admin ? 'admin' : 'client',body);
      reply(result.replayed ? 200 : 201,{ saved:true });
      delivery.dispatch(result.job);
    } catch (error) {
      return reply(error instanceof ServiceError ? error.status : 503,{ error:error instanceof ServiceError ? error.code : 'COMMUNICATION_UNAVAILABLE' });
    }
  };
}

module.exports = { createChatService, createLocalCommunicationsApi };
