const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  validateSubmission, createRecord, toClientSummary, toLegacyLead,
  toNotificationModel, readLegacyLead, ContractError
} = require('../contracts/requests-v1.cjs');

function input() {
  return {
    schema_version: 1, submission_id: '00000000-0000-4000-8000-000000000001', kind: 'quotation',
    entry: { point: 'home' },
    customer: { first_name: 'Camille', contact: { channel: 'email', value: 'camille@example.test' } },
    need: { category: 'brakes' }, location: { sector: { kind: 'city', value: 'Montréal' } }, vehicle: null
  };
}
function context() {
  return {
    request_id: 'server-request-1', public_reference: 'GZ-TEST0001', client_uid: null,
    eligibility: { decision: 'allowed', basis: 'first_free', policy_version: 'pending-business-counting-v1' },
    now: '2026-11-24T15:00:00.000Z'
  };
}
const capabilities = { single_contact: true, incomplete_vehicle: true, explicit_states: true, iso_timestamps: true };

test('five specified examples validate and keep contact, ownership and eligibility distinct', () => {
  const examples = JSON.parse(fs.readFileSync(path.join(__dirname, '../test-support/request-examples.json'), 'utf8'));
  assert.deepEqual(examples.map(item => item.case), ['email_only', 'phone_only', 'missing_vehicle', 'returning_member', 'awaiting_membership']);
  for (const example of examples) {
    const record = createRecord(example.submission, example.server_context);
    assert.deepEqual(record, example.record);
    assert.deepEqual(toClientSummary(record), example.client_summary);
    assert.equal(record.customer.secondary_contact, null);
    const legacy = toLegacyLead(record, capabilities);
    const notification = toNotificationModel(record);
    assert.equal(legacy.booking_code, record.public_reference);
    assert.equal(notification.contact.value, record.customer.contact.value);
    assert.ok(legacy.client_phone !== null || legacy.client_email !== null);
    assert.notEqual(legacy.client_phone, '');
    assert.notEqual(legacy.client_email, '');
    assert.doesNotMatch(JSON.stringify(example.client_summary), /client_uid|submission_id|link_token|claim_token|camille@example/);
  }
  assert.equal(examples[1].record.customer.contact.value, '+15145551234');
  assert.equal(examples[2].record.vehicle, null);
  assert.deepEqual(examples[2].record.workflow.missing, ['vehicle']);
  assert.equal(examples[3].record.ownership.link_state, 'authenticated');
  assert.equal(examples[3].record.eligibility.basis, 'member');
  assert.equal(examples[4].client_summary.state, 'awaiting_membership');
  assert.equal(toLegacyLead(examples[4].record, capabilities).status, 'attente_abonnement');
});

test('required fields cannot be satisfied by empty placeholders or ambiguous contact', () => {
  const mutations = [
    s => { s.customer.first_name = '  '; }, s => { s.customer.contact.value = ''; },
    s => { s.customer.contact.channel = 'both'; }, s => { s.customer.contact.value = 'invalid'; },
    s => { s.location.sector.value = ''; }, s => { delete s.location; },
    s => { s.need = {}; }, s => { s.need.description = ' '; s.need.category = null; },
    s => { s.submission_id = 'GZ-TEST0001'; }, s => { s.schema_version = 2; },
    s => { s.need.description = 'x'.repeat(2001); }, s => { s.vehicle = { year: '2020' }; },
    s => { s.vehicle = { year: 1800 }; }, s => { s.vehicle = { odometer_km: -1 }; }
  ];
  for (const mutate of mutations) {
    const submission = input(); mutate(submission);
    assert.throws(() => validateSubmission(submission), ContractError);
  }
});

test('client-supplied identity, entitlement, states and access tokens are rejected', () => {
  for (const field of ['client_uid', 'is_member', 'is_first_free', 'status', 'ownership', 'eligibility', 'public_reference', 'claim_token', 'role']) {
    assert.throws(() => validateSubmission({ ...input(), [field]: 'secret-value' }), error => {
      assert.equal(error.code, 'UNEXPECTED_FIELD');
      assert.doesNotMatch(error.message, /secret-value/);
      return true;
    });
  }
  const submission = input();
  submission.customer.uid = 'private-uid';
  assert.throws(() => validateSubmission(submission), /UNEXPECTED_FIELD/);
});

