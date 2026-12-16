const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { createServer } = require('../../scripts/dev-server.cjs');
const { createLocalStore } = require('../../server/local-store.cjs');
const { createLocalRequestApi } = require('../../server/local-request-api.cjs');
const { createRequestService } = require('../../server/request-service.cjs');

const fixture = require('../../test-support/request-examples.json')[0].submission;
const authOrigin = 'http://127.0.0.1:19099';
const password = 'Local-QA-Test123!';
const bearer = token => ({ Authorization: 'Bearer ' + token });

async function accountAction(action, body) {
  return fetch(authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:' + action + '?key=demo-api-key', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
}

async function read(response, status) {
  const body = await response.json();
  assert.equal(response.status, status, body.error?.code || body.error?.message);
  return body;
}

test('GZ-15: retry, guest claim, account recovery and membership across the local HTTP journey', async t => {
  assert.equal(process.env.GCLOUD_PROJECT, 'demo-greaz');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:19099');
  const store = createLocalStore();
  t.after(() => store.close());
  const secret = 'gz15-integration-tests-only-12345678';
  let instant = Date.now();
  let abortWrite = false;
  const api = createLocalRequestApi({
    secret, now: () => instant,
    store: { ...store, run: work => store.run(async tx => {
      const result = await work(tx);
      if (abortWrite) throw new Error('Simulated transaction interruption before commit');
      return result;
    }) }
  });
  const server = createServer({ requestApi(req, res) {
    if (req.headers['x-test-drop-ack'] === 'yes') {
      const end = res.end.bind(res);
      res.end = (...args) => res.statusCode === 201 ? res.destroy() : end(...args);
    }
    return api(req, res);
  } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port + '/__test';
  const origin = new URL(base).origin;
  const post = (route, payload, headers) => fetch(base + route, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(payload)
  });
  const mine = async headers => (await read(await fetch(base + '/requests/mine', { headers }), 200)).requests;
  const session = await fetch(base + '/request-session');
  const guest = { Cookie: session.headers.get('set-cookie').split(';')[0] };
  const phoneOnly = {
    ...fixture, submission_id: randomUUID(), vehicle: null,
    customer: { first_name: 'Camille QA', contact: { channel: 'phone', value: '+15145550123' } },
    location: { sector: { kind: 'city', value: 'Laval' } }
  };
  const saved = () => store.db.collection('requests_v1').where('submission_id', '==', phoneOnly.submission_id).get();

  abortWrite = true;
  await read(await post('/requests', phoneOnly, guest), 503);
  abortWrite = false;
  assert.equal((await saved()).size, 0);
  await assert.rejects(post('/requests', phoneOnly, { ...guest, 'x-test-drop-ack': 'yes' }), /fetch failed/);
  const copies = await saved();
  assert.equal(copies.size, 1);
  const retries = await Promise.all(Array.from({ length: 2 }, async () => read(await post('/requests', phoneOnly, guest), 200)));
  assert.deepEqual(retries[0], retries[1]);
  const { request, claim } = retries[0];
  assert.equal(request.request_id, copies.docs[0].id);
  assert.equal(request.state, 'received');
  const outbox = store.db.doc('request_outbox/' + request.request_id);
  await outbox.update({ 'admin_notification.state': 'failed' });
  assert.deepEqual(await read(await post('/requests', phoneOnly, guest), 200), retries[0]);

  const adminEmail = 'qa-admin-' + randomUUID() + '@example.test';
  const admin = await store.auth.createUser({ email: adminEmail, password });
  await store.auth.setCustomUserClaims(admin.uid, { greaz_local_admin: true });
  await store.db.doc('admins/' + admin.uid).set({ active: true });
  const adminLogin = await read(await accountAction('signInWithPassword', { email: adminEmail, password, returnSecureToken: true }), 200);
  const { requests: queue } = await read(await fetch(base + '/admin/quotes', { headers: bearer(adminLogin.idToken) }), 200);
  const row = queue.find(item => item.id === request.request_id);
  assert.equal(row.reference, request.public_reference);
  assert.equal(row.notification, 'failed');

  const email = 'qa-client-' + randomUUID() + '@example.test';
  const signup = { email, password, returnSecureToken: true };
  const newcomer = await read(await accountAction('signUp', signup), 200);
  assert.equal((await read(await accountAction('signUp', signup), 400)).error.message, 'EMAIL_EXISTS');
  const headers = bearer(newcomer.idToken);
  const profile = store.db.doc('clients/' + newcomer.localId);
  await profile.set({ prenom: 'Camille', email, points: 0 });
  assert.deepEqual(await mine(headers), []);
  await read(await post('/requests/claim', { proof: claim.proof }, headers), 200);
  assert.deepEqual((await mine(headers)).map(item => item.public_reference), [request.public_reference]);
  assert.deepEqual(await mine(bearer(adminLogin.idToken)), []);
  const statusUrl = base + '/requests/status/' + request.request_id;
  const { request: detail } = await read(await fetch(statusUrl, { headers }), 200);
  assert.equal(detail.public_reference, request.public_reference);
  assert.ok(Number.isFinite(Date.parse(detail.updated_at)));
  assert.equal(detail.need.category, phoneOnly.need.category);
  assert.equal((await fetch(statusUrl, { headers: bearer(adminLogin.idToken) })).status, 404);
  const claimAgain = await post('/requests/claim', { proof: claim.proof }, bearer(adminLogin.idToken));
  assert.equal((await read(claimAgain, 409)).error.code, 'CLAIM_USED');
  assert.equal((await fetch(base + '/requests/status/' + request.request_id, { headers: guest })).status, 404);

  const emailOnly = { ...phoneOnly, customer: { first_name: 'Camille', contact: { channel: 'email', value: email } } };
  const submitNext = async extra => (await read(await post('/requests', { ...emailOnly, submission_id: randomUUID(), ...extra }, headers), 201)).request;
  assert.equal((await submitNext()).state, 'eligibility_check');
  const { scopeFor } = createRequestService({ store, secret });
  const entitlement = store.db.doc('request_entitlements/' + scopeFor('uid', newcomer.localId));
  await entitlement.set({ verified: true, active: false });
  assert.equal((await submitNext()).state, 'awaiting_membership');
  await entitlement.set({ verified: true, active: true, active_until: new Date(instant - 1000).toISOString() });
  assert.equal((await submitNext()).state, 'awaiting_membership');
  await entitlement.set({ verified: true, active: true, active_until: '2099-01-01T00:00:00.000Z' });
  const first = { vehicle_id: 'qa-vehicle-one', make: 'Toyota', model: 'Sienna' };
  const second = { vehicle_id: 'qa-vehicle-two', make: 'Honda', model: 'Civic' };
  await profile.update({ vehicles: [first, second] });
  const firstReceipt = await submitNext({ vehicle: first });
  const secondReceipt = await submitNext({ vehicle: second });
  for (const [receipt, vehicle] of [[firstReceipt, first], [secondReceipt, second]]) {
    assert.equal(receipt.state, 'received');
    assert.deepEqual(receipt.reward, { points: 10 });
    const snapshot = (await store.db.doc('requests_v1/' + receipt.request_id).get()).data();
    assert.equal(snapshot.vehicle.vehicle_id, vehicle.vehicle_id);
    assert.deepEqual(snapshot.customer.contact, emailOnly.customer.contact);
  }
  assert.equal((await profile.get()).data().points, 20);

  await read(await accountAction('sendOobCode', { requestType: 'PASSWORD_RESET', email }), 200);
  const codes = await read(await fetch(authOrigin + '/emulator/v1/projects/demo-greaz/oobCodes'), 200);
  const reset = codes.oobCodes.find(code => code.email === email && code.requestType === 'PASSWORD_RESET');
  assert.ok(reset?.oobCode);
  await read(await accountAction('resetPassword', { oobCode: reset.oobCode, newPassword: 'Local-QA-Recovered123!' }), 200);
  await read(await accountAction('signInWithPassword', signup), 400);
  const recovered = await read(await accountAction('signInWithPassword', { ...signup, password: 'Local-QA-Recovered123!' }), 200);
  assert.equal(recovered.localId, newcomer.localId);
  const returned = await mine(bearer(recovered.idToken));
  assert.equal(returned.length, 6);
  assert.ok(returned.some(item => item.public_reference === request.public_reference));
  assert.ok(returned.some(item => item.public_reference === secondReceipt.public_reference));

  const fresh = { ...phoneOnly, submission_id: randomUUID() };
  instant += 8 * 3600000 + 1;
  assert.equal((await read(await post('/requests', fresh, guest), 428)).error.code, 'SESSION_REQUIRED');
  assert.equal((await store.db.collection('requests_v1').where('submission_id', '==', fresh.submission_id).get()).size, 0);
  const renewed = await fetch(base + '/request-session', { headers: guest });
  assert.notEqual(renewed.headers.get('set-cookie').split(';')[0], guest.Cookie);
  assert.equal((await saved()).size, 1);
});
