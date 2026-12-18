'use strict';

const { createHash } = require('node:crypto');
const { FieldValue } = require('firebase-admin/firestore');
const { ServiceError } = require('./request-service.cjs');
const { checkAdmin } = require('./local-admin-access.cjs');
const { validBookingDate } = require('./booking-policy.cjs');

const bad = (code,status = 422) => { throw new ServiceError(code,status); };
const validId = value => typeof value === 'string' && /^[\w-]{1,180}$/.test(value);

async function assignLegacyRecord(store,actor,body) {
  const { collection,id,mechanic_id,chosen } = body;
  const { date = '',time_slot = '',note = '' } = body;
  if (!['appointments','leads'].includes(collection) || !validId(id) || (chosen === true ? collection !== 'appointments' : !validId(mechanic_id)) ||
      typeof date !== 'string' || date && !validBookingDate(date,new Date().toISOString()) ||
      !['','matin','aprem','soir'].includes(time_slot) || typeof note !== 'string' || note.length > 2000) bad('ASSIGNMENT_INVALID');
  const key = 'assignment-' + createHash('sha256').update(collection + '/' + id).digest('hex');
  const sourcePath = collection + '/' + id;
  const jobPath = 'jobs/' + key;
  const oldJobs = await store.db.collection('jobs').where('source','==',collection).where('source_id','==',id).limit(2).get();
  try {
    const result = await commitAssignment();
    return result;
  } catch (error) {
    if (error.code === 'ASSIGNMENT_REVIEW') {
      await store.db.doc('admin_operation_errors/' + key).set({ code:error.code,source:collection,source_id:id,
        updated_at:new Date().toISOString() });
    }
    throw error;
  }

  function commitAssignment() {
    return store.run(async tx => {
      const [operator,record,job] = await Promise.all([tx.get('admins/' + actor.uid),tx.get(sourcePath),tx.get(jobPath)]);
      checkAdmin(actor,operator,'gestionnaire');
      if (!record) bad('ASSIGNMENT_SOURCE_MISSING',404);
      const previouslyLinked = oldJobs.docs.filter(doc => doc.id !== key);
      if (previouslyLinked.length > 1 || (job && previouslyLinked.length)) bad('ASSIGNMENT_REVIEW',409);
      const proposed = chosen ? record.mechanic_id : mechanic_id;
      if (!validId(proposed)) bad('ASSIGNMENT_INVALID');
      if (job) {
        if (job.mechanic_id !== proposed || record.assignment_id !== key || !record.job_created) bad('ASSIGNMENT_REVIEW',409);
        return { id:key,replayed:true,has_account:Boolean(job.mechanic_owner_uid) };
      }
      if (previouslyLinked.length) {
        const id = previouslyLinked[0].id;
        const legacy = await tx.get('jobs/' + id);
        if (!['nouveau','en_attente','en_traitement','a_rappeler','confirme','assigne'].includes(record.status)) bad('ASSIGNMENT_REVIEW',409);
        if (legacy?.mechanic_id !== proposed || (record.assignment_id && record.assignment_id !== id)) bad('ASSIGNMENT_REVIEW',409);
        tx.update(sourcePath,marker(record,legacy,id));
        return { id,replayed:true,has_account:Boolean(legacy.mechanic_owner_uid) };
      }
      if (record.job_created || record.assignment_id) bad('ASSIGNMENT_REVIEW',409);
      if (!['nouveau','en_attente','en_traitement','a_rappeler','confirme'].includes(record.status)) bad('ASSIGNMENT_UNAVAILABLE',409);
      const mechanic = await tx.get('mechanics_public/' + proposed);
      if (!mechanic) bad('ASSIGNMENT_PRO_MISSING',404);
      const starts = chosen ? record.date : date;
      const slot = chosen ? record.time_slot : time_slot;
      if (starts && !validBookingDate(starts,new Date().toISOString())) bad('ASSIGNMENT_INVALID');
      const payload = {
        mechanic_id:proposed, mechanic_name:mechanic.name || '', mechanic_owner_uid:mechanic.owner_uid || '',
        client_name:record.client_name || [record.client_prenom,record.client_nom].filter(Boolean).join(' '),
        client_phone:record.client_phone || '',client_email:record.client_email || '',client_address:record.address || record.client_address || '',
        vehicle_type:record.vehicle_type || '',vehicle_make:record.vehicle_make || '',vehicle_model:record.vehicle_model || '',vehicle_year:record.vehicle_year || '',
        problem:record.problem || '',description:record.description || '',admin_note:note,date:starts || '',time_slot:slot || '',
        booking_code:record.booking_code || 'GZ-' + key.slice(-10).toUpperCase(),status:'envoye',
        timeline:[{ status:'envoye',at:new Date().toISOString(),by:actor.email || '',note }],
        source:collection,source_id:id,assigned_by:actor.email || '',assigned_by_uid:actor.uid,
        created_at:FieldValue.serverTimestamp(), updated_at:FieldValue.serverTimestamp()
      };
      tx.create(jobPath,payload);
      tx.update(sourcePath,marker(record,payload,key));
      return { id:key,replayed:false,has_account:Boolean(payload.mechanic_owner_uid) };
    });
  }
}

