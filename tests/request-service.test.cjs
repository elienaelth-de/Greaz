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
  assert.equal(store.get('request_outbox/' + record.request_id).reward.state, 'pending');
  const corrupt = { uid: null, scope: service.scopeFor('guest', 'corrupt-ledger') };
  store.seed(`request_ledgers/${corrupt.scope}`, { free_used: 'not-a-boolean' });
  body.submission_id = randomUUID();
  assert.equal((await service.submit(body, corrupt)).request.state, 'eligibility_check');
  assert.equal(store.get(`request_ledgers/${corrupt.scope}`).free_used, 'not-a-boolean');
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
