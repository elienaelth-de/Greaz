const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { anonKey, functionsUrl } = require('../greaz-supabase-config.js');
const { listLiveDirectory, readLiveProfessional } = require('../server/live-directory.cjs');
const { createLocalSecurity, drainSimulation, uploadEnvelopeLimit, simulatedJsonLimit } = require('./local-security.cjs');
const { localQuotes, renderLocalAdmin } = require('../server/local-admin.cjs');
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = new Set([
  'greaz-public.js','greaz-public.css','greaz-energy.js','greaz-quebec.webp','greaz-quebec-mobile.webp',
  'greaz-preview.webp','greaz-preview-mobile.webp','greaz-share.jpg','sitemap.xml','robots.txt',
  'index.html', 'greaz-install.js', 'greaz-entretien.html', 'greaz-environment.js', 'greaz-supabase-config.js', 'greaz-metrics.js', 'greaz-short-request.js', 'greaz-local-signup.js', 'greaz-local-vehicle.js', 'greaz-local-transfer.js', 'greaz-claim.js', 'greaz-request-progress.js', 'greaz-civil-date.js', 'greaz-drafts.js', 'greaz-delivery-ui.js', 'greaz-contact.js', 'greaz-requests.js', 'greaz-session.js', 'greaz-vehicles.js', 'greaz-dashboard.js', 'greaz-space.js', 'greaz-space.css', 'greaz-motors.jpg', 'greaz-app-update.js', 'greaz-notification-links.js', 'greaz-accessibility.js', 'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-512-maskable.png']);
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.gstatic.com https://cdn.jsdelivr.net https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self' http://127.0.0.1:8080 http://127.0.0.1:9099 ws://127.0.0.1:8080; frame-src 'none'; frame-ancestors 'none'; form-action 'self'; worker-src 'none'; object-src 'none'; base-uri 'self'";
const NEARBY_SERVICES = new Map([
  ['nearby-gas-prices', 3],
  ['nearby-ev-charging', 5]
]);

