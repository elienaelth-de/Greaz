const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createRequestService } = require('../server/request-service.cjs');
const { createRequestApi } = require('../server/local-request-api.cjs');
const { createServer } = require('../scripts/dev-server.cjs');
const { memoryStore } = require('./helpers/memory-request-store.cjs');
const fixtures = require('../test-support/request-examples.json');
const secret = 'local-unit-test-secret-not-production-123456';
function setup(options = {}) {
  const store = memoryStore();
  const service = createRequestService({ store, secret, now: () => Date.parse('2026-11-24T15:00:00.000Z'), ...options });
  const actor = { scope: service.scopeFor('guest', 'unit-session'), uid: null };
  return { store, service, actor, body: structuredClone(fixtures[0].submission) };
}

test('booking preferences reuse an owned request and validate dates, venue and revision', async () => {
  const { store, service, body } = setup();
  const { processAdminRequest } = require('../server/admin-request-workflow.cjs');
  const uid = 'booking-owner';
  const actor = { uid, scope: service.scopeFor('uid', uid) };
  store.seed('request_entitlements/' + actor.scope, { verified: true, active: false });
  store.seed('request_professionals/garage', { active: true, name: 'Garage fictif', type: 'garage' });
  store.seed('request_professionals/mobile', { active: true, name: 'Service mobile fictif', type: 'mecanicien' });
  body.location.service_address = 'Adresse fictive du dossier';
  const { request } = await service.submit(body, actor);
  const id = request.request_id;
  const previous = store.get('requests_v1/' + id);
  const preference = { date: '2026-11-24', slot: 'morning', professional_id: 'garage', revision: 0 };
  await assert.rejects(service.bookingDetails(id, { ...actor, uid: 'other' }), { code: 'REQUEST_UNAVAILABLE' });
  assert.equal((await service.bookingDetails(id, actor)).service_address, body.location.service_address);
  for (const date of ['2026-11-23', '2027-02-29']) await assert.rejects(service.book(id, actor, { ...preference, date }), { field: 'date' });
  await assert.rejects(service.book(id, actor, { ...preference, professional_id: 'mobile' }), { field: 'service_address' });
  await assert.rejects(service.book(id, actor, { ...preference, professional_id: 'disabled' }), { code: 'PROFESSIONAL_UNAVAILABLE' });
  const first = await service.book(id, actor, { ...preference, service_address: 'Ne pas transmettre au garage' });
  assert.equal(first.appointment_state, 'requested');
  assert.equal(first.appointment_preference.professional_name, 'Garage fictif');
  assert.equal(store.get('requests_v1/' + id).appointment_preference.service_address, null);
  assert.deepEqual(await service.book(id, actor, preference), first);
  await assert.rejects(service.book(id, actor, { ...preference, slot: 'evening' }), { code: 'REQUEST_CHANGED' });
  const second = await service.book(id, actor, { ...preference, professional_id:'mobile', revision:1, service_address: '  Rue fictive  ' });
  assert.equal(second.appointment_preference.service_type, 'mobile');
  const current = store.get('requests_v1/' + id);
  assert.equal(current.appointment_preference.service_address, 'Rue fictive');
  assert.deepEqual(current.customer, previous.customer);
  assert.deepEqual(current.vehicle, previous.vehicle);
  assert.equal(store.entries('requests_v1/').length, 1);
  const staff = { uid:'operator', name:'Opérateur de test' };
  const now = '2026-11-24T15:00:00.000Z';
  await processAdminRequest(store, id, staff, { action:'assign', revision:2 }, now);
  await processAdminRequest(store, id, staff, { action:'start', revision:3 }, now);
  const plan = { action:'plan_appointment', revision:4, garage:'Service mobile fictif', date:'2026-11-25', time:'13:30' };
  await assert.rejects(processAdminRequest(store, id, staff, { ...plan, date:'2026-11-23' }, now), { field:'date' });
  await processAdminRequest(store, id, staff, plan, now);
  assert.equal((await service.status(id, actor)).appointment_state, 'pending');
  await assert.rejects(service.book(id, actor, preference), { code:'APPOINTMENT_LOCKED' });
  await assert.rejects(processAdminRequest(store, id, staff, { action:'confirm_appointment', revision:5 }, '2026-11-26T15:00:00.000Z'), { field:'date' });
  await processAdminRequest(store, id, staff, { action:'confirm_appointment', revision:5 }, now);
  const confirmed = await service.status(id, actor);
  assert.equal(confirmed.appointment_state, 'confirmed');
  assert.equal(confirmed.appointment_id, first.appointment_id);
  assert.notEqual(confirmed.appointment_id, confirmed.request_id);
  assert.equal(confirmed.updated_at, now);
  assert.equal(confirmed.appointment_details.garage, plan.garage);
  await assert.rejects(service.status(id, { ...actor, uid: 'other' }), { code: 'REQUEST_UNAVAILABLE' });
  await processAdminRequest(store, id, staff, { action:'cancel_appointment', revision:6 }, now);
  const cancelled = await service.status(id, actor);
  assert.equal(cancelled.appointment_state, 'cancelled');
  assert.equal(cancelled.appointment_id, confirmed.appointment_id);
  assert.equal(cancelled.state, confirmed.state);
  assert.deepEqual(cancelled.appointment_details, confirmed.appointment_details);
});

