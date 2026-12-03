const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { seed, firestore, firestoreOrigin, authOrigin, PASSWORD } = require('../../scripts/seed-local.cjs');
const { createTracker } = require('../../greaz-metrics.js');
const { createLocalStore } = require('../../server/local-store.cjs');

test('local accounts, saved requests, denied writes and retries against emulators', async t => {
  assert.equal(process.env.GCLOUD_PROJECT, 'demo-greaz');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:19099');
  const { db } = createLocalStore();
  t.after(() => db.terminate());
  await seed(db);
  const response = await fetch(`${authOrigin}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'client@example.test', password: PASSWORD, returnSecureToken: true })
  });
  assert.equal(response.status, 200);
  const auth = await response.json();
  const client = await fetch(`${firestore}/clients/${auth.localId}`, { headers: { Authorization: `Bearer ${auth.idToken}` } });
  assert.equal(client.status, 200);
  assert.equal((await client.json()).fields.membre.booleanValue, false);

  const html = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
  const start = html.indexOf('async function ccSubmit(){');
  const end = html.indexOf('function ccShowSuccess(', start);
  for (const scenario of [{ member: false, count: 0 }, { member: true, count: 2 }, { member: false, count: 1 }]) {
    const metrics = createTracker({ enabled: true });
    let denied = true, counter = scenario.count;
    const success = [], toast = [], saved = [];
    const elements = Object.fromEntries(Object.entries({
      'cc-vehicle': 'Toyota', 'cc-year': '2020', 'cc-km': '65000', 'cc-name': 'Camille', 'cc-surname': 'Test',
      'cc-phone': '5145551234', 'cc-email': 'client@example.test', 'cc-address': '123 rue Exemple', 'cc-desc': 'Freins'
    }).map(([id, value]) => [id, { value }]));
    elements['cc-cta'] = { disabled: false, innerHTML: 'Envoyer' };
    elements['cc-form'] = { innerHTML: 'form', scrollIntoView() {} };
    const ctx = vm.createContext({
      document: { getElementById: id => elements[id] }, console: { error() {} },
      GreazContact: require('../../greaz-contact.js'), GreazRequests: require('../../greaz-requests.js'),
      GreazVehicles: require('../../greaz-vehicles.js'), selectedProfileVehicle: () => null,
      localStorage: { getItem: () => String(counter), setItem: (key, value) => { counter = Number(value); } },
      _ccProblem: 'Freins', clientUser: null, clientData: null,
      refreshMemberStatus: async () => {}, isMember: () => scenario.member,
      getReferralCode: () => '', GREAZ_PRICE: '14,99 $',
      firebase: { firestore: { FieldValue: { serverTimestamp: () => new Date().toISOString() } } },
      ccShowSuccess: (...args) => success.push(args), ccToast: text => toast.push(text),
      clearLegacyRequestDraft() {},
      captureClientSession: () => ({ user: null }),
      isClientSession: () => true,
      greazMeasure: (entry, event, contact, group, status) => metrics.record(entry, event, {
        contact: contact || 'unknown', group: group || 'unknown', status: status || 'unknown'
      }),
      notifyAdminsPush() {}, notifierNouvelleDemandeClient() {},
      db: { collection: collection => ({ add: async data => {
        assert.equal(collection, 'leads');
        const fields = Object.fromEntries(Object.entries(data).map(([key, value]) => [key,
          typeof value === 'boolean' ? { booleanValue: value } : { stringValue: String(value) }
        ]));
        if (denied) fields.test_deny = { booleanValue: true };
        const result = await fetch(`${firestore}/leads`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields })
        });
        if (!result.ok) { assert.equal(result.status, 403); throw new Error('permission-denied'); }
        const stored = await result.json(); saved.push(stored);
        const readback = await fetch(`${firestoreOrigin}/v1/${stored.name}`);
        assert.equal(readback.status, 403);
        const savedLead = await db.doc('leads/' + stored.name.split('/').at(-1)).get();
        assert.equal(savedLead.data().booking_code, data.booking_code);
      } }) }
    });
    ctx.window = ctx;
    const sectorHelper = html.match(/^function legacyValuationSectorOnly\(\).*$/m)[0];
    vm.runInContext(sectorHelper + '\n' + html.slice(start, end), ctx);
    await ctx.ccSubmit();
    assert.equal(saved.length, 0);
    assert.equal(metrics.snapshot().events.filter(row => row.event === 'record_saved').length, 0);
    assert.equal(success.length, 0);
    assert.equal(counter, scenario.count);
    assert.equal(elements['cc-form'].innerHTML, 'form');
    assert.equal(elements['cc-cta'].disabled, false);
    assert.equal(toast.length, 1);
    denied = false;
    await ctx.ccSubmit();
    assert.equal(saved.length, 1);
    assert.equal(metrics.snapshot().events.filter(row => row.event === 'record_saved').length, 1);
    assert.doesNotMatch(JSON.stringify(metrics.snapshot()), /client@example|Camille|123 rue|514555/);
    assert.equal(counter, scenario.count + 1);
    assert.equal(saved[0].fields.status.stringValue, !scenario.member && scenario.count ? 'attente_abonnement' : 'nouveau');
    if (!scenario.member && scenario.count) assert.match(elements['cc-form'].innerHTML, /en attente d’abonnement/);
    else assert.equal(success.length, 1);
  }
});
