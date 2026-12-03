'use strict';

const { email, phone } = require('../greaz-contact.js');

// Pure contract/adapters for GZ-05. No SDK, storage, endpoint or policy lookup.
const POINTS = ['home', 'price_checker', 'client_drawer', 'account', 'garage', 'maintenance_popup', 'maintenance_simulator'];
const KINDS = ['quotation', 'appointment', 'maintenance_support', 'purchase_support', 'consultation', 'insurance_support'];
const CATEGORIES = ['engine', 'battery', 'brakes', 'tires', 'climate', 'other', 'unknown'];
const STAGES = ['received', 'needs_information', 'ready_for_quote', 'processing', 'proposal_available', 'failed', 'closed'];
const APPOINTMENT_STATES = ['none', 'requested', 'pending', 'confirmed', 'completed', 'failed', 'cancelled'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

class ContractError extends Error {
  constructor(code, field) {
    super(`${code}: ${field}`); // No submitted value in errors.
    this.name = 'ContractError'; this.code = code; this.field = field;
  }
}
function fail(field, code = 'INVALID_FIELD') { throw new ContractError(code, field); }
function object(value, keys, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail(field);
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) fail(field, 'UNEXPECTED_FIELD');
    // JSON input is data only; avoid getters and prototype fields in direct calls.
    if (!Object.prototype.hasOwnProperty.call(Object.getOwnPropertyDescriptor(value, key), 'value')) fail(field);
  }
  return value;
}
function text(value, field, max, nullable = false) {
  if (value == null && nullable) return null;
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) fail(field);
  return value.trim();
}
function choice(value, allowed, field) { if (!allowed.includes(value)) fail(field); return value; }
function identifier(value, field, nullable = false) {
  const result = text(value, field, 128, nullable);
  if (result !== null && !/^[A-Za-z0-9_-]+$/.test(result)) fail(field);
  return result;
}
function contact(value, field) {
  object(value, ['channel', 'value'], field);
  const channel = choice(value.channel, ['phone', 'email'], `${field}.channel`);
  const raw = text(value.value, `${field}.value`, channel === 'email' ? 254 : 32);
  const result = channel === 'email' ? email(raw) : phone(raw);
  if (result === null) fail(`${field}.value`);
  return { channel, value: result };
}
function vehicle(value) {
  if (value == null) return null;
  object(value, ['vehicle_id', 'make', 'model', 'year', 'odometer_km'], 'vehicle');
  const result = {
    vehicle_id: identifier(value.vehicle_id, 'vehicle.vehicle_id', true),
    make: text(value.make, 'vehicle.make', 80, true),
    model: text(value.model, 'vehicle.model', 80, true),
    year: value.year == null ? null : value.year,
    odometer_km: value.odometer_km == null ? null : value.odometer_km
  };
  if (result.year !== null && (!Number.isInteger(result.year) || result.year < 1900 || result.year > 2100)) fail('vehicle.year');
  if (result.odometer_km !== null && (!Number.isInteger(result.odometer_km) || result.odometer_km < 0 || result.odometer_km > 2000000)) fail('vehicle.odometer_km');
  return Object.values(result).every(v => v === null) ? null : result;
}
function priceCheck(value, point, kind) {
  const field = 'entry.price_check';
  if (point !== 'price_checker' || kind !== 'quotation') fail(field);
  object(value, ['repair', 'repair_label', 'amount', 'range_min', 'range_max', 'source', 'mileage_band'], field);
  const money = (amount, name) => {
    if (!Number.isFinite(amount) || amount < 0.01 || amount > 1000000) fail(`${field}.${name}`);
    return Math.round(amount * 100) / 100;
  };
  const rangeMin = money(value.range_min, 'range_min');
  const rangeMax = money(value.range_max, 'range_max');
  if (rangeMin > rangeMax) fail(`${field}.range_max`);
  return {
    repair: identifier(value.repair, `${field}.repair`),
    repair_label: text(value.repair_label, `${field}.repair_label`, 120),
    amount: value.amount == null ? null : money(value.amount, 'amount'),
    range_min: rangeMin, range_max: rangeMax,
    source: choice(value.source, ['real', 'estimate'], `${field}.source`),
    mileage_band: value.mileage_band == null ? null : choice(value.mileage_band,
      ['0-50', '50-100', '100-150', '150-200', '200+'], `${field}.mileage_band`)
  };
}
function validateSubmission(input) {
  object(input, ['schema_version', 'submission_id', 'kind', 'entry', 'customer', 'need', 'location', 'vehicle', 'appointment_preference'], 'submission');
  if (input.schema_version !== 1) fail('schema_version', 'UNSUPPORTED_VERSION');
  if (typeof input.submission_id !== 'string' || !UUID.test(input.submission_id)) fail('submission_id');
  object(input.entry, ['point', 'professional_id', 'referral_code', 'price_check'], 'entry');
  object(input.customer, ['first_name', 'last_name', 'contact', 'secondary_contact'], 'customer');
  object(input.need, ['category', 'description'], 'need');
  object(input.location, ['sector', 'service_address'], 'location');
  object(input.location.sector, ['kind', 'value'], 'location.sector');
  const sectorKind = choice(input.location.sector.kind, ['city', 'postal_code'], 'location.sector.kind');
  let sectorValue = text(input.location.sector.value, 'location.sector.value', 120);
  if (sectorKind === 'postal_code') {
    const compact = sectorValue.replace(/\s/g, '').toUpperCase();
    if (!/^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTVWXYZ]\d[ABCEGHJ-NPRSTVWXYZ]\d$/.test(compact)) fail('location.sector.value');
    sectorValue = compact.slice(0, 3) + ' ' + compact.slice(3);
  }
  const category = input.need.category == null ? null : choice(input.need.category, CATEGORIES, 'need.category');
  const description = text(input.need.description, 'need.description', 2000, true);
  if (category === null && description === null) fail('need');
  const primary = contact(input.customer.contact, 'customer.contact');
  const secondary = input.customer.secondary_contact == null ? null : contact(input.customer.secondary_contact, 'customer.secondary_contact');
  if (secondary && secondary.channel === primary.channel) fail('customer.secondary_contact');
  let preference = null;
  if (input.appointment_preference != null) {
    const p = object(input.appointment_preference, ['professional_id', 'date', 'slot'], 'appointment_preference');
    const date = text(p.date, 'appointment_preference.date', 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) fail('appointment_preference.date');
    preference = {
      professional_id: identifier(p.professional_id, 'appointment_preference.professional_id'), date,
      slot: choice(p.slot, ['morning', 'afternoon', 'evening'], 'appointment_preference.slot')
    };
    if (input.kind !== 'appointment') fail('appointment_preference');
    if (input.entry.professional_id != null && input.entry.professional_id !== preference.professional_id) fail('entry.professional_id');
  }
  const entry = { point: choice(input.entry.point, POINTS, 'entry.point'), professional_id: identifier(input.entry.professional_id, 'entry.professional_id', true) };
  if (input.entry.referral_code != null) {
    const code = text(input.entry.referral_code, 'entry.referral_code', 32);
    if (!/^[A-Za-z0-9_-]+$/.test(code)) fail('entry.referral_code');
    entry.referral_code = code.toUpperCase();
  }
  if (input.entry.price_check != null) entry.price_check = priceCheck(input.entry.price_check, entry.point, input.kind);
  return {
    schema_version: 1, submission_id: input.submission_id.toLowerCase(),
    kind: choice(input.kind, KINDS, 'kind'),
    entry,
    customer: {
      first_name: text(input.customer.first_name, 'customer.first_name', 80),
      ...(input.customer.last_name == null ? {} : { last_name: text(input.customer.last_name, 'customer.last_name', 80) }),
      contact: primary, secondary_contact: secondary
    },
    need: { category, description },
    location: { sector: { kind: sectorKind, value: sectorValue }, service_address: text(input.location.service_address, 'location.service_address', 500, true) },
    vehicle: vehicle(input.vehicle), appointment_preference: preference
  };
}

