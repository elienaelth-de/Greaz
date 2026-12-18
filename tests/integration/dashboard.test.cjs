'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createLocalStore } = require('../../server/local-store.cjs');
const V = require('../../greaz-vehicles.js');
let store;
after(() => store?.close());

test('fleet creation races, replacement archive, downgrade, direct writes and account isolation',async () => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:18080');
  store ||= createLocalStore();
  const { db, auth } = store;
  const email = randomUUID()+'@greaz.example', password = randomUUID();
  const {uid} = await auth.createUser({email,password});
  const ref = db.doc('clients/'+uid);
  await ref.set({vehicles:[]});
  const add = id => V.updateProfile(db,uid,id,{make:'Toyota',model:'RAV4'},{create:true});
  const results = await Promise.allSettled([add('first'),add('second')]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length,1);
  assert.equal(results.find(r => r.status === 'rejected').reason.code,'VEHICLE_LIMIT');
  const id = (await ref.get()).get('vehicles')[0].vehicle_id;
  await V.updateProfile(db,uid,id,{},{remove:true});
  await add('replacement');
  assert.equal((await ref.collection('archived_vehicles').doc(id).get()).get('vehicle_id'),id);
  const login = await fetch('http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true}) });
  const headers = { Authorization:'Bearer '+(await login.json()).idToken,'Content-Type':'application/json' };
  const base = 'http://127.0.0.1:18080/v1/projects/demo-greaz/databases/(default)/documents/clients/';
  const patch = (field,value) => fetch(base+uid+'?updateMask.fieldPaths='+field,{method:'PATCH',headers,body:JSON.stringify({fields:{[field]:value}})});
  assert.equal((await patch('vehicles',{arrayValue:{values:[{mapValue:{}},{mapValue:{}}]}})).status,403);
  assert.equal((await patch('vehicle_plan',{mapValue:{fields:{limit:{integerValue:4}}}})).status,403);
  assert.equal((await fetch(base+randomUUID(),{headers})).status,403);
  await ref.update({vehicle_plan:{limit:2,expires_ms:Date.now()+60000}});
  await add('additional');
  await ref.update({vehicle_plan:{limit:2,expires_ms:0}});
  await assert.rejects(add('third'),{code:'VEHICLE_LIMIT'});
  await V.updateProfile(db,uid,'additional',{color:'Gris'});
  assert.equal((await ref.get()).get('vehicles').length,2);
});

test('dashboard seed converges and legacy member confirmations and cancellations are atomic',async () => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:18080');
  const { promisify } = require('node:util');
  const run = promisify(require('node:child_process').execFile);
  const env = { ...process.env,GREAZ_DEMO_PASSWORD:randomUUID() };
  const seed = () => run(process.execPath,['scripts/seed-dashboard.cjs'],{env});
  await seed();
  await seed();
  store ||= createLocalStore();
  const { db } = store;
  for(const [type,total] of [['electric',180],['gasoline',785]]){
    const uid = 'greaz-demo-'+type;
    const records = await db.collection('expenses').where('client_uid','==',uid).get();
    assert.equal(records.docs.filter(doc => doc.get('date').startsWith('2026')).reduce((sum,doc) => sum+doc.get('total'),0),total);
    const points = await db.collection('reward_entries').where('uid','==',uid).get();
    assert.equal(points.size,4);
    assert.equal(points.docs.reduce((sum,doc) => sum+doc.get('points'),0),20);
  }
  const actor = {uid:randomUUID(),localAdmin:true};
  const uid = 'greaz-demo-electric';
  const id = uid+'-en_attente';
  await db.doc('admins/'+actor.uid).set({role:'gestionnaire'});
  await db.doc('appointments/'+id).update({date:'2098-01-01'});
  const { confirmLegacyAppointment, cancelLegacyAppointment } = require('../../server/admin-assignments.cjs');
  const balance = async () => (await db.doc('clients/'+uid).get()).get('points');
  await Promise.all([1,2].map(() => confirmLegacyAppointment(store,actor,{id})));
  assert.equal(await balance(),30);
  await Promise.all([1,2].map(() => cancelLegacyAppointment(store,actor,{id})));
  assert.equal(await balance(),20);
});

test('concurrent legacy claims cannot exceed the fleet limit or consume a rejected code',async () => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:18080');
  store ||= createLocalStore();
  const {db} = store;
  const uid = randomUUID(), buyer = db.doc('clients/'+uid);
  await buyer.set({vehicles:[], vehicle_plan:{limit:3,expires_ms:0}});
  const offers = [randomUUID(),randomUUID()].map(id=>db.doc('vehicle_transfers/'+id));
  for(const offer of offers) await offer.set({
    status:'pending', from_uid:'seller', vehicle:{vehicle_id:offer.id,photo_url:'private'}
  });
  const claim = offer=>V.claimTransfer(db,uid,offer.id,new Date());
  const attempts = await Promise.allSettled(offers.map(claim));
  const rejected = attempts.findIndex(result=>result.status==='rejected');
  assert.equal(attempts.filter(result=>result.status==='fulfilled').length,1);
  assert.equal(attempts[rejected].reason.code,'VEHICLE_LIMIT');
  const pending = offers[rejected], claimed = offers[1-rejected];
  assert.equal((await pending.get()).get('status'),'pending');
  assert.equal((await claimed.get()).get('claimed_by_uid'),uid);
  assert.deepEqual((await buyer.get()).get('vehicles'),[{vehicle_id:claimed.id,photo_url:''}]);
  await buyer.update({vehicle_plan:{limit:2,expires_ms:Date.now()+60000}});
  await claim(pending);
  assert.equal((await buyer.get()).get('vehicles').length,2);
  await assert.rejects(claim(pending),/utilisé/);
});
