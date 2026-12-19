const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createServer } = require('../scripts/dev-server.cjs');
const { simulatedJsonLimit, uploadEnvelopeLimit } = require('../scripts/local-security.cjs');
const { request } = require('node:http');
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
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(page.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.doesNotMatch(csp.split('connect-src ')[1].split(';')[0], /googleapis|supabase|emailjs/);
  const homepage = await page.text();
  const simulator = await (await fetch(origin + '/greaz-entretien.html')).text();
  for (const asset of ['greaz-contact.js?v=3', 'greaz-requests.js?v=3', 'greaz-session.js', 'greaz-vehicles.js?v=6', 'greaz-space.js?v=9', 'greaz-dashboard.js?v=21']) {
    assert.ok(homepage.includes('src="' + asset + '"'));
    const response = await fetch(origin + '/' + asset);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /javascript/);
  }
  for (const asset of ['greaz-contact.js?v=3', 'greaz-requests.js?v=3']) {
    assert.ok(simulator.includes('src="' + asset + '"'));
  }
  assert.equal((await fetch(`${origin}/docs/GREAZ-SUIVI-CONSOLIDE-FR.md`)).status, 404);
  assert.equal((await fetch(`${origin}/sw.js`)).status, 404);
  const missing = await fetch(`${origin}/.git/config`);
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('content-security-policy'), csp);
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

test('local proxy quotas reset and report aggregate rejection counts only', async t => {
  let now = 15_000;
  let upstreamCalls = 0;
  const alerts = [];
  const server = createServer({
    securityClock: () => now,
    reportSecurityAlert: alert => alerts.push(alert),
    fetchNearby: async () => {
      upstreamCalls++;
      return Response.json({ ok:true, stations:[] });
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port + '/__test/services/';
  const query = '?lat=46.814&lng=-71.208';
  for (let index = 0; index < 30; index++) {
    assert.equal((await fetch(origin + 'nearby-gas-prices' + query)).status, 200);
  }
  for (let index = 0; index < 6; index++) {
    const response = await fetch(origin + 'nearby-gas-prices' + query);
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('retry-after'), '45');
    assert.deepEqual(await response.json(), { error:'RATE_LIMITED' });
  }
  assert.equal(upstreamCalls, 30);
  assert.deepEqual(alerts, [{ surface:'services', status:429, count:5, windowSeconds:60 }]);
  assert.equal((await fetch(origin + 'nearby-ev-charging' + query)).status, 200);
  now = 60_000;
  assert.equal((await fetch(origin + 'nearby-gas-prices' + query)).status, 200);
  assert.equal(upstreamCalls, 32);
});

test('local service simulations reject oversized declared and streamed bodies', async t => {
  const server = createServer({ pwa:true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const page = await fetch(origin);
  assert.match(page.headers.get('content-security-policy'), /worker-src 'self'/);
  const services = origin + '/__test/services/';
  const upload = await new Promise((resolve, reject) => {
    const req = request(services + 'upload-file', {
      method:'POST', headers:{ 'Content-Length': uploadEnvelopeLimit + 1 }
    }, response => {
      response.resume();
      response.on('end', () => resolve(response));
      response.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
  assert.equal(upload.statusCode, 413);
  assert.equal(upload.headers.connection, 'close');
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(simulatedJsonLimit));
      controller.enqueue(new Uint8Array(1));
      controller.close();
    }
  });
  const rejected = await fetch(services + 'email', { method:'POST', body:stream, duplex:'half' });
  assert.equal(rejected.status, 413);
  assert.deepEqual(await rejected.json(), { error:'PAYLOAD_TOO_LARGE' });
  assert.equal((await fetch(services + 'email')).status, 405);
  assert.deepEqual(await (await fetch(services + 'email', { method:'POST', body:'{}' })).json(),
    { simulated:true, service:'email' });
});

test('local station searches only forward rounded coordinates to the two read-only services', async t => {
  const requests = [];
  const server = createServer({ fetchNearby: async (url, options) => {
    requests.push({ url, options });
    if (url.pathname.endsWith('/nearby-ev-charging')) return new Response('', { status: 503 });
    return Response.json({ ok: true, stations: [{ brand: 'Station fictive' }] });
  } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port + '/__test/services/';
  const query = '?lat=46.813912&lng=-71.208015&max_km=500&extra=ignored';
  assert.equal((await fetch(origin + 'nearby-gas-prices' + query, { method: 'POST' })).status, 405);
  assert.equal((await fetch(origin + 'nearby-gas-prices?lat=NaN&lng=-71')).status, 400);
  assert.equal((await fetch(origin + 'nearby-ev-charging?lng=-71')).status, 400);
  const gas = await fetch(origin + 'nearby-gas-prices' + query, {
    headers: { Authorization: 'Bearer ignored', 'X-Firebase-Token': 'ignored' }
  });
  assert.deepEqual(await gas.json(), { ok: true, stations: [{ brand: 'Station fictive' }] });
  assert.equal((await fetch(origin + 'nearby-ev-charging' + query)).status, 502);
  assert.deepEqual(requests.map(({ url }) => [url.pathname, Object.fromEntries(url.searchParams)]), [
    ['/functions/v1/nearby-gas-prices', { lat: '46.814', lng: '-71.208', limit: '8', max_km: '3' }],
    ['/functions/v1/nearby-ev-charging', { lat: '46.814', lng: '-71.208', limit: '8', max_km: '5' }]
  ]);
  for (const { options } of requests) {
    assert.deepEqual(Object.keys(options.headers), ['Authorization']);
    assert.notEqual(options.headers.Authorization, 'Bearer ignored');
    assert.equal(options.redirect, 'error');
  }
});