test('optional partner attribution is normalized and preserved without changing eligibility', () => {
  const submission = input();
  submission.entry.referral_code = ' tina2 ';
  submission.location.service_address = '123 rue Exemple, Laval';
  const record = createRecord(submission, context());
  assert.equal(record.entry.referral_code, 'TINA2');
  assert.equal(record.eligibility.basis, 'first_free');
  assert.equal(toLegacyLead(record, capabilities).referral_code, 'TINA2');
  assert.equal(toLegacyLead(record, capabilities).address, '123 rue Exemple, Laval');
  assert.equal(Object.hasOwn(validateSubmission(input()).entry, 'referral_code'), false);
  submission.entry.referral_code = '<invalid>';
  assert.throws(() => validateSubmission(submission), /entry.referral_code/);
});

test('price-check context survives a quote and stays scoped to that entry point', () => {
  const submission = input();
  submission.entry = { point: 'price_checker', price_check: {
    repair: 'freins_av', repair_label: 'Freins (avant)', amount: 475.25,
    range_min: 200, range_max: 400, source: 'estimate', mileage_band: '50-100'
  } };
  submission.vehicle = { make: 'Volkswagen', model: 'Tiguan', year: 2021, odometer_km: 82000 };
  const record = createRecord(submission, context());
  assert.deepEqual(record.entry.price_check, submission.entry.price_check);
  assert.equal(record.vehicle.make, 'Volkswagen');
  assert.equal(record.vehicle.odometer_km, 82000);
  assert.throws(() => validateSubmission({ ...submission, entry: { ...submission.entry, point: 'home' } }), /entry.price_check/);
  submission.entry.price_check.range_min = 600;
  assert.throws(() => validateSubmission(submission), /entry.price_check.range_max/);
});

test('normalization preserves data and does not mutate the supplied submission', () => {
  const submission = input();
  submission.customer.first_name = ' Camille ';
  submission.customer.last_name = ' Tremblay-Roy ';
  submission.customer.contact.value = 'Camille@EXAMPLE.TEST';
  submission.customer.secondary_contact = { channel: 'phone', value: '(514) 555-1234' };
  submission.location.sector = { kind: 'postal_code', value: 'h2x1y4' };
  const before = structuredClone(submission);
  const normalized = validateSubmission(submission);
  assert.deepEqual(submission, before);
  assert.equal(normalized.customer.first_name, 'Camille');
  assert.equal(normalized.customer.last_name, 'Tremblay-Roy');
  const record = createRecord(submission, context());
  assert.equal(toLegacyLead(record, capabilities).client_name, 'Camille Tremblay-Roy');
  assert.equal(toNotificationModel(record).customer_name, 'Camille Tremblay-Roy');
  assert.deepEqual(validateSubmission({ ...input(), customer: { ...input().customer, last_name: null } }), validateSubmission(input()));
  assert.equal(normalized.customer.contact.value, 'Camille@example.test');
  assert.equal(normalized.customer.secondary_contact.value, '+15145551234');
  assert.equal(normalized.location.sector.value, 'H2X 1Y4');
  assert.equal(normalized.location.service_address, null);
  assert.throws(() => validateSubmission({ ...submission, location: { sector: { kind: 'postal_code', value: 'D1D 1D1' } } }), /location.sector.value/);
  submission.customer.secondary_contact = { channel: 'email', value: 'second@example.test' };
  assert.throws(() => validateSubmission(submission), /customer.secondary_contact/);
});

test('arbitrary getters, prototypes, impossible dates and extra appointment fields are rejected', () => {
  const submission = input();
  Object.defineProperty(submission.customer, 'first_name', { enumerable: true, get() { throw new Error('must not execute'); } });
  assert.throws(() => validateSubmission(submission), ContractError);
  const polluted = Object.assign(Object.create({ client_uid: 'forged' }), input());
  assert.throws(() => validateSubmission(polluted), ContractError);
  const appointment = input(); appointment.kind = 'appointment'; appointment.entry = { point: 'garage', professional_id: 'garage-A' };
  appointment.appointment_preference = { professional_id: 'garage-A', date: '2026-11-25', slot: 'morning' };
  assert.equal(createRecord(appointment, context()).appointment.state, 'requested');
  appointment.appointment_preference.date = '2026-02-30';
  assert.throws(() => validateSubmission(appointment), /appointment_preference.date/);
  appointment.appointment_preference.date = '2026-11-25';
  appointment.appointment_preference.confirmed = true;
  assert.throws(() => validateSubmission(appointment), /UNEXPECTED_FIELD/);
});

