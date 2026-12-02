const assert = require('node:assert/strict');
const { test } = require('node:test');
const { newAttempt, createLead } = require('../../greaz-drafts.js');
const { createLocalStore } = require('../../server/local-store.cjs');

test('GZ-17: a lost receipt and concurrent retries create only one document and preserve staff updates', async t => {
  assert.equal(process.env.GCLOUD_PROJECT, 'demo-greaz');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
  const { db } = createLocalStore();
  t.after(() => db.terminate());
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