async function serveNearbyStations(req, res, service, params, fetchNearby, allowUpstream) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.writeHead(405).end();
  }
  const lat = Number(params.get('lat'));
  const lng = Number(params.get('lng'));
  if (!params.get('lat')?.trim() || !params.get('lng')?.trim() ||
      !Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180) {
    return res.writeHead(400).end(JSON.stringify({ ok: false, error: 'INVALID_COORDINATES' }));
  }
  if (!allowUpstream(res,service,30)) return;
  const upstream = new URL(service, functionsUrl);
  upstream.search = new URLSearchParams({
    lat: lat.toFixed(3), lng: lng.toFixed(3), limit: '8', max_km: String(NEARBY_SERVICES.get(service))
  });
  try {
    const response = await fetchNearby(upstream, {
      headers: { Authorization: 'Bearer ' + anonKey }, redirect: 'error', signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error('Nearby service returned HTTP ' + response.status);
    const data = await response.json();
    if (!data.ok || !Array.isArray(data.stations)) throw new Error('Invalid nearby response');
    res.end(JSON.stringify({ ok: true, stations: data.stations }));
  } catch {
    res.writeHead(502).end(JSON.stringify({ ok: false, error: 'NEARBY_UNAVAILABLE' }));
  }
}

function createServer({ requestApi: suppliedApi, readDirectory = listLiveDirectory, fetchNearby = fetch,
  pwa = process.env.GREAZ_TEST_PWA === '1', securityClock, reportSecurityAlert } = {}) {
  const security = createLocalSecurity({ now:securityClock, report:reportSecurityAlert });
  function allowUpstream(res, service, limit) {
    const seconds = security.retryAfter(service,limit);
    if (!seconds) return true;
    res.setHeader('Retry-After', String(seconds));
    res.writeHead(429).end(JSON.stringify({ error:'RATE_LIMITED' }));
    return false;
  }
  let requestApi = suppliedApi;
  let vehicleTransferApi;
  let membershipApi;
  let communicationsApi;
  let operationsApi;
  const communications = new Map([
    ['/__test/requests/chat','client-chat'],
    ['/__test/admin/chat','admin-chat'],
    ['/__test/admin/deliveries','deliveries']
  ]);
  const readProfessional = readDirectory === listLiveDirectory ? readLiveProfessional
    : async id => (await readDirectory('mechanics_public')).find(record => record.id === id);
  const directories = new Map();
  function publicDirectory(collection) {
    let cached = directories.get(collection);
    if (!cached || cached.expires <= Date.now()) {
      cached = { records: Promise.resolve().then(() => readDirectory(collection)), expires: Date.now() + 60000 };
      directories.set(collection, cached);
      cached.records.catch(() => { if (directories.get(collection) === cached) directories.delete(collection); });
    }
    return cached.records;
  }
  const timeouts = { headersTimeout:12_000, requestTimeout:30_000 };
  return http.createServer(timeouts, async (req, res) => {
    res.setHeader('Content-Security-Policy', pwa ? CSP.replace("worker-src 'none'","worker-src 'self'") : CSP);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    let surface = 'web';
    res.once('finish', () => security.observe(surface,res.statusCode));
    // Refuse forwarded/non-loopback Host values (including DNS rebinding).
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) {
      res.writeHead(403).end('Loopback only'); return;
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/__test/admin/')) surface = 'admin';
    else if (url.pathname.startsWith('/__test/services/')) surface = 'services';
    else if (url.pathname.startsWith('/__test/')) surface = 'requests';
    else if (url.pathname.startsWith('/__live/')) surface = 'directory';
    if (['/__test/requests/membership', '/__test/admin/membership'].includes(url.pathname)) {
      try {
        membershipApi ||= require('../server/local-membership.cjs')
          .createLocalMembershipApi(require('../server/local-store.cjs').createLocalStore());
        await membershipApi(req, res, url.pathname === '/__test/admin/membership');
      } catch {
        res.writeHead(503, { 'Content-Type':'application/json' }).end(JSON.stringify({ error:'MEMBERSHIP_UNAVAILABLE' }));
      }
      return;
    }
    if (url.pathname === '/__test/requests/vehicle-transfers') {
      try {
        vehicleTransferApi ||= require('../server/vehicle-transfer.cjs')
          .createVehicleTransferApi(require('../server/local-store.cjs').createLocalStore());
        await vehicleTransferApi(req, res);
      } catch {
        res.writeHead(503, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'TRANSFER_TEMPORARY_FAILURE' }));
      }
      return;
    }
    if (communications.has(url.pathname)) {
      try {
        communicationsApi ||= require('../server/local-communications.cjs')
          .createLocalCommunicationsApi(require('../server/local-store.cjs').createLocalStore());
        await communicationsApi(req,res,communications.get(url.pathname));
      } catch {
        if (!res.headersSent) res.writeHead(503, { 'Content-Type':'application/json' });
        if (!res.writableEnded) res.end(JSON.stringify({ error:'COMMUNICATION_UNAVAILABLE' }));
      }
      return;
    }
    if (url.pathname === '/__test/admin/operations') {
      try {
        operationsApi ||= require('../server/local-operations-api.cjs')
          .createOperationsApi(require('../server/local-store.cjs').createLocalStore());
        await operationsApi(req,res);
      } catch {
        if (!res.headersSent) res.writeHead(503,{ 'Content-Type':'application/json' });
        if (!res.writableEnded) res.end(JSON.stringify({ error:'OPERATION_UNAVAILABLE' }));
      }
      return;
    }
    if (url.pathname === '/__test/public-energy' && req.method === 'GET') {
      const { fixture } = require('./seed-dashboard.cjs');
      const stations = [false,true].flatMap(electric => fixture(electric).profile.demo_energy.stations);
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({stations}));
      return;
    }
    if (url.pathname === '/__test/price-samples') {
      const repair = url.searchParams.get('repair') || '';
      res.setHeader('Content-Type','application/json');
      if (req.method !== 'GET') return res.writeHead(405).end(JSON.stringify({ error:'METHOD_NOT_ALLOWED' }));
      if (!/^[a-z_]{1,40}$/.test(repair)) return res.writeHead(400).end(JSON.stringify({ error:'INVALID_REPAIR' }));
      try {
        const { db } = require('../server/local-store.cjs').createLocalStore();
        const samples = await db.collection('price_checks').where('repair','==',repair).limit(600).select('price','created_at').get();
        return res.end(JSON.stringify({ samples:samples.docs.flatMap(row => {
          const price = row.get('price');
          return Number.isFinite(price) && price > 0 && price < 100000
            ? [{ price,submitted_at:row.get('created_at')?.toMillis?.() ?? null }] : [];
        }) }));
      } catch {
        return res.writeHead(503).end(JSON.stringify({ error:'PRICE_SAMPLES_UNAVAILABLE' }));
      }
    }
    if (url.pathname === '/__test/admin/quotes') return localQuotes(req, res);
    if (['/admin/', '/admin/greaz-local-admin.js'].includes(url.pathname)) {
      if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET');
        res.writeHead(405).end();
        return;
      }
      try {
        if (url.pathname === '/admin/greaz-local-admin.js') {
          const script = await fs.readFile(path.join(ROOT, 'server/greaz-local-admin.js'));
          res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
          res.end(script);
        } else {
          const source = await fs.readFile(path.join(ROOT, 'tmp/greaz-admin-source.html'), 'utf8');
          const html = renderLocalAdmin(source);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(html);
        }
      } catch (error) {
        if (error.code === 'ENOENT') res.writeHead(404).end('Local admin source is missing. See DEVELOPMENT.md.');
        else res.writeHead(503).end('Local admin panel is unavailable.');
      }
      return;
    }
    const garage = /^\/__live\/garages\/([\w-]{1,180})$/.exec(url.pathname);
    if (garage || url.pathname === '/__live/garages' || url.pathname === '/__live/partners') {
      res.setHeader('Content-Type', 'application/json');
      if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET');
        res.writeHead(405).end();
        return;
      }
      const collection = url.pathname === '/__live/partners' ? 'partners' : 'mechanics_public';
      const after = url.searchParams.get('after');
      const size = Number(url.searchParams.get('size'));
      if ((after && (!size || after.length > 4096)) || (url.searchParams.has('size') && (!Number.isInteger(size) || size < 1 || size > 100))) {
        res.writeHead(400).end(JSON.stringify({ error:'INVALID_CURSOR' }));
        return;
      }
      if (!allowUpstream(res,'directory',120)) return;
      try {
        const data = garage ? await readProfessional(garage[1]) : size
          ? await readDirectory(collection,{after,size}) : await publicDirectory(collection);
        res.end(JSON.stringify(size && Array.isArray(data) ? { records:data.slice(0,size), next:null } : data));
      } catch (error) {
        console.error(`Live directory (${collection}):`, error.message);
        res.writeHead(502).end(JSON.stringify({ error: 'LIVE_DIRECTORY_UNAVAILABLE' }));
      }
      return;
    }
    if (['/__test/request-session', '/__test/requests', '/__test/requests/claim', '/__test/requests/mine'].includes(url.pathname)
      || /^\/__test\/requests\/(?:status|manage|booking)\//.test(url.pathname)) {
      try {
        requestApi ||= require('../server/local-request-api.cjs').createLocalRequestApi({ readProfessional });
        await requestApi(req, res);
      } catch {
        res.writeHead(503, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { code: 'SERVICE_UNAVAILABLE' } }));
      }
      return;
    }
    if (url.pathname === '/__test/payment') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end('<h1>Paiement simulé</h1><p>Aucun paiement ne sera effectué. Le statut membre reste inchangé.</p>'); return;
    }
    if (url.pathname.startsWith('/__test/services/')) {
      const service = url.pathname.split('/').pop();
      res.setHeader('Content-Type', 'application/json');
      if (NEARBY_SERVICES.has(service) && url.pathname === '/__test/services/' + service) {
        return serveNearbyStations(req,res,service,url.searchParams,fetchNearby,allowUpstream);
      }
      if (req.method !== 'POST') {
        res.setHeader('Allow','POST');
        return res.writeHead(405).end();
      }
      const limit = service === 'upload-file' ? uploadEnvelopeLimit : simulatedJsonLimit;
      return drainSimulation(req,res,limit,() => {
        if (service === 'upload-file') {
          res.writeHead(501).end(JSON.stringify({ error:'Upload simulé : aucun fichier envoyé. Backend absent du dépôt.' }));
        } else if (['email', 'send-push', 'save-push-subscription'].includes(service)) {
          res.end(JSON.stringify({ simulated:true, service }));
        } else {
          res.writeHead(501).end(JSON.stringify({ error:'Service externe désactivé en test local.' }));
        }
      });
    }
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (pwa && file === 'index.html' && req.method === 'GET' && url.searchParams.get('pwa-test') === 'offline') {
      // Reproduce a network failure without disabling the browser or the emulators.
      return res.destroy();
    }
    if (!(PUBLIC.has(file) || (pwa && ['sw.js','offline.html'].includes(file))) || !['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(404).end('Not found'); return;
    }
    try {
      const content = await fs.readFile(path.join(ROOT, file));
      const types = { '.webp':'image/webp','.xml':'application/xml','.txt':'text/plain', '.jpg':'image/jpeg', '.css':'text/css', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
      res.setHeader('Content-Type', types[path.extname(file)]);
      if (req.method === 'HEAD') return res.end();
      if (pwa && file === 'manifest.json') {
        const manifest = JSON.parse(content);
        manifest.name = 'Greaz — Test PWA';
        manifest.short_name = 'Greaz Test';
        manifest.start_url += '&pwa-test=1';
        return res.end(JSON.stringify(manifest));
      }
      res.end(content);
    } catch { res.writeHead(404).end('Not found'); }
  });
}
if (require.main === module) {
  createServer().listen(4173, '127.0.0.1', () => console.log('Greaz test local: http://127.0.0.1:4173'));
}
module.exports = { createServer };
