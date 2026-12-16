const { test } = require('node:test');
const assert = require('node:assert/strict');
const { upcomingBookings, services, chatStatus, profileSector, requestDefaultAddress, render, membershipDetails } = require('../greaz-dashboard.js');
const { membershipView } = require('../server/membership-state.cjs');
const { validateSubmission } = require('../contracts/requests-v1.cjs');

test('dashboard renders featured actions and keeps the live counters and message badge', () => {
  const markup = render({ vehicles:[{}], points:40 }, 'Bronze');
  assert.match(markup, /dashboard-featured.*href="#soumission".*href="#carte".*dashboard-actions/);
  assert.match(markup, /Points · Bronze<\/span><strong id="dashboard-points">40<\/strong>/);
  assert.match(markup, /chat-cta"[^>]* href="#messages"[^]*Discute avec Greaz[^]*data-chat-count hidden[^]*Vue d’ensemble/);
  assert.equal((markup.match(/href="#messages"/g) || []).length,1);
  assert.match(markup, /href="#decouvrir"/);
  assert.doesNotMatch(markup, /href="#prix-carburant"/);
});

test('settings describe server-confirmed rights and checkout states separately', () => {
  const now = Date.parse('2026-12-03T12:00:00Z');
  const verified = { verified:true, active:true, active_until:'2026-12-04T12:00:00Z' };
  const pending = { state:'pending', id:'local-checkout', expires_at:now + 1000 };
  const active = membershipDetails(membershipView(verified,pending,now));
  assert.equal(active.label, 'Adhésion active');
  assert.equal(active.action, undefined);
  const awaiting = membershipDetails(membershipView(undefined,pending,now));
  assert.equal(awaiting.tone, 'pending');
  assert.equal(awaiting.action, 'Voir le paiement');
  const cancelled = membershipDetails(membershipView({ verified:true, active:false, cancelled_at:'2026-12-02' },null,now));
  assert.equal(cancelled.label, 'Adhésion annulée');
  assert.equal(cancelled.action, 'Reprendre l’adhésion');
  assert.equal(membershipDetails({ state:'active', active:false }).label,'Statut indisponible');
  assert.equal(membershipDetails({ state:'unverified' }).label,'Aucune adhésion active confirmée');
  assert.equal(membershipDetails(null).action,undefined);
});

test('dashboard only counts upcoming active bookings and uses the date confirmed by the operator', () => {
  const result = upcomingBookings([
    { status:'annule', date:'2099-01-02' }, { status:'en_attente', date:'2098-12-31' },
    { status:'confirme', date:'2099-01-06', mechanic_name:'Garage fictif' }
  ], [
    { appointment_state:'requested', appointment_preference:{ date:'2099-01-07' } },
    { appointment_state:'confirmed', appointment_preference:{ date:'2099-01-07' },
      appointment_details:{ date:'2099-01-04', garage:'Prestataire fictif' } },
    { appointment_state:'completed', appointment_details:{ date:'2099-01-03' } }
  ], '2099-01-01');
  assert.deepEqual(result.map(booking => booking.date), ['2099-01-04','2099-01-06','2099-01-07']);
  assert.equal(result[0].name, 'Prestataire fictif');
});

test('every dashboard support action is accepted with its own request kind', () => {
  const sample = require('../test-support/request-examples.json')[0].submission;
  for(const service of Object.values(services)){
    const request = validateSubmission({ ...sample, kind:service.kind, entry:{ point:'account' } });
    assert.equal(request.kind, service.kind);
  }
});

test('valuation derives a market sector without returning the street or suite', () => {
  assert.equal(profileSector({ address:'123 rue Exemple, Laval, QC h7t1r3' }), 'H7T 1R3');
  assert.equal(profileSector({ address:'123 rue Exemple, Sainte-Foy, Québec' }), 'Sainte-Foy');
  assert.equal(profileSector({ address:'123, rue Exemple, apt B' }), '');
  assert.equal(profileSector({ city:'Trois-Rivières' }), 'Trois-Rivières');
});

test('message badges count unread Greaz replies and handle historical conversations', () => {
  const messages = [{ from:'client' }, { from:'admin' }, { from:'admin' }, { from:'client' }, { from:'admin' }];
  assert.deepEqual(chatStatus({ messages, unread_by_client:true, client_read_reply_count:1 }),
    { replies:3, unread:2, estimated:false });
  assert.deepEqual(chatStatus({ messages, unread_by_client:true }),
    { replies:3, unread:1, estimated:true });
  assert.deepEqual(chatStatus({ messages, unread_by_client:false }),
    { replies:3, unread:0, estimated:false });
  assert.deepEqual(chatStatus(), { replies:0, unread:0, estimated:false });
});
test('request defaults reuse the last full service address, then the profile address', () => {
  assert.equal(requestDefaultAddress({ address:'123 rue Exemple', last_service_address:' 45 rue du Test ' }), '45 rue du Test');
  assert.equal(requestDefaultAddress({ address:'123 rue Exemple', last_service_address:' ' }), '123 rue Exemple');
  assert.equal(requestDefaultAddress(null), '');
});
