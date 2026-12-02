const PROJECT = 'demo-greaz';
const PASSWORD = 'Local-Test-123!';
function emulatorHost(value, defaultPort) {
  const host = value || `127.0.0.1:${defaultPort}`;
  if (!/^127\.0\.0\.1:\d{1,5}$/.test(host) || Number(host.split(':')[1]) < 1 || Number(host.split(':')[1]) > 65535) {
    throw new Error('Only loopback emulator destinations are allowed');
  }
  return host;
}
if (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== PROJECT) throw new Error('Only demo-greaz is allowed');
const firestoreOrigin = `http://${emulatorHost(process.env.FIRESTORE_EMULATOR_HOST, 8080)}`;
const authOrigin = `http://${emulatorHost(process.env.FIREBASE_AUTH_EMULATOR_HOST, 9099)}`;
const firestore = `${firestoreOrigin}/v1/projects/${PROJECT}/databases/(default)/documents`;
async function json(url, options) {
  const response = await fetch(url, options);
  const body = await response.json();
  if (!response.ok) throw new Error(JSON.stringify(body));
  return body;
}
async function seed(db) {
  for (const member of [false, true]) {
    const email = member ? 'membre@example.test' : 'client@example.test';
    let auth;
    const credentials = JSON.stringify({ email, password: PASSWORD, returnSecureToken: true });
    try {
      auth = await json(`${authOrigin}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: credentials
      });
    } catch (error) {
      if (!error.message.includes('EMAIL_EXISTS')) throw error;
      auth = await json(`${authOrigin}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: credentials
      });
    }
    await db.doc('clients/' + auth.localId).set({
      prenom: 'Camille', nom: 'Test', email, phone: '5145551234', address: '123 rue Exemple, Montréal',
      membre: member, vehicles: []
    }, { merge: true });
    console.log(`Compte local prêt : ${email}`);
  }
}
module.exports = { seed, firestore, firestoreOrigin, authOrigin, PASSWORD, emulatorHost };
if (require.main === module) {
  const { db } = require('../server/local-store.cjs').createLocalStore();
  seed(db).finally(() => db.terminate()).catch(error => { console.error(error.message); process.exitCode = 1; });
}
