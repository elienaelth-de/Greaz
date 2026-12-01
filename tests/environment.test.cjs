const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createServer } = require('../scripts/dev-server.cjs');
const { emulatorHost } = require('../scripts/seed-local.cjs');
const source = fs.readFileSync(require('node:path').join(__dirname, '../greaz-environment.js'), 'utf8');

test('test fixture destinations accept only literal loopback emulator hosts', () => {
  assert.equal(emulatorHost(undefined, 9099), '127.0.0.1:9099');
  assert.equal(emulatorHost('127.0.0.1:19099', 9099), '127.0.0.1:19099');
  for (const host of ['production.example:443', '127.0.0.1.evil.test:8080', '127.0.0.1:0', '127.0.0.1:65536', 'https://127.0.0.1:8080']) {
    assert.throws(() => emulatorHost(host, 8080), /Only loopback/);
  }
});

function environment(hostname) {
  const calls = [];
  class Storage {
    constructor() { this.data = new Map(); }
    getItem(key) { return this.data.get(key) ?? null; }
    setItem(key, value) { this.data.set(key, value); }
    removeItem(key) { this.data.delete(key); }
  }
  const database = { useEmulator: (...args) => calls.push(['firestore', ...args]) };
  const ctx = vm.createContext({
    location: { hostname }, Storage,
    document: { addEventListener() {} },
    firebase: {
      initializeApp: config => calls.push(['init', config]),
      firestore: () => database,
      auth: () => ({ useEmulator: url => calls.push(['auth', url]) }),
    },
    emailjs: { send: () => { throw new Error('Production email called'); } },
    fetch: (url, options) => { calls.push(['fetch', url, options]); return Promise.resolve(); }
  });
  ctx.window = ctx;
  vm.runInContext(source, ctx);
  return { ctx, calls, database, Storage };
}
for (const host of ['localhost', '127.0.0.1', '[::1]']) {
  test(`${host} always uses demo emulators and simulated services`, async () => {
    const { ctx, calls, database, Storage } = environment(host);
    const env = ctx.GreazEnvironment;
    assert.equal(env.initializeFirebase({ projectId: 'production' }), database);
    assert.equal(calls[0][1].projectId, 'demo-greaz');
    assert.deepEqual(calls[1], ['firestore', '127.0.0.1', 8080]);
    assert.deepEqual(calls[2], ['auth', 'http://127.0.0.1:9099']);
    assert.equal(env.serviceUrl('upload-file', 'https://production'), '/__test/services/upload-file');
    assert.equal(env.paymentUrl('https://production'), '/__test/payment');
    env.configureEmail();
    await ctx.emailjs.send('service', 'template', {});
    assert.equal(calls[3][1], '/__test/services/email');
    const storage = new Storage();
    storage.data.set('greaz_lead_queue_v1', 'production queue');
    assert.equal(storage.getItem('greaz_lead_queue_v1'), null);
    storage.setItem('greaz_lead_queue_v1', 'test queue');
    assert.equal(storage.data.get('demo-greaz:greaz_lead_queue_v1'), 'test queue');
    storage.removeItem('greaz_lead_queue_v1');
    assert.equal(storage.data.get('greaz_lead_queue_v1'), 'production queue');
  });
}
test('production configuration and destinations are preserved', () => {
  const { ctx, calls } = environment('greaz.ca');
  const config = { projectId: 'production' };
  ctx.GreazEnvironment.initializeFirebase(config);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], config);
  assert.equal(ctx.GreazEnvironment.serviceUrl('upload-file', 'https://production'), 'https://production');
  assert.equal(ctx.GreazEnvironment.paymentUrl('https://checkout'), 'https://checkout');
});
test('emulator connection failures never fall back to production', () => {
  const { ctx, calls, database } = environment('localhost');
  database.useEmulator = () => { throw new Error('emulator unavailable'); };
  assert.throws(() => ctx.GreazEnvironment.initializeFirebase({ projectId: 'production' }));
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].projectId, 'demo-greaz');
});
test('local server restricts connections, file access and service destinations', async t => {
  const reads = [];
  const server = createServer({ readDirectory: async collection => {
    reads.push(collection);
    return [{ id: 'test-directory' }];
  } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const page = await fetch(origin);
  const csp = page.headers.get('content-security-policy');
  assert.match(csp, /connect-src 'self' http:\/\/127\.0\.0\.1:8080 http:\/\/127\.0\.0\.1:9099 ws:\/\/127\.0\.0\.1:8080;/);
  assert.match(csp, /worker-src 'none'/);
  assert.doesNotMatch(csp.split('connect-src ')[1].split(';')[0], /googleapis|supabase|emailjs/);
  assert.equal((await fetch(`${origin}/docs/GREAZ-SUIVI-CONSOLIDE-FR.md`)).status, 404);
  assert.equal((await fetch(`${origin}/sw.js`)).status, 404);
  assert.equal((await fetch(`${origin}/.git/config`)).status, 404);
  assert.equal((await fetch(`${origin}/__live/garages`, { method: 'POST' })).status, 405);
  assert.equal((await fetch(`${origin}/__live/clients`)).status, 404);
  for (const path of ['garages', 'garages', 'partners']) {
    assert.deepEqual(await (await fetch(`${origin}/__live/${path}`)).json(), [{ id: 'test-directory' }]);
  }
  assert.deepEqual(reads, ['mechanics_public', 'partners']);
  assert.equal((await fetch(`${origin}/__test/services/email`, { method: 'POST', body: '{}' })).status, 200);
  assert.equal((await fetch(`${origin}/__test/services/upload-file`, { method: 'POST' })).status, 501);
  assert.match(await (await fetch(`${origin}/__test/payment`)).text(), /Aucun paiement/);
});
