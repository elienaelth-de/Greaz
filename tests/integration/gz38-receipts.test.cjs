const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createLocalStore } = require('../../server/local-store.cjs');

test('receipt projections require an atomic same-owner write and can only be removed together', async t => {
  assert.equal(process.env.GCLOUD_PROJECT, 'demo-greaz');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:19099');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
  const store = createLocalStore();
  t.after(() => store.close());
  const signup = await fetch('http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key', {
    method:'POST', headers:{ 'Content-Type':'application/json' },
    body:JSON.stringify({ email:'gz38-'+randomUUID()+'@example.test', password:'Greaz-Local-Test123!', returnSecureToken:true })
  });
  assert.equal(signup.status,200);
  const account = await signup.json();
  const id = randomUUID();
  const project = 'projects/demo-greaz/databases/(default)/documents';
  const expensePath = project + '/expenses/' + id;
  const historyPath = project + '/service_history/' + id;
  const fixture = {
    client_uid:account.localId, receipt_id:id, submission_id:id, vehicle_id:'vehicle', date:'2026-12-03',
    facture_url:'https://example.test/invoice.pdf', facture_name:'invoice.pdf'
  };
  const makeWrite = (name, data) => ({ update:{ name, fields:Object.fromEntries(Object.entries(data).map(([key,value]) =>
    [key, typeof value === 'number' ? { doubleValue:value } : { stringValue:value }])) } });
  const expense = makeWrite(expensePath,{ ...fixture, category:'entretien', total:85.25, history_id:id });
  const history = makeWrite(historyPath,{ ...fixture, expense_id:id, title:'Vidange', cost:85.25 });
  const commit = writes => fetch('http://127.0.0.1:18080/v1/'+project+':commit', {
    method:'POST', headers:{ Authorization:'Bearer '+account.idToken, 'Content-Type':'application/json' },
    body:JSON.stringify({ writes })
  });

  assert.equal((await commit([expense])).status,403);
  assert.equal((await commit([expense,makeWrite(historyPath,{ ...fixture, expense_id:id, facture_url:'https://example.test/other.pdf' })])).status,403);
  assert.equal((await store.db.doc('expenses/'+id).get()).exists,false);
  const paired = await commit([expense,history]);
  assert.equal(paired.status,200,await paired.text());
  const expenses = await store.db.collection('expenses').where('client_uid','==',account.localId).get();
  assert.deepEqual(expenses.docs.map(doc => doc.get('total')),[85.25]);
  assert.equal((await store.db.doc('service_history/'+id).get()).get('facture_url'),fixture.facture_url);

  assert.equal((await commit([{ delete:expensePath }])).status,403);
  assert.equal((await commit([{ delete:historyPath }])).status,403);
  const removal = await commit([{ delete:expensePath },{ delete:historyPath }]);
  assert.equal(removal.status,200,await removal.text());
  assert.equal((await store.db.doc('expenses/'+id).get()).exists,false);
  assert.equal((await store.db.doc('service_history/'+id).get()).exists,false);
});