test('concurrent clicks and lost-ack retries create one request, receipt and effect queue', async () => {
  const { store, service, actor, body } = setup();
  const results = await Promise.all(Array.from({ length: 20 }, () => service.submit(body, actor)));
  assert.equal(results.filter(result => !result.replayed).length, 1);
  for (const result of results) assert.deepEqual(result.request, results[0].request);
  const retry = await service.submit(body, actor);
  assert.deepEqual(retry.request, results[0].request);
  assert.equal(retry.replayed, true);
  const restartedService = createRequestService({ store, secret });
  assert.deepEqual((await restartedService.submit(body, actor)).request, retry.request);
  assert.equal(store.entries('requests_v1/').length, 1);
  assert.equal(store.entries('request_submissions/').length, 1);
  assert.equal(store.entries('request_outbox/').length, 1);
  assert.equal(store.get(`request_limits/${actor.scope}`).count, 1);
  assert.equal(store.get(`request_ledgers/${actor.scope}`).free_used, true);
});

test('identifier conflict does not alter the original request or consume another allowance', async () => {
  const { store, service, actor, body } = setup();
  await service.submit(body, actor);
  body.need.description = 'Changed payload';
  await assert.rejects(service.submit(body, actor), { code: 'IDEMPOTENCY_CONFLICT', status: 409 });
  assert.equal(store.entries('requests_v1/').length, 1);
  assert.equal(store.get(`request_limits/${actor.scope}`).count, 1);
});

test('a pending request can be edited and deleted only by its owner before processing', async () => {
  const { store, service, actor, body } = setup();
  const other = { uid: null, scope: service.scopeFor('guest', 'other') };
  const { request, claim } = await service.submit(body, actor);
  const id = request.request_id;
  await assert.rejects(service.manage(id, other, 'GET'), { code: 'REQUEST_UNAVAILABLE' });
  const { details } = await service.manage(id, actor, 'GET');
  const changes = { ...details, need: { category: 'tires', description: 'Bruit de pneu' }, revision: 0 };
  const edited = (await service.manage(id, actor, 'PATCH', changes)).request;
  assert.equal(edited.public_reference, request.public_reference);
  assert.equal(edited.revision, 1);
  assert.equal(store.get(`requests_v1/${id}`).need.category, 'tires');
  assert.equal(store.entries('request_outbox/').length, 1);
  await assert.rejects(service.manage(id, actor, 'DELETE', { revision: 0 }), { code: 'REQUEST_CHANGED' });
  const record = store.get(`requests_v1/${id}`);
  store.seed(`requests_v1/${id}`, { ...record, workflow: { ...record.workflow, stage: 'processing' } });
  await assert.rejects(service.manage(id, actor, 'PATCH', { ...changes, revision: 1 }), { code: 'REQUEST_LOCKED' });
  await assert.rejects(service.manage(id, actor, 'DELETE', { revision: 1 }), { code: 'REQUEST_LOCKED' });
  store.seed(`requests_v1/${id}`, record);
  await assert.rejects(service.manage(id, other, 'DELETE', { revision: 1 }), { code: 'REQUEST_UNAVAILABLE' });
  assert.deepEqual(await service.manage(id, actor, 'DELETE', { revision: 1 }), { deleted: true });
  assert.deepEqual(await service.manage(id, actor, 'DELETE', { revision: 1 }), { deleted: true });
  assert.equal(store.get(`request_outbox/${id}`).admin_notification.state, 'cancelled');
  assert.equal(store.get(`request_ledgers/${actor.scope}`).free_used, true);
  await assert.rejects(service.status(id, actor), { code: 'REQUEST_UNAVAILABLE' });
  await assert.rejects(service.submit(body, actor), { code: 'REQUEST_UNAVAILABLE' });
  await assert.rejects(service.claim({ proof: claim.proof }, 'client'), { code: 'CLAIM_INVALID' });
});