async function confirmLegacyAppointment(store,actor,{ id, details }) {
  if (details !== undefined && (!details || typeof details !== 'object' || Array.isArray(details) ||
    Object.entries(details).some(([key,value]) => !['garage_address','price','confirmation_note'].includes(key) ||
      typeof value !== 'string' || value.length > 500))) bad('APPOINTMENT_INVALID');
  if (!validId(id)) bad('APPOINTMENT_INVALID');
  const path = 'appointments/' + id;
  const job = 'appointment-' + createHash('sha256').update(id).digest('hex');
  return store.run(async tx => {
    const [operator,record,notification] = await Promise.all([
      tx.get('admins/' + actor.uid),tx.get(path),tx.get('request_outbox/' + job)
    ]);
    checkAdmin(actor,operator,'gestionnaire');
    if (!record) bad('ASSIGNMENT_SOURCE_MISSING',404);
    if (record.status === 'confirme' && notification) {
      if (details) tx.update(path,details);
      return { job,replayed:true };
    }
    if (!['en_attente','assigne','confirme'].includes(record.status)) bad('ASSIGNMENT_UNAVAILABLE',409);
    if (!validBookingDate(record.date,new Date().toISOString())) bad('APPOINTMENT_INVALID');
    if (record.client_uid && record.status !== 'confirme') {
      const { createRequestService } = require('./request-service.cjs');
      const { loadLocalSecret } = require('./local-request-api.cjs');
      const scope = createRequestService({ store,secret:loadLocalSecret() }).scopeFor('uid',record.client_uid);
      const rights = await tx.get('request_entitlements/'+scope);
      const { active } = require('./membership-state.cjs').entitlementStatus(rights,Date.now());
      await require('./reward-ledger.cjs').bookingReward(tx,record.client_uid,'appointment:'+id,'confirmed',active,new Date().toISOString());
    }
    const update = { ...details,status:'confirme',updated_at:FieldValue.serverTimestamp() };
    tx.update(path,update);
    if (!notification) tx.create('request_outbox/' + job,{
      kind:'appointment_confirmation',created_at:new Date().toISOString(),
      admin_notification:{ state:record.confirmation_sent ? 'sent' : 'pending',idempotency_key:job }
    });
    return { job,replayed:false };
  });
}

function marker(record,job,id) {
  return {
    status:record.status === 'confirme' ? 'confirme' : 'assigne',
    job_created:true,assignment_id:id,
    assigned_mechanic_id:job.mechanic_id,assigned_mechanic_name:job.mechanic_name || ''
  };
}

async function cancelLegacyAppointment(store,actor,{ id }) {
  if (!validId(id)) bad('APPOINTMENT_INVALID');
  return store.run(async tx => {
    const path = 'appointments/'+id;
    checkAdmin(actor,await tx.get('admins/'+actor.uid),'gestionnaire');
    const record = await tx.get(path);
    if (!record) bad('ASSIGNMENT_SOURCE_MISSING',404);
    if (record.status === 'annule') return { replayed:true };
    if (!['en_attente','assigne','confirme'].includes(record.status)) bad('ASSIGNMENT_UNAVAILABLE',409);
    const jobPath = 'request_outbox/appointment-'+createHash('sha256').update(id).digest('hex');
    const job = await tx.get(jobPath);
    await require('./reward-ledger.cjs').bookingReward(tx,record.client_uid,'appointment:'+id,'cancelled',false,new Date().toISOString());
    tx.update(path,{ status:'annule',updated_at:FieldValue.serverTimestamp() });
    if (job && job.admin_notification?.state !== 'sent') tx.update(jobPath,{ admin_notification:{ ...job.admin_notification,state:'cancelled' } });
    return { replayed:false };
  });
}

module.exports = { assignLegacyRecord,confirmLegacyAppointment,cancelLegacyAppointment };
