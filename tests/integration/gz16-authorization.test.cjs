const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { createLocalStore } = require('../../server/local-store.cjs');
const { createServer } = require('../../scripts/dev-server.cjs');

test('GZ-16: local authorization separates visitor, owner, other client and staff', async t => {
  assert.equal(process.env.GCLOUD_PROJECT, 'demo-greaz');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:19099');
  const store = createLocalStore();
  const { auth, db } = store;
  t.after(() => store.close());
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = 'http://127.0.0.1:' + server.address().port;
  const firestore = 'http://127.0.0.1:18080/v1/projects/demo-greaz/databases/(default)/documents';
  const loginUrl = 'http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key';
  const key = randomUUID();
  async function identity(label, { claim = false, listed = false } = {}) {
    const email = `gz16-${label}-${key}@example.test`;
    const password = 'Local-GZ16-Test123!';
    const { uid } = await auth.createUser({ email, password });
    if (claim) await auth.setCustomUserClaims(uid, { greaz_local_admin: true });
    if (listed) await db.doc('admins/' + uid).set({ role: 'support' });
    const login = await fetch(loginUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }) });
    assert.equal(login.status, 200);
    return { uid, headers: { Authorization: 'Bearer ' + (await login.json()).idToken } };
  }
  const visitor = { headers: {} };
  const owner = await identity('owner');
  const other = await identity('other', { listed: true });
  const staff = await identity('staff', { claim: true, listed: true });
  const claimOnly = await identity('claim-only', { claim: true });
  const docs = [
    ['clients/' + owner.uid, { prenom: 'Camille', points: 10, membre: false }],
    ['leads/' + key, { client_uid: owner.uid, status: 'nouveau' }],
    ['appointments/' + key, { client_uid: owner.uid, status: 'en_attente' }],
    ['rental_leads/' + key, { client_uid: owner.uid }],
    ['service_history/' + key, { client_uid: owner.uid }],
    ['expenses/' + key, { client_uid: owner.uid }],
    ['chats/' + owner.uid, { client_uid: owner.uid }],
    ['vehicle_transfers/' + key, { from_uid: owner.uid, claimed_by_uid: null, status: 'pending' }]
  ];
  const serverOnly = ['requests_v1', 'request_submissions', 'request_ledgers', 'request_entitlements',
    'request_limits', 'request_vehicle_grants', 'request_professionals', 'request_outbox',
    'request_public_refs', 'request_claims'];
  const batch = db.batch();
  for (const [path, data] of docs) batch.set(db.doc(path), data);
  for (const collection of serverOnly) batch.set(db.doc(collection + '/' + key), { owner: owner.uid });
  batch.set(db.doc('mechanics_public/' + key), { name: 'Garage fictif' });
  batch.set(db.doc('crm_client_internal/' + key), { note: 'Note fictive' });
  await batch.commit();

  const get = (path, actor) => fetch(firestore + '/' + path, { headers: actor.headers });
  const patch = (path, actor, fields) => {
    const query = new URLSearchParams(Object.keys(fields).map(name => ['updateMask.fieldPaths', name]));
    return fetch(firestore + '/' + path + '?' + query, { method: 'PATCH',
      headers: { ...actor.headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
  };
  for (const actor of [visitor, owner, other, staff, claimOnly]) {
    assert.equal((await get('mechanics_public/' + key, actor)).status, 200);
    for (const [path] of docs) {
      assert.equal((await get(path, actor)).status, actor === owner || actor === staff ? 200 : 403, path);
    }
    for (const collection of serverOnly) {
      assert.equal((await get(collection + '/' + key, actor)).status, 403, collection);
    }
    assert.equal((await get('crm_client_internal/' + key, actor)).status, actor === staff ? 200 : 403);
    assert.equal((await get('admins/' + staff.uid, actor)).status, actor === staff ? 200 : 403);
    const queue = await fetch(root + '/__test/admin/quotes', { headers: actor.headers });
    assert.equal(queue.status, actor === visitor ? 401 : actor === staff ? 200 : 403);
    const file = new FormData();
    file.set('file', new Blob(['Document fictif'], { type: 'text/plain' }), 'fixture.txt');
    const upload = await fetch(root + '/__test/services/upload-file', { method: 'POST', body: file, headers: actor.headers });
    assert.equal(upload.status, 501);
  }

  const review = {
    mechanic_id:{ stringValue:key }, rating:{ integerValue:'5' },
    author_name:{ stringValue:'Alex <fictif>' }, comment:{ stringValue:'Bon service & bon accueil.' }
  };
  const createReview = (suffix, fields, transforms = true) => fetch(firestore + ':commit', {
    method:'POST', headers:{ 'Content-Type':'application/json' },
    body:JSON.stringify({ writes:[{
      update:{ name:'projects/demo-greaz/databases/(default)/documents/reviews/'+key+'-'+suffix, fields },
      currentDocument:{ exists:false },
      ...(transforms ? { updateTransforms:[{ fieldPath:'created_at', setToServerValue:'REQUEST_TIME' }] } : {})
    }] })
  });
  assert.equal((await createReview('valid',review)).status,200);
  const readReview = await get('reviews/'+key+'-valid',visitor);
  assert.equal(readReview.status,200);
  assert.deepEqual((await readReview.json()).fields.author_name,review.author_name);
  assert.equal((await createReview('date',review,false)).status,403);
  assert.equal((await createReview('rating',{ ...review, rating:{ integerValue:'6' } })).status,403);
  assert.equal((await createReview('author',{ ...review, author_name:{ stringValue:'a'.repeat(81) } })).status,403);
  assert.equal((await createReview('comment',{ ...review, comment:{ stringValue:'a'.repeat(2001) } })).status,403);
  assert.equal((await createReview('extra',{ ...review, bio:{ stringValue:'Champ inattendu' } })).status,403);
  assert.equal((await patch('reviews/'+key+'-valid',visitor,{ comment:{ stringValue:'Changement' } })).status,403);
  assert.equal((await patch('mechanics_public/'+key,visitor,{ name:{ stringValue:'Autre nom' } })).status,403);

  for (const collection of ['leads', 'appointments', 'vehicle_transfers', 'clients']) {
    assert.equal((await get(collection, visitor)).status, 403);
    assert.equal((await get(collection, other)).status, 403);
    assert.equal((await get(collection, staff)).status, 200);
  }
  for (const collection of ['leads', 'appointments', 'service_history', 'expenses']) {
    const query = actor => fetch(firestore + ':runQuery', {
      method: 'POST', headers: { ...actor.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery: {
        from: [{ collectionId: collection }],
        where: { fieldFilter: { field: { fieldPath: 'client_uid' }, op: 'EQUAL', value: { stringValue: owner.uid } } }
      } })
    });
    const ownResults = await query(owner);
    assert.equal(ownResults.status, 200, collection);
    assert.ok((await ownResults.json()).some(row => row.document?.name.endsWith('/' + key)));
    assert.equal((await query(other)).status, 403, collection);
  }
  const pricePath = 'price_checks/' + key;
  await db.doc(pricePath).set({ repair:'fixture_privacy',price:420,client_uid:owner.uid,city:'Secteur fictif' });
  assert.equal((await get(pricePath,visitor)).status,403);
  assert.equal((await get(pricePath,owner)).status,403);
  const samples = await fetch(root+'/__test/price-samples?repair=fixture_privacy');
  assert.equal(samples.status,200);
  assert.deepEqual(await samples.json(),{ samples:[{ price:420,submitted_at:null }] });
  assert.equal((await fetch(root+'/__test/price-samples?repair=../../private')).status,400);
  const profilePath = 'clients/' + owner.uid;
  assert.equal((await patch(profilePath, owner, { prenom: { stringValue: 'Camille QA' } })).status, 200);
  for (const fields of [{ points: { integerValue: '50' } }, { membre: { booleanValue: true } }, { role: { stringValue: 'founder' } }]) {
    assert.equal((await patch(profilePath, owner, fields)).status, 403);
  }
  assert.equal((await patch('admins/' + owner.uid, owner, { role: { stringValue: 'founder' } })).status, 403);
  assert.equal((await patch('leads/' + key, other, { status: { stringValue: 'ferme' } })).status, 403);
  assert.equal((await patch('leads/' + key, staff, { status: { stringValue: 'ferme' } })).status, 200);
  assert.equal((await patch('leads/guest-' + key, visitor, { status: { stringValue: 'nouveau' } })).status, 200);
  assert.equal((await get('leads/guest-' + key, visitor)).status, 403);
  assert.equal((await patch('leads/other-' + key, other, { client_uid: { stringValue: owner.uid } })).status, 403);
  const appointment = 'appointments/' + key;
  const remove = (path, actor) => fetch(firestore + '/' + path, { method: 'DELETE', headers: actor.headers });
  const date = { date: { stringValue: '2099-12-20' }, time_slot: { stringValue: 'matin' } };
  assert.equal((await patch(appointment, other, date)).status, 403);
  assert.equal((await remove(appointment, other)).status, 403);
  assert.equal((await patch(appointment, owner, { ...date, status: { stringValue: 'confirme' } })).status, 403);
  assert.equal((await patch(appointment, owner, { ...date, client_uid: { stringValue: other.uid } })).status, 403);
  assert.equal((await patch(appointment, owner, { ...date, description: { stringValue: '<b>Note</b>' } })).status, 403);
  assert.equal((await patch(appointment, owner, { ...date, description: { stringValue: 'Vérifier les freins' } })).status, 200);
  for (const impossible of ['2000-02-02', '2099-02-30']) {
    assert.equal((await patch(appointment, owner, { date: { stringValue: impossible } })).status, 403);
  }
  const draftBooking = 'appointments/preference-' + key;
  const baseBooking = { ...date, status: { stringValue: 'en_attente' }, client_uid: { stringValue: owner.uid },
    mechanic_type: { stringValue: 'garage' } };
  assert.equal((await patch(draftBooking, owner, { ...baseBooking, date: { stringValue: '2000-01-01' } })).status, 403);
  assert.equal((await patch(draftBooking, owner, { ...baseBooking, mechanic_type: { stringValue: 'mecanicien' } })).status, 403);
  assert.equal((await patch(draftBooking, owner, { ...baseBooking, client_address: { stringValue: 'Rue fictive' } })).status, 403);
  assert.equal((await patch(draftBooking, owner, baseBooking)).status, 200);
  assert.equal((await patch(appointment, staff, { confirmation_sent: { booleanValue: true } })).status, 403);
  await db.doc(appointment).update({ confirmation_sent:true });
  assert.equal((await patch(appointment, owner, date)).status, 403);
  assert.equal((await remove(appointment, owner)).status, 403);
  await db.doc(appointment).update({ confirmation_sent: false, status: 'confirme' });
  assert.equal((await patch(appointment, owner, date)).status, 403);
  assert.equal((await remove(appointment, owner)).status, 403);
  await db.doc(appointment).update({ status: 'en_attente' });
  assert.equal((await remove(appointment, owner)).status, 200);
  assert.equal((await db.doc(appointment).get()).exists, false);
  const transfer = 'vehicle_transfers/' + key;
  assert.equal((await patch(transfer, other, { claimed_by_uid: { stringValue: other.uid } })).status, 403);
  assert.equal((await patch(transfer, owner, { status: { stringValue: 'cancelled' } })).status, 200);
});
