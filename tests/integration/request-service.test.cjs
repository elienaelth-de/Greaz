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
  const statusUrl = base + '/__test/requests/status/' + id;
  const getStatus = headers => fetch(statusUrl, { headers });
  assert.equal((await getStatus({})).status, 428);
  assert.equal((await getStatus({ Cookie: cookie })).status, 200);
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
  assert.equal((await getStatus({ Cookie: anotherCookie })).status, 404);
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
  const firestore = 'http://127.0.0.1:18080/v1/projects/demo-greaz/databases/(default)/documents';
  const authorization = { Authorization: 'Bearer ' + token };
  assert.equal((await getStatus(authorization)).status, 404);
  const vehicle = { vehicle_id: 'integration-vehicle', make: 'Toyota', model: 'Corolla', odometer_km: 45000 };
  const profile = store.db.doc('clients/' + user.uid);
  await profile.set({ points: 25, address: 'Adresse du profil', vehicles: [{ vehicle_id: vehicle.vehicle_id }] });
  assert.equal((await fetch(`${firestore}/clients/${user.uid}`)).status, 403);
  const forbiddenProfile = await fetch(`${firestore}/clients/unrelated`, {
    method: 'PATCH', headers: { ...authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { address: { stringValue: 'adresse' } } })
  });
  assert.equal(forbiddenProfile.status, 403);
  assert.equal((await post({ ...body, submission_id: randomUUID(), vehicle })).status, 403);
  const memberScope = service.scopeFor('uid', user.uid);
  await store.db.doc('request_entitlements/' + memberScope).set({ verified: true, active: true, active_until: '2099-01-01T00:00:00.000Z' });
  const memberBody = { ...body, submission_id: randomUUID(), vehicle,
    location: { ...body.location, service_address: '25 rue du Test, Laval' } };
  const memberResponse = await post(memberBody, authorization);
  assert.equal(memberResponse.status, 201);
  const memberReceipt = (await memberResponse.json()).request;
  const memberId = memberReceipt.request_id;
  const memberRecord = (await store.db.doc('requests_v1/' + memberId).get()).data();
  assert.equal(memberRecord.ownership.client_uid, user.uid);
  assert.equal(memberRecord.eligibility.basis, 'member');
  assert.equal(memberRecord.vehicle.vehicle_id, vehicle.vehicle_id);
  assert.equal(memberRecord.vehicle.odometer_km, 45000);
  const savedProfile = (await profile.get()).data();
  assert.equal(savedProfile.address, 'Adresse du profil');
  assert.equal(savedProfile.last_service_address, memberBody.location.service_address);
  assert.equal((await store.db.doc('request_outbox/' + memberId).get()).data().reward.state, 'not_applicable');
  assert.deepEqual(memberReceipt.reward, undefined);
  const replay = await post(memberBody, authorization);
  assert.equal(replay.status, 200);
  assert.deepEqual((await replay.json()).request, memberReceipt);
  const forgedPoints = await fetch(`${firestore}/clients/${user.uid}?updateMask.fieldPaths=points`, {
    method: 'PATCH', headers: { ...authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { points: { integerValue: '9999' } } })
  });
  assert.equal(forgedPoints.status, 403);
  assert.equal((await profile.get()).data().points, 25);
  const manageUrl = base + '/__test/requests/manage/' + memberId;
  assert.equal((await fetch(manageUrl, { headers: { Cookie: cookie } })).status, 404);
  const editable = await (await fetch(manageUrl, { headers: authorization })).json();
  const change = (method, payload) => fetch(manageUrl, { method,
    headers: { ...authorization, Origin: base, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const updated = await change('PATCH', { ...editable.details, need: { category: 'tires' }, revision: editable.request.revision });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).request.public_reference, memberReceipt.public_reference);
  assert.equal((await change('DELETE', { revision: editable.request.revision })).status, 409);
  assert.equal((await change('DELETE', { revision: editable.request.revision + 1 })).status, 200);
  assert.equal((await fetch(manageUrl, { headers: authorization })).status, 404);
  assert.equal((await profile.get()).data().points, 25);
  assert.equal((await post(body, { Authorization: 'Bearer invalid' })).status, 401);

  const claimUrl = base + '/__test/requests/claim';
  const claim = headers => fetch(claimUrl, { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ proof: receipts[0].claim.proof }) });
  assert.equal((await claim({ Cookie: cookie })).status, 401);
  assert.equal((await claim({ Authorization: 'Bearer ' + token })).status, 200);
  assert.equal((await claim({ Authorization: 'Bearer ' + token })).status, 200);
  const claimed = (await store.db.doc('requests_v1/' + id).get()).data();
  assert.equal(claimed.ownership.client_uid, user.uid);
  assert.equal(claimed.eligibility.basis, 'first_free');
  await store.db.doc('requests_v1/' + id).update({ 'workflow.stage': 'proposal_available', 'appointment.state': 'requested' });
  assert.equal((await getStatus({ Cookie: cookie })).status, 404);
  const fresh = await (await getStatus(authorization)).json();
  assert.equal(fresh.request.state, 'proposal_available');
  assert.equal(fresh.request.appointment_state, 'requested');
  assert.deepEqual(fresh.request.contact, receipts[0].request.contact);
  assert.equal(fresh.request.contact.masked_value, body.customer.contact.value[0] + '***@***');

  const bookingUrl = base + '/__test/requests/booking/' + id;
  assert.equal((await fetch(bookingUrl, { headers: { Cookie: cookie } })).status, 401);
  const bookingDetails = await (await fetch(bookingUrl, { headers: authorization })).json();
  assert.equal(bookingDetails.service_address, claimed.location.service_address || savedProfile.last_service_address);
  const provider = 'integration-gz20-mobile';
  await store.db.doc('request_professionals/' + provider).set({ name:'Service fictif', type:'mecanicien', active:true });
  const preference = { professional_id:provider, date:'2090-06-12', slot:'morning', revision:bookingDetails.request.booking_revision };
  const book = data => fetch(bookingUrl, { method:'PATCH',
    headers:{ ...authorization, Origin:base, 'Content-Type':'application/json' }, body:JSON.stringify(data) });
  assert.equal((await book(preference)).status, 422);
  const booked = await book({ ...preference, service_address:'Adresse fictive du rendez-vous' });
  assert.equal(booked.status, 200);
  assert.equal((await booked.json()).request.appointment_state, 'requested');
  const linked = (await store.db.doc('requests_v1/' + id).get()).data();
  assert.equal(linked.appointment_preference.service_address, 'Adresse fictive du rendez-vous');
  assert.equal((await profile.get()).data().last_service_address, 'Adresse fictive du rendez-vous');
  assert.deepEqual(linked.customer, claimed.customer);
  assert.deepEqual(linked.vehicle, claimed.vehicle);

  const protectedCollections = ['requests_v1', 'request_submissions', 'request_ledgers', 'request_entitlements', 'request_limits', 'request_vehicle_grants', 'request_professionals', 'request_outbox', 'request_public_refs', 'request_claims'];
  for (const collection of protectedCollections) {
    const response = await fetch(`${firestore}/${collection}/forged`, {
      method: 'PATCH', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { active: { booleanValue: true } } })
    });
    assert.equal(response.status, 403, collection + ' must reject direct client writes');
  }
  assert.equal((await fetch(`${firestore}/requests_v1/${id}`)).status, 403);
  assert.equal((await fetch(`${firestore}/requests_v1/${id}`, { headers: { Authorization: 'Bearer ' + token } })).status, 403);

  await t.test('admin processes phone-only and email-only requests in their original records', async () => {
    const adminEmail = `admin-${randomUUID()}@example.test`;
    const admin = await auth.createUser({ email: adminEmail, password, displayName: 'Administration fictive' });
    await auth.setCustomUserClaims(admin.uid, { greaz_local_admin: true });
    await store.db.doc('admins/' + admin.uid).set({ active: true });
    const adminLogin = await fetch('http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: adminEmail, password, returnSecureToken: true })
    });
    assert.equal(adminLogin.status, 200);
    const adminAuthorization = { Authorization: 'Bearer ' + (await adminLogin.json()).idToken };
    const adminUrl = base + '/__test/admin/quotes';
    const loadQueue = async () => {
      const response = await fetch(adminUrl, { headers: adminAuthorization });
      assert.equal(response.status, 200);
      return (await response.json()).requests;
    };
    const sendAction = (id, revision, action, data, headers = adminAuthorization) => fetch(adminUrl, {
      method: 'POST', headers: { ...headers, Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, revision, action, ...data })
    });
    for (const contact of [{ channel: 'phone', value: '+15145550109' }, { channel: 'email', value: 'client@example.test' }]) {
      const clientSession = await fetch(base + '/__test/request-session');
      const headers = { Cookie: clientSession.headers.get('set-cookie').split(';')[0] };
      const location = { sector: { kind: 'city', value: 'Laval' }, service_address: null };
      const submission = { ...body, submission_id: randomUUID(), customer: { first_name: 'Camille', contact }, location, vehicle: null };
      const submitted = await post(submission, headers);
      assert.equal(submitted.status, 201);
      const receipt = (await submitted.json()).request;
      const requestId = receipt.request_id;
      const load = async () => (await loadQueue()).find(row => row.id === requestId);
      const readClient = async () => {
        const response = await fetch(base + '/__test/requests/status/' + requestId, { headers });
        assert.equal(response.status, 200);
        return (await response.json()).request;
      };
      const act = async (action, data) => {
        const row = await load();
        assert.ok(row.actions.includes(action), action);
        const response = await sendAction(requestId, row.revision, action, data);
        assert.equal(response.status, 200, await response.text());
      };
      const incoming = await load();
      assert.equal(incoming.blocked, false);
      assert.deepEqual(incoming.contact, contact);
      assert.equal(incoming.address, null);
      assert.equal(incoming.vehicle, null);
      assert.equal((await sendAction(requestId, 0, 'assign', {}, authorization)).status, 403);
      assert.equal((await sendAction(requestId, 0, 'start')).status, 409);
      await act('assign');
      assert.equal((await load()).assignee, 'Administration fictive');
      assert.equal((await sendAction(requestId, 0, 'assign')).status, 409);
      const recordRef = store.db.doc('requests_v1/' + requestId);
      if (contact.channel === 'phone') {
        await recordRef.update({ 'customer.contact.value': 'N/D' });
        const invalid = await sendAction(requestId, (await load()).revision, 'start');
        assert.equal(invalid.status, 422);
        assert.equal((await invalid.json()).field, 'customer.contact.value');
      }
      await act('request_info', { message: 'Peux-tu préciser le modèle du véhicule ?' });
      const needsInfo = await readClient();
      assert.equal(needsInfo.state, 'needs_information');
      assert.equal(needsInfo.information_request, 'Peux-tu préciser le modèle du véhicule ?');
      assert.equal(needsInfo.editable, undefined);
      await act('save_details', { contact, location, vehicle: { make: 'Toyota' } });
      assert.ok((await load()).missing.includes('vehicle'));
      await act('start');
      assert.equal((await readClient()).state, 'processing');
      await act('publish_quote', { message: 'Une option au garage fictif.' });
      const options = await readClient();
      assert.equal(options.state, 'proposal_available');
      assert.equal(options.proposal, 'Une option au garage fictif.');
      if (contact.channel === 'email') {
        const appointment = { date: '2090-06-12', time: '13:30', garage: 'Garage fictif' };
        await act('plan_appointment', appointment);
        assert.equal((await readClient()).appointment_state, 'pending');
        await act('confirm_appointment');
        const confirmed = await readClient();
        assert.equal(confirmed.appointment_state, 'confirmed');
        assert.deepEqual(confirmed.appointment_details, appointment);
        assert.equal(confirmed.public_reference, receipt.public_reference);
      }
      assert.equal((await recordRef.get()).data().customer.secondary_contact, null);
      assert.equal((await store.db.collection('requests_v1').where('submission_id', '==', submission.submission_id).get()).size, 1);
      assert.equal((await store.db.doc('leads/' + requestId).get()).exists, false);
      assert.equal((await store.db.doc('appointments/' + requestId).get()).exists, false);

      if (contact.channel === 'phone') {
        const blockedResult = await post({ ...submission, submission_id: randomUUID() }, headers);
        assert.equal(blockedResult.status, 201);
        const blockedId = (await blockedResult.json()).request.request_id;
        const blocked = (await loadQueue()).find(row => row.id === blockedId);
        assert.equal(blocked.blocked, true);
        assert.equal(blocked.state, 'awaiting_membership');
        assert.equal((await sendAction(blockedId, blocked.revision, 'assign')).status, 200);
        assert.equal((await sendAction(blockedId, blocked.revision + 1, 'start')).status, 409);
      }
    }
  });
});
