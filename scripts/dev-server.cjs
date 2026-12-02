const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { anonKey, functionsUrl } = require('../greaz-supabase-config.js');
const { listLiveDirectory } = require('../server/live-directory.cjs');
const { localQuotes, renderLocalAdmin } = require('../server/local-admin.cjs');
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = new Set(['index.html', 'greaz-entretien.html', 'greaz-environment.js', 'greaz-supabase-config.js', 'greaz-metrics.js', 'greaz-short-request.js', 'greaz-local-signup.js', 'greaz-local-vehicle.js', 'greaz-claim.js', 'greaz-request-progress.js', 'greaz-drafts.js', 'greaz-contact.js', 'greaz-requests.js', 'greaz-session.js', 'greaz-vehicles.js', 'greaz-dashboard.js', 'greaz-app-update.js', 'greaz-accessibility.js', 'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-512-maskable.png']);
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.gstatic.com https://cdn.jsdelivr.net https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self' http://127.0.0.1:8080 http://127.0.0.1:9099 ws://127.0.0.1:8080; frame-src 'none'; form-action 'self'; worker-src 'none'; object-src 'none'; base-uri 'self'";
const NEARBY_SERVICES = new Map([
  ['nearby-gas-prices', 3],
  ['nearby-ev-charging', 5]
]);

async function serveNearbyStations(req, res, service, params, fetchNearby) {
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

function createServer({ requestApi: suppliedApi, readDirectory = listLiveDirectory, fetchNearby = fetch } = {}) {
  let requestApi = suppliedApi;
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
  return http.createServer(async (req, res) => {
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Refuse forwarded/non-loopback Host values (including DNS rebinding).
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) {
      res.writeHead(403).end('Loopback only'); return;
    }
    const url = new URL(req.url, 'http://127.0.0.1');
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
    if (url.pathname === '/__live/garages' || url.pathname === '/__live/partners') {
      res.setHeader('Content-Type', 'application/json');
      if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET');
        res.writeHead(405).end();
        return;
      }
      const collection = url.pathname === '/__live/garages' ? 'mechanics_public' : 'partners';
      try {
        res.end(JSON.stringify(await publicDirectory(collection)));
      } catch (error) {
        console.error(`Live directory (${collection}):`, error.message);
        res.writeHead(502).end(JSON.stringify({ error: 'LIVE_DIRECTORY_UNAVAILABLE' }));
      }
      return;
    }
    if (['/__test/request-session', '/__test/requests', '/__test/requests/claim', '/__test/requests/mine'].includes(url.pathname)
      || /^\/__test\/requests\/(?:status|manage|booking)\//.test(url.pathname)) {
      try {
        requestApi ||= require('../server/local-request-api.cjs').createLocalRequestApi({
          readProfessional: async id => (await publicDirectory('mechanics_public')).find(record => record.id === id)
        });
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
      // Discard bodies: never persist personal data or forward to a provider.
      req.resume();
      res.setHeader('Content-Type', 'application/json');
      if (NEARBY_SERVICES.has(service) && url.pathname === '/__test/services/' + service) {
        return serveNearbyStations(req, res, service, url.searchParams, fetchNearby);
      }
      if (service === 'upload-file') {
        res.writeHead(501).end(JSON.stringify({ error: 'Upload simulé : aucun fichier envoyé. Backend absent du dépôt.' }));
      } else if (['email', 'send-push', 'save-push-subscription'].includes(service)) {
        res.end(JSON.stringify({ simulated: true, service }));
      } else {
        res.writeHead(501).end(JSON.stringify({ error: 'Service externe désactivé en test local.' }));
      }
      return;
    }
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (!PUBLIC.has(file) || !['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(404).end('Not found'); return;
    }
    try {
      const content = await fs.readFile(path.join(ROOT, file));
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
      res.setHeader('Content-Type', types[path.extname(file)]);
      res.end(req.method === 'HEAD' ? undefined : content);
    } catch { res.writeHead(404).end('Not found'); }
  });
}
if (require.main === module) {
  createServer().listen(4173, '127.0.0.1', () => console.log('Greaz test local: http://127.0.0.1:4173'));
}
module.exports = { createServer };