test('distinct concurrent submissions consume the demo free allowance at most once', async () => {
  const { store, service, actor, body } = setup();
  const results = await Promise.all(Array.from({ length: 3 }, () => service.submit({ ...body, submission_id: randomUUID() }, actor)));
  assert.equal(results.filter(result => result.request.state === 'received').length, 1);
  assert.equal(results.filter(result => result.request.state === 'awaiting_membership').length, 2);
  assert.equal(store.entries('request_public_refs/').length, 3);
});

test('different authenticated contexts cannot replay or obtain each other’s receipt', async () => {
  const { service, body } = setup();
  const a = { scope: service.scopeFor('uid', 'client-A'), uid: 'client-A' };
  const b = { scope: service.scopeFor('uid', 'client-B'), uid: 'client-B' };
  const first = await service.submit(body, a);
  const second = await service.submit(body, b);
  assert.notEqual(first.request.request_id, second.request.request_id);
  assert.equal(second.replayed, false);
  assert.equal(second.request.state, 'eligibility_check');
});

test('a guest claim moves ownership once, preserves eligibility, and carries forward a used free quote', async () => {
  const { service, store, actor, body } = setup();
  const receipt = await service.submit(body, actor);
  const retry = await service.submit(body, actor);
  assert.deepEqual(retry.claim, receipt.claim);
  assert.match(receipt.claim.proof, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(store.entries('request_claims/')), new RegExp(receipt.claim.proof));
  await assert.rejects(service.claim({ proof: receipt.request.public_reference }, 'existing'), { code: 'CLAIM_INVALID' });
  await assert.rejects(service.claim({ proof: 'f'.repeat(64) }, 'existing'), { code: 'CLAIM_INVALID' });
  const owner = { uid: 'existing', scope: service.scopeFor('uid', 'existing') };
  store.seed(`request_entitlements/${owner.scope}`, { verified: true, active: false });
  const results = await Promise.all(Array.from({ length: 5 }, () => service.claim({ proof: receipt.claim.proof }, owner.uid)));
  assert.equal(results.filter(result => !result.replayed).length, 1);
  assert.equal(results[0].request.state, 'received');
  assert.equal(store.get(`requests_v1/${receipt.request.request_id}`).ownership.client_uid, owner.uid);
  await assert.rejects(service.claim({ proof: receipt.claim.proof }, 'different'), { code: 'CLAIM_USED' });
  assert.equal((await service.submit({ ...body, submission_id: randomUUID() }, owner)).request.state, 'awaiting_membership');
  assert.equal(store.entries('request_outbox/').length, 2);
});

test('unused expired proofs cannot be claimed', async () => {
  let clock = Date.parse('2026-11-24T15:00:00Z');
  const { service, store, actor, body } = setup({ now: () => clock });
  const receipt = await service.submit(body, actor);
  clock += 24 * 3600000;
  await assert.rejects(service.claim({ proof: receipt.claim.proof }, 'existing'), { code: 'CLAIM_EXPIRED' });
  assert.equal(store.get(`requests_v1/${receipt.request.request_id}`).ownership.client_uid, null);
});