// SERVER-ONLY assembler: context must come from verified Auth/policy services,
// never from request.body. It does not implement authorization or idempotency.
function createRecord(input, context) {
  const submission = validateSubmission(input);
  object(context, ['request_id', 'public_reference', 'client_uid', 'eligibility', 'now'], 'server_context');
  const requestId = identifier(context.request_id, 'server_context.request_id');
  const publicReference = text(context.public_reference, 'server_context.public_reference', 27);
  if (!/^GZ-[A-Z0-9]{8,24}$/.test(publicReference)) fail('server_context.public_reference');
  const now = text(context.now, 'server_context.now', 24);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(now) || !Number.isFinite(Date.parse(now)) || new Date(now).toISOString() !== now) fail('server_context.now');
  const policy = object(context.eligibility, ['decision', 'basis', 'policy_version'], 'server_context.eligibility');
  choice(policy.decision, ['allowed', 'requires_membership', 'unverified'], 'server_context.eligibility.decision');
  choice(policy.basis, ['first_free', 'member', 'none', 'unknown'], 'server_context.eligibility.basis');
  if ((policy.decision === 'allowed' && !['first_free', 'member'].includes(policy.basis))
    || (policy.decision === 'requires_membership' && policy.basis !== 'none')
    || (policy.decision === 'unverified' && policy.basis !== 'unknown')) fail('server_context.eligibility');
  const uid = text(context.client_uid, 'server_context.client_uid', 128, true);
  return {
    schema_version: 1, request_id: requestId, public_reference: publicReference,
    submission_id: submission.submission_id, kind: submission.kind, entry: submission.entry,
    customer: submission.customer, need: submission.need, location: submission.location,
    vehicle: submission.vehicle, appointment_preference: submission.appointment_preference,
    ownership: { client_uid: uid, link_state: uid ? 'authenticated' : 'unclaimed' },
    eligibility: { decision: policy.decision, basis: policy.basis, policy_version: text(policy.policy_version, 'server_context.eligibility.policy_version', 80), checked_at: policy.decision === 'unverified' ? null : now },
    workflow: { stage: 'received', missing: submission.vehicle ? [] : ['vehicle'], reviewed_at: null },
    appointment: { state: submission.kind === 'appointment' ? 'requested' : 'none', appointment_id: null },
    notifications: { admin: 'pending' }, created_at: now, updated_at: now
  };
}

