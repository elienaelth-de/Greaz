const PROJECT = 'demo-greaz';
const PASSWORD = 'Local-Test-123!';
const firestore = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
async function json(url, options) {
  const response = await fetch(url, options);
  const body = await response.json();
  if (!response.ok) throw new Error(JSON.stringify(body));
  return body;
}
async function seed() {
  for (const member of [false, true]) {
    const email = member ? 'membre@example.test' : 'client@example.test';
    let auth;
    const credentials = JSON.stringify({ email, password: PASSWORD, returnSecureToken: true });
    try {
      auth = await json('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: credentials
      });
    } catch (error) {
      if (!error.message.includes('EMAIL_EXISTS')) throw error;
      auth = await json('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: credentials
      });
    }
    await json(`${firestore}/clients/${auth.localId}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: {
        prenom: { stringValue: 'Camille' }, nom: { stringValue: 'Test' }, email: { stringValue: email },
        phone: { stringValue: '5145551234' }, address: { stringValue: '123 rue Exemple, Montréal' },
        membre: { booleanValue: member }, points: { integerValue: '0' },
        vehicles: { arrayValue: { values: [] } }
      } })
    });
    console.log(`Compte local prêt : ${email}`);
  }
}
if (require.main === module) seed().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { seed, firestore, PASSWORD };