test('eligibility uses private server entitlement and atomic free-use ledger', async () => {
  const { store, service, actor, body } = setup();
  assert.equal((await service.submit(body, actor)).request.state, 'received');
  body.submission_id = randomUUID();
  assert.equal((await service.submit(body, actor)).request.state, 'awaiting_membership');
  const member = { uid: 'member-A', scope: service.scopeFor('uid', 'member-A') };
  store.seed('clients/member-A', { membre: true });
  body.submission_id = randomUUID();
  assert.equal((await service.submit(body, member)).request.state, 'eligibility_check');
  store.seed(`request_entitlements/${member.scope}`, { verified: true, active: true, active_until: '2026-12-01T00:00:00.000Z' });
  body.submission_id = randomUUID();
  const receipt = await service.submit(body, member);
  const record = store.get('requests_v1/' + receipt.request.request_id);
  assert.equal(record.eligibility.basis, 'member');
  assert.equal(record.ownership.client_uid, 'member-A');
  assert.equal(store.get('request_outbox/' + record.request_id).reward.state, 'credited');
  assert.deepEqual(receipt.request.reward, { points: 10 });
  const corrupt = { uid: null, scope: service.scopeFor('guest', 'corrupt-ledger') };
  store.seed(`request_ledgers/${corrupt.scope}`, { free_used: 'not-a-boolean' });
  body.submission_id = randomUUID();
  assert.equal((await service.submit(body, corrupt)).request.state, 'eligibility_check');
  assert.equal(store.get(`request_ledgers/${corrupt.scope}`).free_used, 'not-a-boolean');
});

test('earned submission points preserve the existing balance and cannot be credited twice', async () => {
  const { service, store, body, actor } = setup();
  const owner = { uid: 'loyal-member', scope: service.scopeFor('uid', 'loyal-member') };
  store.seed(`request_entitlements/${owner.scope}`, { verified: true, active: true, active_until: '2099-01-01T00:00:00.000Z' });
  store.seed('clients/loyal-member', { points: 145, prenom: 'Camille' });
  const next = { ...body, submission_id: randomUUID() };
  const [first, retried, second] = await Promise.all([service.submit(body, owner), service.submit(body, owner), service.submit(next, owner)]);
  assert.deepEqual(first.request, retried.request);
  assert.equal(second.request.reward.points, 10);
  assert.deepEqual(store.get('clients/loyal-member'), { points: 165, prenom: 'Camille' });
  assert.equal((await service.status(first.request.request_id, owner)).reward.points, 10);
  const guest = await service.submit(body, actor);
  assert.equal(guest.request.reward, undefined);
  assert.equal((await service.claim({ proof: guest.claim.proof }, owner.uid)).request.reward, undefined);
  assert.equal(store.get('clients/loyal-member').points, 165);

  const free = { uid: 'loyal-free', scope: service.scopeFor('uid', 'loyal-free') };
  store.seed(`request_entitlements/${free.scope}`, { verified: true, active: false });
  store.seed('clients/loyal-free', { points: 0 });
  assert.equal((await service.submit(body, free)).request.reward, undefined);
  const blocked = (await service.submit(next, free)).request;
  assert.equal(blocked.state, 'awaiting_membership');
  assert.equal(blocked.reward, undefined);
});

test('previously queued rewards settle once when the account lists, refreshes or retries the request', async () => {
  const { service, store, body } = setup();
  const owner = { uid: 'pending-member', scope: service.scopeFor('uid', 'pending-member') };
  store.seed(`request_entitlements/${owner.scope}`, { verified: true, active: true, active_until: '2099-01-01T00:00:00.000Z' });
  const { request } = await service.submit(body, owner);
  assert.equal(request.reward, undefined);
  const path = `requests_v1/${request.request_id}`;
  const records = [store.get(path)];
  store.seed('clients/pending-member', { points: 20 });
  const [, refreshed, retried] = await Promise.all([
    service.settleListedRewards(owner.uid, records), service.status(request.request_id, owner), service.submit(body, owner)
  ]);
  assert.equal(records[0].reward.points, 10);
  assert.equal(refreshed.reward.points, 10);
  assert.equal(retried.request.reward.points, 10);
  assert.equal(store.get('clients/pending-member').points, 30);
});

