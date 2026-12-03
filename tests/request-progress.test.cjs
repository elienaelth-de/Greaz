const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { describeRequest, fromLegacyRequest, fromLegacyAppointment, changeAppointment } = require('../greaz-request-progress.js');

test('appointment mutations recheck ownership, confirmation and stale details in the transaction', async () => {
  const previous = { client_uid: 'client', status: 'en_attente', date: '2099-12-20' };
  const changes = { date: '2099-12-21' };
  for (const [record, method, outcome] of [
    [previous, changes, { current: { ...previous, ...changes } }],
    [previous, null, { deleted: true }],
    [{ ...previous, status: 'confirme' }, null, { locked: true }],
    [{ ...previous, confirmation_sent_at: {} }, changes, { locked: true }],
    [{ ...previous, job_created: true }, null, { locked: true }],
    [{ ...previous, date: '2099-12-22' }, null, { changed: true }],
    [{ ...previous, client_uid: 'other' }, null, { unavailable: true }],
    [undefined, changes, { unavailable: true }],
  ]) {
    const writes = [];
    const reference = {};
    const db = { runTransaction: callback => callback({
      get: async ref => { assert.equal(ref, reference); return { data: () => record }; },
      update: (ref, values) => { assert.equal(ref, reference); writes.push(values); },
      delete: ref => { assert.equal(ref, reference); writes.push(null); }
    }) };
    const result = await changeAppointment(db, reference, previous, 'client', method, () => true);
    for (const [key, value] of Object.entries(outcome)) assert.deepEqual(result[key], value);
    assert.deepEqual(writes, outcome.deleted || outcome.current ? [method] : []);
  }
});

test('all known request states have distinct labels and next actions', () => {
  const states = ['received', 'needs_information', 'awaiting_membership', 'eligibility_check', 'ready_for_quote',
    'processing', 'proposal_available', 'failed', 'closed', 'unknown'];
  const summaries = states.map(state => describeRequest({ state, appointment_state: 'none' }));
  assert.equal(new Set(summaries.map(item => item.label)).size, states.length);
  assert.equal(new Set(summaries.map(item => item.next)).size, states.length);
  assert.ok(summaries.every(item => item.appointment === null));
  assert.match(summaries[2].next, /adhésion active/);
  assert.match(summaries.at(-1).next, /état reste incertain/);
});

test('options and eligibility never imply a confirmed appointment or expose contact values', () => {
  const request = { state: 'proposal_available', contact: { channel: 'phone', masked_value: '***34' }, appointment_state: 'requested' };
  assert.equal(describeRequest(request).label, 'Options prêtes');
  assert.equal(describeRequest(request).appointment.label, 'En attente de confirmation');
  assert.equal(describeRequest(request).contact, 'Contact choisi · Téléphone ***34');
  assert.equal(describeRequest({ ...request, appointment_state: 'confirmed' }).appointment.label, 'Confirmé');
  assert.match(describeRequest({ ...request, appointment_preference: { service_type:'mobile' } }).appointment.next, /visite du prestataire/);
  assert.equal(describeRequest({ ...request, appointment_state: 'failed' }).appointment.label, 'Échec de la réservation');
  assert.equal(describeRequest({ ...request, appointment_state: 'invalid' }).appointment.label, 'État à vérifier');
});

test('legacy membership and unknown states stay explicit, with no guessed contact', () => {
  const input = { status: 'attente_abonnement', client_phone: '5145551234', client_email: 'test@example.test' };
  assert.equal(describeRequest(fromLegacyRequest(input)).label, 'En attente d’adhésion');
  assert.equal(describeRequest(fromLegacyRequest(input)).contact, 'Moyen de contact à vérifier');
  assert.match(describeRequest(fromLegacyRequest({ ...input, contact_pref: 'email' })).contact, /Courriel t\*\*\*@\*\*\*/);
  assert.equal(describeRequest(fromLegacyRequest({ status: 'unexpected' })).label, 'État à vérifier');
  assert.equal(fromLegacyAppointment('unexpected').label, 'État à vérifier');
  assert.equal(fromLegacyAppointment('confirme').label, 'Confirmé');
});

test('the full request view shows the requested information and independent appointment status', () => {
  function node() {
    return {
      children: [], textContent: '',
      append(...children) { this.children.push(...children); },
      replaceChildren(...children) { this.children = children; },
      get childNodes() { return this.children; }
    };
  }
  const context = { window: {}, document: { createElement: node } };
  runInNewContext(readFileSync(require.resolve('../greaz-request-progress.js'), 'utf8'), context);
  const body = node();
  const badge = node();
  const text = item => [item.textContent, ...item.children.flatMap(text)];
  const progress = context.window.GreazRequestProgress;
  progress.render(body, {
    state: 'needs_information', missing: ['vehicle'], information_request: 'Précise le kilométrage.',
    appointment_state: 'none', updated_at: '2026-11-12T00:56:03Z'
  }, badge, false, true);
  assert.equal(badge.children[0].textContent, 'En attente de renseignements');
  assert.ok(text(body).includes('À compléter · Véhicule'));
  assert.ok(text(body).includes('Aucun rendez-vous lié pour le moment.'));
  assert.match(text(body).find(line => line.startsWith('Mis à jour')), /11 novembre 2026/);

  progress.render(body, {
    state: 'proposal_available', proposal: 'Deux options disponibles.',
    appointment_state: 'cancelled', appointment_details: { date: '2026-11-12', garage: 'Garage fictif', time: '09:00' }
  }, badge, false, true);
  assert.equal(badge.children[0].textContent, 'Options prêtes');
  assert.ok(text(body).includes('Deux options disponibles.'));
  assert.ok(text(body).includes('Rendez-vous · Annulé'));
  assert.match(text(body).find(line => line.startsWith('Garage fictif')), /12 novembre 2026 · 09:00/);
});
