const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createLocalStore } = require('../../server/local-store.cjs');
const { createServer } = require('../../scripts/dev-server.cjs');
const { createMembershipService } = require('../../server/local-membership.cjs');
const fixture = require('../../test-support/request-examples.json')[0].submission;

test('GZ-27 separates checkout from rights and journals server-verified rewards exactly once', async t => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:19099');
  const store = createLocalStore();
  const { db, auth } = store;
  t.after(() => store.close());
  const server = createServer();
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = 'http://127.0.0.1:' + server.address().port;
  const clientApi = '/__test/requests/membership';
  const adminApi = '/__test/admin/membership';
  const tag = randomUUID();
  async function identity(label, { claim = false, listed = false } = {}) {
    const email = `gz27-${label}-${tag}@example.test`;
    const password = 'Local-GZ27-Test-123!';
    const { uid } = await auth.createUser({ email,password });
    if (claim) await auth.setCustomUserClaims(uid,{ greaz_local_admin:true });
    if (listed) await db.doc('admins/' + uid).set({ role:'gestionnaire' });
    const response = await fetch('http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key',{
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ email,password,returnSecureToken:true })
    });
    assert.equal(response.status,200);
    return { uid, headers:{ Authorization:'Bearer '+(await response.json()).idToken } };
  }
  const [client, other, admin, claimOnly, listedOnly] = await Promise.all([
    identity('client'),identity('other'),identity('staff',{claim:true,listed:true}),
    identity('claim',{claim:true}),identity('listed',{listed:true})
  ]);
  const profile = db.doc('clients/' + client.uid);
  const otherProfile = db.doc('clients/' + other.uid);
  const complete = { prenom:'Camille',email:'client-ready@example.test' };
  const formerlyComplete = { ...complete,address:'25 rue du Test',birthdate:'1990-01-01',insurer:'Intact',insurer_since:'1 an',
    vehicles:[{ vehicle_id:'test-vehicle', financed:'Comptant' }] };
  await profile.set({ points:45, prenom:'Camille', membre:true });
  await otherProfile.set({ ...formerlyComplete, points:35 });
  const send = (path, actor, body) => fetch(root+path, {
    headers:{ ...actor?.headers, ...(body ? { Origin:root,'Content-Type':'application/json' } : {}) },
    ...(body ? { method:'POST',body:JSON.stringify(body) } : {})
  });
  const status = async actor => (await (await send(clientApi,actor)).json()).membership;
  const checkout = (actor, action, id) => send(clientApi,actor,{ action,...(id ? { checkout_id:id } : {}) });
  const proof = { action:'activate', uid:client.uid, reference:'pi_test_'+tag, active_until:'2099-01-01T00:00:00.000Z' };
  const firestore = 'http://127.0.0.1:18080/v1/projects/demo-greaz/databases/(default)/documents';
  const patch = (actor, field, value) => fetch(firestore+'/clients/'+client.uid+'?updateMask.fieldPaths='+field,{
    method:'PATCH',headers:{ ...actor.headers,'Content-Type':'application/json' },body:JSON.stringify({ fields:{ [field]:value } })
  });

  assert.equal((await send(clientApi,null)).status,401);
  assert.equal((await status(client)).active,false);
  assert.equal((await status(client)).state,'unverified'); // The legacy membre marker is insufficient.
  assert.equal((await send(clientApi,client,{ action:'open', uid:other.uid })).status,422);
  for (const actor of [client,other,claimOnly,listedOnly]) {
    assert.equal((await send(adminApi,actor,proof)).status,403);
  }
  for (const actor of [client,admin]) {
    assert.equal((await patch(actor,'points',{integerValue:'800'})).status,403);
    assert.equal((await patch(actor,'membre',{booleanValue:false})).status,403);
    assert.equal((await patch(actor,'role',{stringValue:'founder'})).status,403);
    assert.equal((await fetch(firestore+'/reward_opening_balances/'+client.uid,{ headers:actor.headers })).status,403);
  }
  const openings = await Promise.all([checkout(client,'open'),checkout(client,'open')].map(async res => (await (await res).json()).membership));
  assert.equal(openings[0].state,'open');
  assert.equal(openings[0].checkout_id,openings[1].checkout_id);
  const id = openings[0].checkout_id;
  assert.equal((await checkout(other,'pending',id)).status,409);
  assert.equal((await (await checkout(client,'pending',id)).json()).membership.state,'pending');
  assert.equal((await status(client)).active,false);
  assert.equal((await (await checkout(client,'abandon',id)).json()).membership.state,'abandoned');
  assert.equal((await status(client)).active,false);
  const newId = (await (await checkout(client,'open')).json()).membership.checkout_id;
  assert.notEqual(newId,id);
  assert.equal((await checkout(client,'pending',id)).status,409);
  await checkout(client,'pending',newId);
  const activated = await Promise.all([send(adminApi,admin,proof), send(adminApi,admin,proof)]);
  assert.deepEqual((await Promise.all(activated.map(response => response.json()))).map(row => row.replayed).sort(),[false,true]);
  assert.equal((await send(adminApi,admin,{ ...proof, uid:other.uid })).status,409);
  const inspect = async actor => (await (await send(adminApi,admin,{ action:'inspect', uids:[actor.uid] })).json()).memberships[actor.uid];
  assert.deepEqual(await status(client),await inspect(client));
  assert.equal((await status(client)).state,'active');

  await profile.update(complete);
  const requestPath = '/__test/requests';
  const first = { ...fixture, submission_id:randomUUID() };
  const second = { ...fixture, submission_id:randomUUID() };
  const concurrent = await Promise.all([
    checkout(client,'profile'),checkout(client,'profile'),send(requestPath,client,first),
    send(requestPath,client,first),send(requestPath,client,second)
  ]);
  assert.deepEqual(concurrent.map(response => response.status).sort(),[200,200,200,201,201]);
  const outcomes = await Promise.all(concurrent.map(response => response.json()));
  assert.equal(outcomes[0].earned + outcomes[1].earned,10);
  assert.equal(outcomes[2].request.request_id,outcomes[3].request.request_id);
  assert.deepEqual(outcomes[4].request.reward,{ points:10 });
  assert.equal((await profile.get()).get('points'),75);
  assert.equal((await db.doc('reward_opening_balances/'+client.uid).get()).get('opening_points'),45);
  const entries = await db.collection('reward_entries').where('uid','==',client.uid).get();
  assert.deepEqual(entries.docs.map(doc => doc.get('kind')).sort(),['profile','request','request']);
  assert.equal((await (await checkout(other,'profile')).json()).earned,0); // Existing completed profile.
  assert.equal((await otherProfile.get()).get('points'),35);

  const future = createMembershipService({ store, now:() => Date.parse('2099-01-02T00:00:00.000Z') });
  assert.equal((await future.customer(client.uid)).membership.state,'expired');
  const cancellation = { action:'cancel', uid:client.uid, reference:'cancel_'+tag };
  assert.equal((await (await send(adminApi,admin,cancellation)).json()).membership.state,'cancelled');
  assert.equal((await (await send(adminApi,admin,proof)).json()).replayed,true);
  assert.equal((await status(client)).state,'cancelled');
  assert.deepEqual(await status(client),await inspect(client));
  const blocked = await (await send(requestPath,client,{ ...fixture, submission_id:randomUUID() })).json();
  assert.equal(blocked.request.state,'received'); // The original free allowance is still available.
  const later = await (await send(requestPath,client,{ ...fixture, submission_id:randomUUID() })).json();
  assert.equal(later.request.state,'awaiting_membership');
  assert.equal((await profile.get()).get('points'),75);
  const newClient = await identity('new-ready');
  const newProfile = db.doc('clients/' + newClient.uid);
  await newProfile.set({ prenom:'Camille',email:'contact@example.test',points:0 });
  const firstProfileAwards = await Promise.all([checkout(newClient,'profile'),checkout(newClient,'profile')]
    .map(async response => (await (await response).json()).earned));
  assert.deepEqual(firstProfileAwards.sort((a,b) => a-b),[0,10]);
  assert.equal((await newProfile.get()).get('points'),10);
  const audits = await db.collection('membership_reviews').where('uid','==',client.uid).get();
  assert.deepEqual(audits.docs.map(doc => doc.get('action')).sort(),['activate','cancel']);
  assert.ok(audits.docs.every(doc => doc.get('operator_uid') === admin.uid));
});