test('notifications can fail after commit without losing the request or duplicating jobs', async () => {
  const { store, service, actor, body } = setup();
  const receipt = await service.submit(body, actor);
  const key = 'request_outbox/' + receipt.request.request_id;
  const job = store.get(key); job.admin_notification.state = 'failed'; store.seed(key, job);
  assert.deepEqual((await service.submit(body, actor)).request, receipt.request);
  assert.equal(store.entries('request_outbox/').length, 1);
  assert.equal(store.get(key).admin_notification.state, 'failed');
  assert.ok(store.get('requests_v1/' + receipt.request.request_id));
});

test('scope and global quotas reject new requests without extra writes, but permit replay', async () => {
  const { store, service, actor, body } = setup({ scopeLimit: 1, globalLimit: 1 });
  await service.submit(body, actor);
  assert.equal((await service.submit(body, actor)).replayed, true);
  const next = { ...body, submission_id: randomUUID() };
  await assert.rejects(service.submit(next, actor), { code: 'RATE_LIMITED', status: 429 });
  await assert.rejects(service.submit(next, { uid: null, scope: service.scopeFor('guest', 'another') }), { code: 'RATE_LIMITED' });
  assert.equal(store.entries('requests_v1/').length, 1);
});

test('forged privileged fields, vehicle references and unavailable professionals are refused', async () => {
  const { store, service, actor, body } = setup();
  await assert.rejects(service.submit({ ...body, is_member: true }, actor), { code: 'VALIDATION_FAILED' });
  body.vehicle.vehicle_id = 'vehicle-other';
  await assert.rejects(service.submit(body, actor), { code: 'VEHICLE_NOT_AUTHORIZED' });
  body.vehicle.vehicle_id = null; body.entry.professional_id = 'unavailable';
  await assert.rejects(service.submit(body, actor), { code: 'PROFESSIONAL_UNAVAILABLE' });
  assert.equal(store.entries('requests_v1/').length, 0);
});

test('the selected vehicle belongs to this account and each saved request keeps its own snapshot', async () => {
  const { store, service, actor, body } = setup();
  const owner = { uid: 'vehicle-owner', scope: service.scopeFor('uid', 'vehicle-owner') };
  const other = { uid: 'other-client', scope: service.scopeFor('uid', 'other-client') };
  const profile = { address: 'Adresse du profil', vehicles: [
    { vehicle_id: 'second', make: 'Ford', model: 'Escape', km: '20000' },
    { vehicle_id: 'selected', make: 'Toyota', model: 'Corolla', km: '45000' }
  ] };
  store.seed(`clients/${owner.uid}`, profile);
  body.vehicle = { vehicle_id: 'selected', make: 'Toyota', model: 'Corolla', year: 2020, odometer_km: 47000 };
  body.location.service_address = 'Adresse ponctuelle';
  await assert.rejects(service.submit(body, actor), { code: 'VEHICLE_NOT_AUTHORIZED' });
  await assert.rejects(service.submit(body, other), { code: 'VEHICLE_NOT_AUTHORIZED' });
  const { request } = await service.submit(body, owner);
  assert.deepEqual(store.get(`clients/${owner.uid}`), { ...profile, last_service_address: body.location.service_address });

  profile.vehicles[1].km = '50000';
  store.seed(`clients/${owner.uid}`, profile);
  const nextBody = { ...body, submission_id: randomUUID(), vehicle: { ...body.vehicle, odometer_km: 51000 } };
  const { request: next } = await service.submit(nextBody, owner);
  assert.equal(store.get(`requests_v1/${next.request_id}`).vehicle.odometer_km, 51000);
  const saved = store.get(`requests_v1/${request.request_id}`);
  assert.equal(saved.vehicle.odometer_km, 47000);
  assert.equal(saved.location.service_address, 'Adresse ponctuelle');

  store.seed(`clients/${owner.uid}`, { ...profile, vehicles: [profile.vehicles[0]] });
  await assert.rejects(service.submit({ ...body, submission_id: randomUUID() }, owner), { code: 'VEHICLE_NOT_AUTHORIZED' });
  assert.equal((await service.submit(body, owner)).replayed, true);
});

