const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createLocalStore } = require('../../server/local-store.cjs');
const { createServer } = require('../../scripts/dev-server.cjs');
const { createVehicleTransferService } = require('../../server/vehicle-transfer.cjs');

test('GZ-26 verifies both parties, protects receipts and resumes a transfer after a lost response', async t => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:19099');
  const { db, auth } = createLocalStore();
  t.after(() => db.terminate());
  const server = createServer();
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const endpoint = origin + '/__test/requests/vehicle-transfers';
  const authUrl = 'http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key';
  const runId = randomUUID();
  async function user(label) {
    const email = `gz26-${label}-${runId}@example.test`;
    const password = 'Local-GZ26-Test-123!';
    const { uid } = await auth.createUser({ email, password });
    const response = await fetch(authUrl, {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ email, password, returnSecureToken:true })
    });
    assert.equal(response.status,200);
    return { uid, headers:{ Authorization: 'Bearer ' + (await response.json()).idToken } };
  }
  const [seller, buyer, other] = await Promise.all(['seller','buyer','other'].map(user));
  const sellerRef = db.doc('clients/' + seller.uid);
  const buyerRef = db.doc('clients/' + buyer.uid);
  const otherRef = db.doc('clients/' + other.uid);
  const corolla = { make:'Toyota', model:'Corolla', year:'2020', fuel:'Essence', km:'50000' };
  const exact = { ...corolla, vehicle_id:'transfer-one', vin:'JTDEPRAE0LJ000001', plate:'NOT-SHARED', financed:'Crédit', photo_url:'private.jpg', owner_note:'private' };
  const identical = { ...corolla, vehicle_id:'transfer-two' };
  const kept = db.collection('service_history').doc();
  const historical = db.collection('service_history').doc();
  const batch = db.batch();
  batch.set(sellerRef,{ vehicles:[exact,identical], address:'Profil vendeur', points:35 });
  batch.set(buyerRef,{ vehicles:[], address:'Profil acheteur', prenom:'Acheteur' });
  batch.set(otherRef,{ vehicles:[], prenom:'Deuxième acheteur' });
  for(let i=0;i<3;i++){
    batch.set(db.collection('service_history').doc(), { client_uid:seller.uid, vehicle_id:exact.vehicle_id,
      date:'2026-01-02', service_type:'vidange', title:'Nom confidentiel', cost:500, note:'Adresse privée', facture_url:'https://example.test/private' });
  }
  batch.set(kept,{ client_uid:seller.uid, vehicle_id:identical.vehicle_id, date:'2026-01-02', service_type:'inspection' });
  batch.set(historical,{ client_uid:seller.uid, vehicle_id:exact.vehicle_id, date:'2090-01-02', service_type:'inspection' });
  await batch.commit();
  const call = (actor, action, extras, override = {}) => fetch(endpoint, {
    method:'POST', headers:{ ...actor?.headers, 'Content-Type':'application/json', Origin:origin, ...override },
    body:JSON.stringify({ action,...extras })
  });
  const create = actor => call(actor,'create',{ vehicle_id:exact.vehicle_id });
  assert.equal((await create(null)).status,401);
  assert.equal((await create(other)).status,404);
  assert.equal((await call(seller,'create',{ vehicle_id:exact.vehicle_id },{ Origin:'https://example.test' })).status,403);
  const created = await create(seller);
  assert.equal(created.status,200);
  const transfer = await created.json();
  assert.match(transfer.code,/^[A-HJ-NP-Z2-9]{16}$/);
  assert.deepEqual(await (await create(seller)).json(),transfer);
  assert.equal((await call(seller,'claim',{ code:transfer.code })).status,404);
  assert.equal((await call(seller,'confirm',{ id:transfer.id })).status,409);
  assert.equal((await fetch(endpoint, { headers: other.headers }).then(res => res.json())).transfers.length,0);

  const claimResults = await Promise.all([buyer,other].map(actor => call(actor,'claim',{ code:transfer.code })));
  assert.deepEqual(claimResults.map(res => res.status).sort(),[200,404]);
  const winner = claimResults[0].ok ? buyer : other;
  const loser = winner === buyer ? other : buyer;
  const winnerRef = db.doc('clients/' + winner.uid);
  const claim = await claimResults.find(res => res.ok).json();
  assert.equal(claim.state,'claimed');
  assert.equal(claim.code,undefined);
  assert.deepEqual(await (await call(winner,'claim',{ code:transfer.code })).json(),claim);
  assert.equal((await winnerRef.get()).data().vehicles.length,0);
  assert.equal((await call(winner,'confirm',{ id:transfer.id })).status,404);
  assert.equal((await call(loser,'resume',{ id:transfer.id })).status,404);
  const previewUrl = endpoint + '?preview=' + transfer.id;
  assert.equal((await fetch(previewUrl,{ headers:winner.headers })).status,404);
  const preview = await (await fetch(previewUrl,{ headers:seller.headers })).json();
  assert.deepEqual(preview.buyer, { name: winner === buyer ? 'Acheteur' : 'Deuxième acheteur', contact: 'g***@e***' });
  assert.deepEqual(preview.vehicle, { ...corolla, vin: exact.vin });
  assert.deepEqual(preview.history, Array.from({length:3}, () =>
    ({ date:'2026-01-02', title:'Changement d’huile', service_type:'vidange' })));
  const privateRow = 'http://127.0.0.1:18080/v1/projects/demo-greaz/databases/(default)/documents/vehicle_transfer_sessions/' + transfer.id;
  for(const actor of [seller,winner,loser]) assert.equal((await fetch(privateRow,{ headers:actor.headers })).status,403);

  await sellerRef.update({ vehicles:[identical,exact] });
  const confirm = await call(seller,'confirm',{ id:transfer.id });
  assert.equal(confirm.status,200);
  assert.equal((await confirm.json()).state,'transferring');
  assert.deepEqual((await sellerRef.get()).data(),{ vehicles:[identical],address:'Profil vendeur',points:35 });
  assert.deepEqual((await winnerRef.get()).data().vehicles,[{ ...corolla, vin:exact.vin, vehicle_id:exact.vehicle_id }]);
  assert.equal((await call(seller,'confirm',{ id:transfer.id }).then(res => res.json())).state,'transferring');
  assert.equal((await create(winner).then(res => res.json())).id,transfer.id);

  // Interrupt after a smaller page commits, then let both parties retry concurrently.
  const paging = createVehicleTransferService(db,{ pageSize:1 });
  assert.equal((await paging.resume(seller.uid,transfer.id)).state,'transferring');
  await db.collection('service_history').add({ client_uid:seller.uid, vehicle_id:exact.vehicle_id, date:'2026-01-02', service_type:'inspection' });
  const resumed = await Promise.all([seller,winner].map(actor => call(actor,'resume',{ id:transfer.id })));
  for(const response of resumed){
    assert.equal(response.status,200);
    const complete = await response.json();
    assert.equal(complete.state,'completed');
    assert.equal(complete.count,3);
  }
  const history = await db.collection('service_history').where('client_uid','==',winner.uid).get();
  assert.equal(history.size,3);
  for(const row of history.docs){
    const { created_at, ...data } = row.data();
    assert.ok(created_at);
    assert.deepEqual(data,{ client_uid:winner.uid, vehicle_id:exact.vehicle_id, vehicle_label:'2020 Toyota Corolla',
      source:'vehicle_transfer', date:'2026-01-02', title:'Changement d’huile', service_type:'vidange' });
  }
  assert.equal((await kept.get()).get('client_uid'),seller.uid);
  assert.equal((await historical.get()).get('client_uid'),seller.uid);
  const sellerHistory = await db.collection('service_history').where('client_uid','==',seller.uid).get();
  assert.equal(sellerHistory.size,6);
  assert.equal((await create(winner).then(res => res.json())).state,'pending');

  let instant = Date.now();
  const timed = createVehicleTransferService(db,{ now:() => instant });
  const expiring = await timed.create(seller.uid,identical.vehicle_id);
  instant += 25 * 3600000;
  await assert.rejects(timed.claim(loser.uid,expiring.code),{ code:'TRANSFER_UNAVAILABLE' });
  const replacement = await timed.create(seller.uid,identical.vehicle_id);
  assert.notEqual(replacement.id,expiring.id);
  await timed.claim(loser.uid,replacement.code);
  assert.equal((await timed.cancel(seller.uid,replacement.id)).state,'cancelled');
  await assert.rejects(timed.confirm(seller.uid,replacement.id),{ code:'TRANSFER_CLOSED' });
  for(let i=0;i<6;i++) await assert.rejects(timed.claim(loser.uid,'wrong'),{ code:'TRANSFER_UNAVAILABLE' });
  await assert.rejects(timed.claim(loser.uid,'wrong'),{ code:'TRANSFER_RATE_LIMIT' });
});
