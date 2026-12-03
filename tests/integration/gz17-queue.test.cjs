const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const { randomUUID } = require('node:crypto');
const { newAttempt, createLead, sendQueuedSubmission } = require('../../greaz-requests.js');
const { createLocalStore } = require('../../server/local-store.cjs');
const { createServer } = require('../../scripts/dev-server.cjs');
let localStore;
after(() => localStore?.close());

test('GZ-17: a lost receipt and concurrent retries create only one document and preserve staff updates', async () => {
  assert.equal(process.env.GCLOUD_PROJECT, 'demo-greaz');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
  localStore = createLocalStore();
  const { db } = localStore;
  const attempt = newAttempt({ source: 'simulateur', status: 'nouveau', client_email: 'gz17@example.test' });
  const request = (url, options) => fetch(url.replace('127.0.0.1:8080', process.env.FIRESTORE_EMULATOR_HOST), options);
  const lead = db.doc('leads/' + attempt.id);
  const lost = async (url, options) => {
    const response = await request(url, options);
    assert.equal(response.status, 200);
    throw new Error('Test interruption after Firestore confirmation');
  };
  assert.equal(await createLead({ local: true, attempt, fetcher: lost }), 'pending');
  await lead.update({ status: 'en_traitement' });
  const retries = await Promise.all(Array.from({ length: 3 }, () => createLead({ local: true, attempt, fetcher: request })));
  assert.deepEqual(retries, ['saved', 'saved', 'saved']);
  const matches = await db.collection('leads').where('client_email', '==', 'gz17@example.test').get();
  assert.deepEqual(matches.docs.map(doc => doc.id), [attempt.id]);
  assert.equal(matches.docs[0].data().status, 'en_traitement');
});

test('GZ-21: the calculator retries the same structured request after a lost receipt', async t => {
  assert.equal(process.env.GCLOUD_PROJECT, 'demo-greaz');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
  localStore = createLocalStore();
  const { db } = localStore;
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const id = randomUUID();
  const attempt = { id, createdAt:new Date().toISOString(), submission:{
    schema_version:1, submission_id:id, kind:'maintenance_support', entry:{ point:'maintenance_simulator' },
    customer:{ first_name:'Camille', contact:{ channel:'email', value:'gz21@example.test' } },
    need:{ description:'Suivi du plan d’entretien' }, location:{ sector:{ kind:'city', value:'Laval' } },
    vehicle:{ make:'Toyota', model:'Corolla', year:2020, odometer_km:65000 }
  } };
  let cookie = '', sessions = 0, loseReceipt = true, savedAttempt;
  const fetcher = async (path, options) => {
    const response = await fetch(origin + path, {
      ...options, headers:{ ...options.headers, Origin:origin, ...(cookie ? { Cookie:cookie } : {}) }
    });
    if (path.endsWith('request-session')) {
      sessions++;
      cookie = response.headers.get('set-cookie').split(';')[0];
    } else if (loseReceipt) {
      assert.equal(response.status, 201);
      await response.arrayBuffer();
      loseReceipt = false;
      throw new Error('Lost receipt');
    }
    return response;
  };
  const first = await sendQueuedSubmission(attempt, { fetcher, onStart:() => { savedAttempt = JSON.stringify(attempt); } });
  assert.equal(first.state, 'pending');
  assert.equal(first.reference, undefined);
  const retry = await sendQueuedSubmission(JSON.parse(savedAttempt), { fetcher });
  assert.equal(retry.state, 'saved');
  assert.match(retry.reference, /^GZ-/);
  assert.equal(sessions, 1);
  const records = await db.collection('requests_v1').where('submission_id','==',id).get();
  assert.equal(records.size, 1);
  assert.equal(records.docs[0].data().vehicle.odometer_km, 65000);
  assert.equal(records.docs[0].data().entry.point, 'maintenance_simulator');
});