test('the latest full address becomes the request default and old retries preserve it', async () => {
  const { store, service, body } = setup();
  const uid = 'address-owner';
  const actor = { uid, scope: service.scopeFor('uid', uid) };
  const path = 'clients/' + uid;
  const address = '123 rue du Profil, Montréal';
  store.seed(path, { address });
  store.seed('request_entitlements/' + actor.scope, {
    verified: true, active: true, active_until: '2027-01-01T00:00:00.000Z'
  });
  const newest = '43 rue du Test, Laval';
  body.location.service_address = '25 rue du Premier Test, Laval';
  const first = await service.submit(body, actor);
  const second = await service.submit({
    ...body, submission_id: randomUUID(), location: { ...body.location, service_address: newest }
  }, actor);
  await service.submit(body, actor);
  const { request: withoutAddress } = await service.submit({
    ...body, submission_id: randomUUID(), location: { ...body.location, service_address: null }
  }, actor);
  assert.equal((await service.bookingDetails(withoutAddress.request_id, actor)).service_address, newest);
  assert.equal((await service.bookingDetails(first.request.request_id, actor)).service_address, body.location.service_address);
  const { details } = await service.manage(second.request.request_id, actor, 'GET');
  const edited = '48 rue du Test, Laval';
  await service.manage(second.request.request_id, actor, 'PATCH', {
    ...details, revision: 0, location: { ...details.location, service_address: edited }
  });
  assert.equal(store.get(path).address, address);
  assert.equal(store.get(path).last_service_address, edited);
});

test('failed transaction reports unavailable and does not return a confirmation', async () => {
  const { actor, body } = setup();
  const service = createRequestService({ secret, store: { run: async () => { throw new Error('private database details'); } } });
  await assert.rejects(service.submit(body, actor), error => error.code === 'STORE_UNAVAILABLE' && !error.message.includes('private'));
});

test('HTTP endpoint requires a valid context, guards payload and verifies Auth before ownership', async t => {
  const { store, service, body } = setup();
  const api = createRequestApi({ secret, service, verifyToken: async token => {
    if (token !== 'valid-local-token') throw new Error('invalid'); return { uid: 'verified-user' };
  } });
  const server = createServer({ requestApi: api });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (payload, headers = {}) => fetch(base + '/__test/requests', {
    method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(payload)
  });
  assert.equal((await post(body)).status, 428);
  const session = await fetch(base + '/__test/request-session');
  const cookie = session.headers.get('set-cookie').split(';')[0];
  assert.match(session.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal((await post(body, { Cookie: cookie, Origin: 'https://untrusted.example' })).status, 403);
  assert.equal((await post(body, { Cookie: cookie, 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post({ description: 'x'.repeat(17000) }, { Cookie: cookie })).status, 413);
  assert.equal((await post(body, { Cookie: cookie, Authorization: 'Bearer invalid' })).status, 401);
  const first = await post(body, { Cookie: cookie });
  assert.equal(first.status, 201);
  const receipt = await first.json();
  const replay = await post(body, { Cookie: cookie });
  assert.equal(replay.status, 200); assert.deepEqual(await replay.json(), receipt);
  const authenticated = await post({ ...body, submission_id: randomUUID() }, { Authorization: 'Bearer valid-local-token' });
  assert.equal(authenticated.status, 201);
  const id = (await authenticated.json()).request.request_id;
  assert.equal(store.get('requests_v1/' + id).ownership.client_uid, 'verified-user');
  assert.doesNotMatch(JSON.stringify(receipt), /camille@example|client_uid|submission_id/);
  const forged = cookie.slice(0, -1) + (cookie.endsWith('a') ? 'b' : 'a');
  assert.equal((await post(body, { Cookie: forged })).status, 428);
});