const STATUS_LABELS = {
  received: 'Demande reçue', needs_information: 'Informations à préciser',
  ready_for_quote: 'Prête à chiffrer', processing: 'En traitement', proposal_available: 'Options prêtes',
  failed: 'Traitement interrompu', closed: 'Fermée', awaiting_membership: 'En attente d’adhésion',
  eligibility_check: 'Admissibilité à vérifier', unknown: 'État à vérifier'
};
function viewState(record) {
  const stage = record.workflow?.stage;
  const decision = record.eligibility?.decision;
  if (!STAGES.includes(stage)) return 'unknown';
  if (stage === 'closed' || stage === 'failed') return stage;
  if (decision === 'requires_membership') return 'awaiting_membership';
  if (decision === 'unverified') return 'eligibility_check';
  return decision === 'allowed' ? stage : 'unknown';
}
function canManageRequest(record) {
  return !record.deleted_at && record.workflow?.stage === 'received' && !record.workflow.reviewed_at
    && ['none', 'requested'].includes(record.appointment?.state);
}
function toClientSummary(record, { detail = false } = {}) {
  const state = viewState(record);
  const chosen = record.customer?.contact;
  const appointment = record.appointment?.state;
  const masked = typeof chosen?.value !== 'string' ? null
    : chosen.channel === 'phone' && chosen.value.length >= 2 ? '***' + chosen.value.slice(-2)
    : chosen.channel === 'email' && chosen.value.includes('@') ? chosen.value.slice(0, 1) + '***@***' : null;
  return {
    request_id: record.request_id, public_reference: record.public_reference,
    state, label: STATUS_LABELS[state], missing: Array.isArray(record.workflow?.missing) ? [...record.workflow.missing] : [],
    contact: masked ? { channel: chosen.channel, masked_value: masked } : null,
    appointment_state: APPOINTMENT_STATES.includes(appointment) ? appointment : 'unknown',
    ...(detail ? {
      updated_at: record.updated_at,
      need: record.need,
      vehicle_label: [record.vehicle?.year, record.vehicle?.make, record.vehicle?.model].filter(Boolean).join(' '),
      appointment_id: record.appointment?.appointment_id ?? null
    } : {}),
    ...(['consultation','insurance_support','purchase_support','maintenance_support'].includes(record.kind) ? { service_kind:record.kind } : {}),
    ...(record.entry?.point === 'maintenance_simulator' ? { entry_point:record.entry.point } : {}),
    ...(record.ownership?.client_uid && record.eligibility?.decision === 'allowed' &&
      ['quotation', 'appointment'].includes(record.kind) &&
      ['received', 'ready_for_quote', 'processing', 'proposal_available'].includes(record.workflow?.stage) &&
      ['none', 'requested'].includes(appointment) ? { can_book: true, booking_revision: record.client_revision ?? 0 } : {}),
    ...(record.appointment_preference?.professional_name && ['requested', 'pending'].includes(appointment) ? {
      appointment_preference: {
        professional_id: record.appointment_preference.professional_id,
        professional_name: record.appointment_preference.professional_name,
        date: record.appointment_preference.date, slot: record.appointment_preference.slot,
        service_type: record.appointment_preference.service_type
      }
    } : {}),
    ...(state === 'needs_information' && record.workflow.information_request ? { information_request: record.workflow.information_request } : {}),
    ...(state === 'proposal_available' && record.workflow.proposal ? { proposal: record.workflow.proposal } : {}),
    ...(['pending', 'confirmed', 'completed', 'cancelled'].includes(appointment) && record.appointment.details ? {
      appointment_details: { date: record.appointment.details.date, time: record.appointment.details.time, garage: record.appointment.details.garage }
    } : {}),
    ...(canManageRequest(record) ? { editable: true, revision: record.client_revision ?? 0 } : {}),
    ...(Number.isSafeInteger(record.reward?.points) && record.reward.points > 0 ? { reward: { points: record.reward.points } } : {})
  };
}
function customerDisplayName(customer) {
  return [customer.first_name, customer.last_name].filter(Boolean).join(' ');
}

