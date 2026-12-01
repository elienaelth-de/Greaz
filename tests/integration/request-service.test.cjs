const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createLocalStore } = require('../../server/local-store.cjs');
const { createRequestService } = require('../../server/request-service.cjs');
const { createRequestApi } = require('../../server/local-request-api.cjs');
const { createServer } = require('../../scripts/dev-server.cjs');
const fixture = require('../../test-support/request-examples.json')[0].submission;

test('transactional HTTP submission, verified identity and protected collections on real emulators', async t => {
  assert.equal(process.env.GCLOUD_PROJECT, 'demo-greaz');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:19099');
  const store = createLocalStore();
  t.after(async () => { await store.db.terminate(); });
  const secret = 'emulator-integration-secret-for-tests-only-12345';
  const service = createRequestService({ store, secret });
  const api = createRequestApi({ service, secret, verifyToken: store.verifyToken });
  const server = createServer({ requestApi: api });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const session = await fetch(base + '/__test/request-session');
  const cookie = session.headers.get('set-cookie').split(';')[0];
  const body = { ...structuredClone(fixture), submission_id: randomUUID() };
  const post = (value, headers = { Cookie: cookie }) => fetch(base + '/__test/requests', {
    method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(value)
  });
  const responses = await Promise.all(Array.from({ length: 3 }, () => post(body)));
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 200, 201]);
  const receipts = await Promise.all(responses.map(r => r.json()));
  for (const receipt of receipts) assert.deepEqual(receipt, receipts[0]);
  const id = receipts[0].request.request_id;
  const saved = await store.db.doc('requests_v1/' + id).get();
  assert.equal(saved.exists, true);
  assert.equal(saved.data().eligibility.basis, 'first_free');
  assert.equal((await store.db.collection('requests_v1').where('submission_id', '==', body.submission_id).get()).size, 1);
  assert.equal((await post({ ...body, need: { category: 'tires' } })).status, 409);
  const next = await post({ ...body, submission_id: randomUUID() });
  assert.equal((await next.json()).request.state, 'awaiting_membership');
  const jobRef = store.db.doc('request_outbox/' + id);
  await jobRef.update({ 'admin_notification.state': 'failed' });
  assert.deepEqual(await (await post(body)).json(), receipts[0]);
  assert.equal((await jobRef.get()).data().admin_notification.state, 'failed');
  const anotherSession = await fetch(base + '/__test/request-session');
  const anotherCookie = anotherSession.headers.get('set-cookie').split(';')[0];
  const concurrent = await Promise.all(Array.from({ length: 3 }, () => post({ ...body, submission_id: randomUUID() }, { Cookie: anotherCookie })));
  const states = await Promise.all(concurrent.map(async response => {
    assert.equal(response.status, 201); return (await response.json()).request.state;
  }));
  assert.equal(states.filter(state => state === 'received').length, 1);
  assert.equal(states.filter(state => state === 'awaiting_membership').length, 2);

  const { getAuth } = require('firebase-admin/auth');
  const { getApp } = require('firebase-admin/app');
  const auth = getAuth(getApp('greaz-local-service'));
  const email = `service-${randomUUID()}@example.test`, password = 'Local-Only-Test123!';
  const user = await auth.createUser({ email, password });
  const login = await fetch('http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true })
  });
  assert.equal(login.status, 200);
  const token = (await login.json()).idToken;
  const memberScope = service.scopeFor('uid', user.uid);
  await store.db.doc('request_entitlements/' + memberScope).set({ verified: true, active: true, active_until: '2099-01-01T00:00:00.000Z' });
  const memberResponse = await post({ ...body, submission_id: randomUUID() }, { Authorization: 'Bearer ' + token });
  assert.equal(memberResponse.status, 201);
  const memberId = (await memberResponse.json()).request.request_id;
  const memberRecord = (await store.db.doc('requests_v1/' + memberId).get()).data();
  assert.equal(memberRecord.ownership.client_uid, user.uid);
  assert.equal(memberRecord.eligibility.basis, 'member');
  assert.equal((await store.db.doc('request_outbox/' + memberId).get()).data().reward.state, 'pending');
  assert.equal((await post(body, { Authorization: 'Bearer invalid' })).status, 401);

  const firestore = 'http://127.0.0.1:18080/v1/projects/demo-greaz/databases/(default)/documents';
  const protectedCollections = ['requests_v1', 'request_submissions', 'request_ledgers', 'request_entitlements', 'request_limits', 'request_vehicle_grants', 'request_professionals', 'request_outbox', 'request_public_refs'];
  for (const collection of protectedCollections) {
    const response = await fetch(`${firestore}/${collection}/forged`, {
      method: 'PATCH', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { active: { booleanValue: true } } })
    });
    assert.equal(response.status, 403, collection + ' must reject direct client writes');
  }
  assert.equal((await fetch(`${firestore}/requests_v1/${id}`)).status, 403);
  assert.equal((await fetch(`${firestore}/requests_v1/${id}`, { headers: { Authorization: 'Bearer ' + token } })).status, 403);
});