test('unknown eligibility is explicit and cannot grant a free request', () => {
  const server = context();
  server.eligibility = { decision: 'unverified', basis: 'unknown', policy_version: 'pending' };
  const record = createRecord(input(), server);
  assert.equal(record.eligibility.checked_at, null);
  assert.equal(toClientSummary(record).state, 'eligibility_check');
  assert.equal(toLegacyLead(record, capabilities).status, 'admissibilite_a_verifier');
  assert.match(toNotificationModel(record).action, /Vérifier/);
  server.eligibility.decision = 'allowed';
  assert.throws(() => createRecord(input(), server), /eligibility/);
});

test('legacy projection fails explicitly for consumers that require both contacts or a full vehicle', () => {
  const record = createRecord(input(), context());
  assert.throws(() => toLegacyLead(record), /UNSUPPORTED_CONSUMER/);
  assert.throws(() => toLegacyLead(record, { single_contact: true }), /incomplete_vehicle/);
  record.eligibility = { decision: 'requires_membership', basis: 'none' };
  assert.throws(() => toLegacyLead(record, { single_contact: true, incomplete_vehicle: true }), /explicit_states/);
  assert.throws(() => toLegacyLead(record, { ...capabilities, iso_timestamps: false }), /iso_timestamps/);
  record.workflow.stage = 'unknown-live-status';
  assert.throws(() => toLegacyLead(record, capabilities), /UNSUPPORTED_STATE/);
  assert.equal(toClientSummary(record).state, 'unknown');
});

test('historical leads remain readable without inferring preferred contact, entitlement or access', () => {
  const old = {
    client_name: 'Camille Historique', client_email: 'historique@example.test', client_phone: '5145551234',
    client_uid: 'old-client', is_member: true, is_first_free: true, address: '123 rue Fictive',
    vehicle_make: 'Toyota', vehicle_year: '2020', status: 'attente_abonnement', booking_code: 'GZ-12345',
    problem: 'Freins', description: 'Exemple fictif'
  };
  const before = structuredClone(old);
  const read = readLegacyLead('legacy.doc-1', old);
  assert.deepEqual(old, before);
  assert.equal(read.public_reference, 'GZ-12345');
  assert.equal(read.status.state, 'awaiting_membership');
  assert.equal(read.customer.display_name, 'Camille Historique');
  assert.equal(read.customer.contact, null);
  assert.equal(read.customer.available_contacts.length, 2);
  assert.ok(read.issues.includes('contact_choice_unknown'));
  assert.ok(read.issues.includes('vehicle_incomplete'));
  assert.equal(read.ownership.link_state, 'legacy_unverified');
  assert.equal(read.eligibility.decision, 'unverified');
  assert.equal(read.location.sector, null);
  assert.equal(readLegacyLead('old-2', { client_phone: '5145551234', status: 'custom' }).status.state, 'unknown');
  const empty = readLegacyLead('empty', {});
  assert.ok(empty.issues.includes('contact_missing'));
  assert.equal(empty.vehicle, null);
  assert.equal(readLegacyLead('missing-status', { client_email: 'seul@example.test' }).customer.contact.channel, 'email');
  const unavailable = readLegacyLead('bad-phone', { client_phone: 'invalid', client_email: 'seul@example.test', contact_pref: 'sms' });
  assert.equal(unavailable.customer.contact, null);
  assert.ok(unavailable.issues.includes('contact_preference_unavailable'));
  assert.ok(unavailable.issues.includes('invalid_phone'));
});

test('closing a dossier takes precedence over outstanding eligibility, without implying an appointment', () => {
  const record = createRecord(input(), context());
  record.workflow.stage = 'closed'; record.eligibility.decision = 'requires_membership';
  assert.equal(toClientSummary(record).state, 'closed');
  assert.equal(toClientSummary(record).appointment_state, 'none');
});
