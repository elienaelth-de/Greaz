const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createLocalStore } = require('../../server/local-store.cjs');

test('service contact changes independently and Firebase changes login only after verification', async t => {
  assert.equal(process.env.GCLOUD_PROJECT, 'demo-greaz');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:19099');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
  const store = createLocalStore();
  t.after(() => store.close());
  const auth = 'http://127.0.0.1:19099';
  const originalEmail = 'gz34-' + randomUUID() + '@example.test';
  const verifiedEmail = 'new-' + originalEmail;
  const contactEmail = 'service-' + originalEmail;
  const password = 'Greaz-Local-Test123!';
  async function action(name, data, expected = 200) {
    const response = await fetch(auth + '/identitytoolkit.googleapis.com/v1/accounts:' + name + '?key=demo-api-key', {
      method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(data)
    });
    const body = await response.json();
    assert.equal(response.status, expected, body.error?.message);
    return body;
  }
  const account = await action('signUp', { email:originalEmail, password, returnSecureToken:true });
  const profile = store.db.doc('clients/' + account.localId);
  await profile.set({ prenom:'Camille', email:originalEmail, points:0 });
  const endpoint = 'http://127.0.0.1:18080/v1/projects/demo-greaz/databases/(default)/documents/clients/' + account.localId;
  async function saveContact(email, preference) {
    return fetch(endpoint + '?updateMask.fieldPaths=contact_email&updateMask.fieldPaths=contact_preference', {
      method:'PATCH', headers:{ Authorization:'Bearer ' + account.idToken, 'Content-Type':'application/json' },
      body:JSON.stringify({ fields:{ contact_email:{ stringValue:email }, contact_preference:{ stringValue:preference } } })
    });
  }
  assert.equal((await saveContact('invalide','email')).status, 403);
  assert.equal((await saveContact(contactEmail,'email')).status, 200);
  assert.equal((await profile.get()).get('contact_email'), contactEmail);
  assert.equal((await store.auth.getUser(account.localId)).email, originalEmail);
  await action('sendOobCode', { requestType:'VERIFY_AND_CHANGE_EMAIL', idToken:account.idToken, newEmail:verifiedEmail });
  assert.equal((await store.auth.getUser(account.localId)).email, originalEmail);
  await action('signInWithPassword', { email:verifiedEmail, password, returnSecureToken:true }, 400);
  const issued = await fetch(auth + '/emulator/v1/projects/demo-greaz/oobCodes');
  assert.equal(issued.status, 200);
  const { oobCodes } = await issued.json();
  const verification = oobCodes.find(code => code.email === verifiedEmail || code.newEmail === verifiedEmail);
  assert.ok(verification);
  await action('update', { oobCode:verification.oobCode });
  const after = await action('signInWithPassword', { email:verifiedEmail, password, returnSecureToken:true });
  assert.equal(after.localId, account.localId);
  assert.equal((await store.auth.getUser(account.localId)).emailVerified, true);
  assert.equal((await profile.get()).get('email'), originalEmail);
  assert.equal((await profile.get()).get('contact_email'), contactEmail);
});