function toLegacyLead(record, capabilities = {}) {
  const primary = record.customer.contact, secondary = record.customer.secondary_contact;
  if (capabilities.single_contact !== true && secondary === null) fail('compatibility.single_contact', 'UNSUPPORTED_CONSUMER');
  if (capabilities.incomplete_vehicle !== true && (!record.vehicle || !record.vehicle.make || !record.vehicle.model || !record.vehicle.year)) fail('compatibility.incomplete_vehicle', 'UNSUPPORTED_CONSUMER');
  const state = viewState(record);
  const mapping = { received: 'nouveau', needs_information: 'attente_informations', ready_for_quote: 'en_traitement', processing: 'en_traitement', proposal_available: 'traite', failed: 'echec', closed: 'ferme', awaiting_membership: 'attente_abonnement', eligibility_check: 'admissibilite_a_verifier' };
  if (!mapping[state]) fail('workflow.stage', 'UNSUPPORTED_STATE');
  if (capabilities.explicit_states !== true && !['nouveau', 'en_traitement', 'traite', 'ferme'].includes(mapping[state])) fail('compatibility.explicit_states', 'UNSUPPORTED_CONSUMER');
  if (capabilities.iso_timestamps !== true) fail('compatibility.iso_timestamps', 'UNSUPPORTED_CONSUMER');
  const contacts = [primary, secondary].filter(Boolean);
  return {
    schema_version: 1, request_id: record.request_id,
    type: 'client', source: { home: 'conciergerie', account: 'conciergerie', price_checker: 'conciergerie', client_drawer: 'formulaire', garage: 'reservation_directe', maintenance_popup: 'popup-auto', maintenance_simulator: 'simulateur' }[record.entry.point],
    entry_point: record.entry.point, request_kind: record.kind,
    client_name: customerDisplayName(record.customer),
    client_email: contacts.find(item => item.channel === 'email')?.value ?? null,
    client_phone: contacts.find(item => item.channel === 'phone')?.value ?? null,
    contact_pref: primary.channel === 'phone' ? 'phone' : 'email',
    sector: { ...record.location.sector }, address: record.location.service_address,
    vehicle_id: record.vehicle?.vehicle_id ?? null,
    vehicle_make: record.vehicle?.make ?? null, vehicle_model: record.vehicle?.model ?? null,
    vehicle_year: record.vehicle?.year ?? null, vehicle_km: record.vehicle?.odometer_km ?? null,
    problem: { engine: 'Moteur', battery: 'Batterie', brakes: 'Freins', tires: 'Pneus', climate: 'Climatisation', other: 'Autre', unknown: 'À préciser' }[record.need.category] || 'À préciser', description: record.need.description,
    booking_code: record.public_reference, status: mapping[state],
    client_uid: record.ownership.client_uid, created_at: record.created_at,
    ...(record.entry.referral_code ? { referral_code: record.entry.referral_code } : {})
  };
}
function toNotificationModel(record) {
  const summary = toClientSummary(record);
  return {
    version: 1, reference: record.public_reference, state: summary.state, state_label: summary.label,
    customer_name: customerDisplayName(record.customer),
    contact: { label: record.customer.contact.channel === 'phone' ? 'Téléphone choisi' : 'Courriel choisi', value: record.customer.contact.value },
    sector: record.location.sector.value,
    service_address: record.location.service_address,
    vehicle_label: record.vehicle ? [record.vehicle.year, record.vehicle.make, record.vehicle.model].filter(v => v != null).join(' ') || 'À préciser' : 'À préciser',
    need: record.need.description || record.need.category,
    action: summary.state === 'awaiting_membership' ? 'Activation de l’adhésion requise' : summary.state === 'eligibility_check' ? 'Vérifier la prise en charge' : 'Qualifier le besoin'
  };
}

