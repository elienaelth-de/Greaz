const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const vm = require('node:vm');
const { createLocalStore } = require('../../server/local-store.cjs');
const { createLocalRequestApi } = require('../../server/local-request-api.cjs');
const { createServer } = require('../../scripts/dev-server.cjs');
const { createRecord } = require('../../contracts/requests-v1.cjs');
const submission = require('../../test-support/request-examples.json')[0].submission;

const html = readFileSync('index.html', 'utf8');
const source = (start,end) => html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));
let localStore;
after(() => localStore?.close());

test('GZ-24 pages a long history and a filtered period and reuses the aggregate instead of downloading reviews', async t => {
  assert.equal(process.env.GCLOUD_PROJECT,'demo-greaz');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:18080');
  localStore = createLocalStore();
  const { db } = localStore;
  const uid = randomUUID();
  const batch = db.batch();
  for(let i=0;i<240;i++){
    const date = '2026-08-'+String(1+i%28).padStart(2,'0');
    batch.set(db.collection('service_history').doc(), {client_uid:uid,date,saved:3});
  }
  for(let i=0;i<180;i++){
    const date = (i < 120 ? '2026-08-' : '2026-09-')+String(1+i%28).padStart(2,'0');
    batch.set(db.collection('expenses').doc(), {client_uid:uid,date,vehicle_id:i%2 ? 'a' : 'b',
      category:i%3 ? 'carburant' : 'autres',total:10});
  }
  for(let i=0;i<60;i++) batch.set(db.collection('reviews').doc(), {mechanic_id:uid,rating:1+i%5});
  await batch.commit();
  const aggregates = [];
  const context = vm.runInNewContext(
    source('async function firestorePage(', 'function addPageControl(') +
    source('function expenseQuery(', 'let expenseLoadVersion') +
    source('const ratingSummaries =', 'function loadRatingSummary(') +
    '({firestorePage,readFirestorePages,expenseQuery,ratingSummary,ratingAggregate})',
    {db, GreazEnvironment:{local:true}, AbortSignal,
      firebase:{app:() => ({options:{projectId:'demo-greaz'}})},
      fetch:(url,options) => { aggregates.push(url); return fetch(url.replace(':8080',':18080'),options); }}
  );
  const history = db.collection('service_history').where('client_uid','==',uid).orderBy('date','desc');
  const first = await context.firestorePage(history);
  const second = await context.firestorePage(history,first.next);
  assert.equal(first.docs.length,20);
  assert.equal(new Set([...first.docs,...second.docs].map(doc => doc.id)).size,40);
  const all = await context.readFirestorePages(history,() => true);
  assert.equal(all.length,240);
  assert.equal(all.reduce((sum,row) => sum+row.saved,0),720);

  const state = {year:'2026',month:'7',vehicleId:'a',category:'carburant'};
  const query = context.expenseQuery(uid,state,true);
  const expenses = await context.firestorePage(query);
  assert.equal(expenses.docs.length,20);
  assert.ok(expenses.docs.every(doc => doc.data().vehicle_id === 'a' && doc.data().category === 'carburant'));
  const category = await context.readFirestorePages(query,() => true);
  const fullPeriod = await context.readFirestorePages(context.expenseQuery(uid,state,false),() => true);
  assert.equal(category.length,40);
  assert.equal(fullPeriod.length,60);
  assert.equal(fullPeriod.reduce((sum,row) => sum+row.total,0),600);
  assert.ok(fullPeriod.every(row => row.date.startsWith('2026-08')));

  const summaries = await Promise.all([context.ratingSummary(uid), context.ratingSummary(uid)]);
  assert.deepEqual(summaries.map(({count,avg}) => [count,avg]),[[60,3],[60,3]]);
  assert.equal(aggregates.length,1);
  assert.equal((await context.ratingAggregate(uid,5)).count,12);
  t.diagnostic('History 240 → 20 displayed (21 fetched); expenses 180 → 20 of 40 matches (21 fetched); 60 reviews → one aggregate reused.');
});

test('GZ-24 request cursors stay scoped to their owner across ties and deleted records', async t => {
  assert.equal(process.env.GCLOUD_PROJECT,'demo-greaz');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:18080');
  const store = createLocalStore();
  localStore = store;
  const uid = randomUUID();
  const other = randomUUID();
  const batch = store.db.batch();
  const outside = randomUUID();
  const recordFor = (request_id, client_uid) => createRecord(submission,{
    request_id, client_uid, public_reference:'GZ-'+request_id.replaceAll('-','').slice(0,16).toUpperCase(),
    now:'2020-12-02T00:00:00.000Z',eligibility:{decision:'unverified',basis:'unknown',policy_version:'fixture'}
  });
  for(let i=0;i<58;i++){
    const request_id = randomUUID();
    batch.set(store.db.collection('requests_v1').doc(request_id),{
      ...recordFor(request_id,uid),
      appointment:{state:i%2 ? 'none' : 'confirmed'},
      ...(i%5 ? {} : {deleted_at:'2020-12-02T01:00:00.000Z'})
    });
  }
  batch.set(store.db.collection('requests_v1').doc(outside),recordFor(outside,other));
  await batch.commit();
  const api = createLocalRequestApi({store:{...store,verifyToken:async token => token === 'fixture' ? {uid} : null},
    secret:'pagination-fixture-secret-32-characters'});
  const server = createServer({requestApi:api});
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const get = params => fetch('http://127.0.0.1:'+server.address().port+'/__test/requests/mine'+params,
    { headers:{Authorization:'Bearer fixture'} });
  const records = [];
  let cursor;
  let rounds = 0;
  do {
    const response = await get(cursor ? '?after='+cursor : '');
    assert.equal(response.status,200);
    const page = await response.json();
    assert.ok(page.requests.length <= 20);
    records.push(...page.requests.map(row => row.request_id));
    cursor = page.next;
    assert.ok(++rounds <= 3);
  } while(cursor);
  assert.equal(rounds,3);
  assert.equal(records.length,46);
  assert.equal(new Set(records).size,46);
  assert.equal((await get('?after='+outside)).status,400);
  const smaller = await (await get('?size=8')).json();
  assert.ok(smaller.requests.length <= 8 && smaller.next);
  const following = await (await get('?size=8&after='+smaller.next)).json();
  const joined = [...smaller.requests,...following.requests].map(row => row.request_id);
  assert.equal(new Set(joined).size,joined.length);
  assert.equal((await get('?size=21')).status,400);
  const appointments = await (await get('?kind=appointments')).json();
  assert.ok(appointments.requests.every(row => row.appointment_state === 'confirmed'));
  assert.ok(appointments.next);
  t.diagnostic('Requests: 58 raw documents, 46 visible records in three bounded pages, no duplicates.');
});
