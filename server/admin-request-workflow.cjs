'use strict';

const { randomUUID } = require('node:crypto');
const { validateSubmission, ContractError } = require('../contracts/requests-v1.cjs');
const { ServiceError } = require('./request-service.cjs');
const { validBookingDate } = require('./booking-policy.cjs');

function availableActions(record, uid) {
  const stage = record.workflow?.stage;
  if (record.deleted_at || !['received', 'needs_information', 'ready_for_quote', 'processing', 'proposal_available'].includes(stage)) return [];
  if (record.operations?.assigned_uid !== uid) return ['assign'];
  const actions = ['save_details'];
  if (record.eligibility?.decision !== 'allowed') return actions;
  const appointment = record.appointment?.state;
  if (['none', 'requested'].includes(appointment)) {
    actions.push('request_info');
    if (['received', 'needs_information'].includes(stage)) actions.push('start');
    if (['processing', 'ready_for_quote', 'proposal_available'].includes(stage)) actions.push('publish_quote', 'plan_appointment');
  }
  if (appointment === 'pending' && record.appointment.details) actions.push('plan_appointment', 'confirm_appointment');
  if (['requested', 'pending', 'confirmed'].includes(appointment)) actions.push('cancel_appointment');
  return actions;
}

function requiredText(value, field, max = 2000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new ServiceError('VALIDATION_FAILED', 422, field);
  return value.trim();
}

function normalizeDetails(record, details) {
  const contact = details?.contact;
  const secondary = record.customer.secondary_contact;
  try {
    return validateSubmission({
      schema_version: record.schema_version, submission_id: record.submission_id, kind: record.kind,
      entry: record.entry, need: record.need, appointment_preference: record.kind === 'appointment' && record.appointment_preference
        ? { professional_id: record.appointment_preference.professional_id, date: record.appointment_preference.date, slot: record.appointment_preference.slot } : null,
      customer: { first_name: record.customer.first_name, last_name: record.customer.last_name, contact,
        secondary_contact: secondary?.channel === contact?.channel ? null : secondary },
      location: details?.location,
      vehicle: details?.vehicle == null ? null : { ...details.vehicle, vehicle_id: record.vehicle?.vehicle_id ?? null }
    });
  } catch (error) {
    if (error instanceof ContractError) throw new ServiceError('VALIDATION_FAILED', 422, error.field);
    throw error;
  }
}

function appointmentDetails(body, instant) {
  const date = requiredText(body.date, 'date', 10);
  const time = requiredText(body.time, 'time', 5);
  if (!validBookingDate(date, instant)) {
    throw new ServiceError('VALIDATION_FAILED', 422, 'date');
  }
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new ServiceError('VALIDATION_FAILED', 422, 'time');
  return { date, time, garage: requiredText(body.garage, 'garage', 120) };
}

async function processAdminRequest(store, id, admin, body, date = new Date().toISOString()) {
  if (!body || !Number.isSafeInteger(body.revision) || body.revision < 0 || typeof body.action !== 'string') {
    throw new ServiceError('VALIDATION_FAILED', 422, 'action');
  }
  return store.run(async tx => {
    const path = `requests_v1/${id}`;
    const record = await tx.get(path);
    if (!record || record.deleted_at) throw new ServiceError('REQUEST_UNAVAILABLE', 404);
    const revision = record.client_revision ?? 0;
    if (body.revision !== revision) throw new ServiceError('REQUEST_CHANGED', 409);
    if (!availableActions(record, admin.uid).includes(body.action)) throw new ServiceError('ACTION_UNAVAILABLE', 409);
    const changes = { client_revision: revision + 1, updated_at: date };
    const workflow = { ...record.workflow };
    const operations = { ...record.operations, last_actor_uid: admin.uid, last_action: body.action, last_action_at: date };
    switch (body.action) {
      case 'assign':
        operations.assigned_uid = admin.uid;
        operations.assigned_name = admin.name;
        break;
      case 'save_details': {
        const input = normalizeDetails(record, body);
        Object.assign(changes, { customer: input.customer, location: input.location, vehicle: input.vehicle });
        workflow.missing = (workflow.missing || []).filter(item => item !== 'vehicle' && item !== 'contact');
        if (!input.vehicle?.make || !input.vehicle.model) workflow.missing.push('vehicle');
        break;
      }
      case 'request_info':
        workflow.stage = 'needs_information';
        workflow.information_request = requiredText(body.message, 'message');
        break;
      case 'start':
        normalizeDetails(record, { contact: record.customer.contact, location: record.location, vehicle: record.vehicle });
        workflow.stage = 'processing';
        workflow.information_request = null;
        break;
      case 'publish_quote':
        normalizeDetails(record, { contact: record.customer.contact, location: record.location, vehicle: record.vehicle });
        workflow.stage = 'proposal_available';
        workflow.proposal = requiredText(body.message, 'message');
        break;
      case 'plan_appointment':
        normalizeDetails(record, { contact: record.customer.contact, location: record.location, vehicle: record.vehicle });
        changes.appointment = { ...record.appointment, state: 'pending',
          appointment_id: record.appointment.appointment_id || randomUUID(), details: appointmentDetails(body, date) };
        break;
      case 'confirm_appointment':
        if (!validBookingDate(record.appointment.details.date, date)) throw new ServiceError('VALIDATION_FAILED', 422, 'date');
        changes.appointment = { ...record.appointment, state: 'confirmed', appointment_id: record.appointment.appointment_id || randomUUID() };
        break;
      case 'cancel_appointment':
        changes.appointment = { ...record.appointment, state: 'cancelled', appointment_id: record.appointment.appointment_id || randomUUID() };
        break;
    }
    if (changes.appointment) {
      const outbox = 'request_outbox/'+id;
      const job = await tx.get(outbox);
      const reward = await require('./reward-ledger.cjs').bookingReward(tx,record.ownership?.client_uid,id,
        changes.appointment.state,record.eligibility?.basis === 'member',date);
      if (reward) {
        changes.reward = reward;
        if (job) tx.update(outbox,{ reward:{ ...job.reward, ...reward, state:reward.reversed ? 'reversed' : 'credited' } });
      }
    }
    if (body.action !== 'assign') workflow.reviewed_at ||= date;
    tx.update(path, { ...changes, operations, workflow });
  });
}

module.exports = { availableActions, processAdminRequest };
