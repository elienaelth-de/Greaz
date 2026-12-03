const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setTimeout:delay } = require('node:timers/promises');
const { createLocalStore } = require('../../server/local-store.cjs');
const { createLocalRequestApi } = require('../../server/local-request-api.cjs');
const { createServer } = require('../../scripts/dev-server.cjs');
const fixture = require('../../test-support/request-examples.json')[0].submission;

async function until(read, predicate) {
  const end = Date.now() + 8000;
  while (Date.now() < end) {
    const value = await read();
    if (predicate(value)) return value;
    await delay(60);
  }
  assert.fail('l’état attendu ne s’est pas présenté');
}

test('GZ-28 retains requests and conversations through notification failure and deduplicates retries', async t => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:18080');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:19099');
  const store = createLocalStore();
  const { db,auth } = store;
  t.after(() => store.close());
  const server = createServer({ requestApi:createLocalRequestApi({
    store, secret:'gz28-test-secret-synthetic-environment',
    notificationTransport:async () => { throw new Error('Détail confidentiel du fournisseur'); }
  }) });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = 'http://127.0.0.1:' + server.address().port;
  const tag = randomUUID();
  async function identity(label, staff = false) {
    const email = 'gz28-' + label + '-' + tag + '@example.test';
    const password = 'Gz28-Local-Test!';
    const { uid } = await auth.createUser({ email,password });
    if (staff) {
      await auth.setCustomUserClaims(uid,{ greaz_local_admin:true });
      await db.doc('admins/' + uid).set({ role:'gestionnaire' });
    }
    const login = await fetch('http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key',{
      method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ email,password,returnSecureToken:true })
    });
    assert.equal(login.status,200);
    return { uid, headers:{ Authorization:'Bearer ' + (await login.json()).idToken } };
  }
  const [client,admin] = await Promise.all([identity('client'),identity('admin',true)]);
  await db.doc('clients/' + client.uid).set({ prenom:'Camille', points:0 });
  const send = (path, actor, body) => fetch(root + path,{
    headers:{ ...actor?.headers, ...(body ? { Origin:root,'Content-Type':'application/json' } : {}) },
    ...(body ? { method:'POST',body:JSON.stringify(body) } : {})
  });
  const requestPath = '/__test/requests';
  const docsPath = 'http://127.0.0.1:18080/v1/projects/demo-greaz/databases/(default)/documents';
  const deliveryPath = '/__test/admin/deliveries';
  const clientChat = requestPath + '/chat';
  assert.equal((await send(deliveryPath,null)).status,401);
  assert.equal((await send(deliveryPath,client)).status,403);

  const submission = { ...fixture, submission_id:randomUUID() };
  const saved = await send(requestPath,client,submission);
  assert.equal(saved.status,201);
  const { request } = await saved.json();
  const id = request.request_id;
  const outbox = db.doc('request_outbox/' + id);
  const job = async () => (await outbox.get()).data().admin_notification;
  await until(job, value => value.state === 'failed');
  assert.equal((await job()).last_error,'DELIVERY_FAILED');
  const replay = await send(requestPath,client,submission);
  assert.equal(replay.status,200);
  assert.deepEqual((await replay.json()).request,request);
  assert.equal((await job()).state,'failed');

  const operations = await send(deliveryPath,admin);
  assert.equal(operations.status,200);
  const firstPage = await operations.json();
  const list = [...firstPage.deliveries];
  for (let cursor = firstPage.next; cursor;) {
    const page = await (await send(deliveryPath + '?after=' + cursor,admin)).json();
    list.push(...page.deliveries);
    cursor = page.next;
  }
  const row = list.find(entry => entry.id === id);
  assert.equal(row.reference,request.public_reference);
  assert.equal(row.can_retry,true);
  assert.deepEqual(Object.keys(row).sort(),['attempts','can_retry','error','id','kind','last_attempt_at','reference','state']);
  assert.doesNotMatch(JSON.stringify(list),/Détail confidentiel/);
  const statuses = await Promise.all([send(deliveryPath,admin,{ id }),send(deliveryPath,admin,{ id })]);
  assert.ok(statuses.every(response => response.status === 200));
  await until(job, value => value.state === 'sent');
  assert.equal((await job()).attempts,2);
  const receiptRef = db.doc('notification_delivery_receipts/' + id);
  const receipt = (await receiptRef.get()).data();
  assert.equal(receipt.simulated,true);
  // Simulate a process interruption after the provider receipt and before finishing the job.
  await outbox.update({ 'admin_notification.state':'sending', 'admin_notification.lease_until':Date.now() - 1 });
  const resumed = await send(deliveryPath,admin,{ id });
  assert.deepEqual(await resumed.json(),{ state:'sent' });
  assert.deepEqual((await receiptRef.get()).data(),receipt);
  assert.equal((await send(requestPath + '/status/' + id,client)).status,200);

  const attempt = { message_id:randomUUID(), text:'Message GZ28 ' + tag };
  assert.equal((await send(clientChat,client,{ ...attempt,uid:admin.uid })).status,422);
  assert.equal((await send(clientChat,client,{ ...attempt,message_id:[attempt.message_id] })).status,422);
  const posts = await Promise.all([send(clientChat,client,attempt),send(clientChat,client,attempt)]);
  assert.deepEqual(posts.map(response => response.status).sort(),[200,201]);
  assert.equal((await send(clientChat,client,{ ...attempt,text:'Texte changé' })).status,409);
  const reply = { message_id:randomUUID(), text:'Réponse GZ28', uid:client.uid };
  assert.equal((await send('/__test/admin/chat',client,reply)).status,403);
  const replies = await Promise.all([send('/__test/admin/chat',admin,reply),send('/__test/admin/chat',admin,reply)]);
  assert.deepEqual(replies.map(response => response.status).sort(),[200,201]);
  const conversation = (await db.doc('chats/' + client.uid).get()).data();
  assert.deepEqual(conversation.messages.map(({from,text}) => ({from,text})),[
    { from:'client',text:attempt.text },{ from:'admin',text:reply.text }
  ]);
  assert.equal(conversation.unread_by_client,true);
  for (const message of conversation.messages) {
    await until(async () => await db.doc('notification_delivery_receipts/' + message.id).get(), snapshot => snapshot.exists);
    const notification = await db.doc('request_outbox/' + message.id).get();
    assert.doesNotMatch(JSON.stringify(notification.data()),new RegExp(tag));
  }

  const mutate = field => fetch(docsPath + '/chats/' + client.uid + '?updateMask.fieldPaths=' + field,{
    method:'PATCH', headers:{ ...client.headers,'Content-Type':'application/json' },
    body:JSON.stringify({ fields:{ [field]:{ booleanValue:false } } })
  });
  assert.equal((await mutate('last_message')).status,403);
  assert.equal((await mutate('unread_by_client')).status,200);
});