// Historical read view. No ownership/eligibility proof is inferred from old fields.
function readLegacyLead(id, raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('legacy');
  const string = value => typeof value === 'string' && value.trim() ? value.trim() : null;
  const issues = [];
  const candidates = [];
  for (const [channel, value] of [['phone', raw.client_phone], ['email', raw.client_email]]) {
    if (!string(value)) continue;
    try { candidates.push(contact({ channel, value }, 'legacy.contact')); }
    catch { issues.push('invalid_' + channel); }
  }
  const preference = ['phone', 'sms'].includes(raw.contact_pref) ? 'phone' : raw.contact_pref === 'email' ? 'email' : null;
  const chosen = preference ? candidates.find(item => item.channel === preference) || null : candidates.length === 1 ? candidates[0] : null;
  if (!chosen) issues.push(preference ? 'contact_preference_unavailable' : candidates.length > 1 ? 'contact_choice_unknown' : 'contact_missing');
  const states = { nouveau: 'received', attente_informations: 'needs_information', en_traitement: 'processing', traite: 'proposal_available', echec: 'failed', ferme: 'closed', attente_abonnement: 'awaiting_membership', admissibilite_a_verifier: 'eligibility_check' };
  const rawStatus = string(raw.status);
  const state = Object.prototype.hasOwnProperty.call(states, rawStatus) ? states[rawStatus] : 'unknown';
  if (state === 'unknown') issues.push('status_unknown');
  const make = string(raw.vehicle_make), model = string(raw.vehicle_model);
  const yearNumber = raw.vehicle_year == null || raw.vehicle_year === '' ? null : Number(raw.vehicle_year);
  const year = Number.isInteger(yearNumber) && yearNumber >= 1900 && yearNumber <= 2100 ? yearNumber : null;
  if (!make || !model || !year) issues.push('vehicle_incomplete');
  // The old address is not evidence of a city/postal-code sector.
  issues.push('sector_unverified');
  return {
    format: 'legacy', legacy_document_id: text(id, 'legacy.id', 1500),
    public_reference: string(raw.booking_code),
    customer: { display_name: string(raw.client_name) || string(raw.client_prenom), contact: chosen, available_contacts: candidates },
    location: { sector: null, service_address: string(raw.address) || string(raw.client_address) },
    vehicle: make || model || year ? { make, model, year } : null,
    need: { legacy_problem: string(raw.problem), description: string(raw.description) },
    source: string(raw.source),
    status: { state, raw: rawStatus, label: STATUS_LABELS[state] },
    ownership: { legacy_client_uid: string(raw.client_uid), link_state: 'legacy_unverified' },
    eligibility: { decision: 'unverified', basis: 'unknown' },
    issues
  };
}

module.exports = { validateSubmission, createRecord, toClientSummary, canManageRequest, toLegacyLead, toNotificationModel, readLegacyLead, customerDisplayName, ContractError, POINTS, KINDS, CATEGORIES, STAGES };
