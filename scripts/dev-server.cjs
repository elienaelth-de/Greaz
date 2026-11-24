const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = new Set(['index.html', 'greaz-entretien.html', 'greaz-environment.js', 'greaz-metrics.js', 'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-512-maskable.png']);
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.gstatic.com https://cdn.jsdelivr.net https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self' http://127.0.0.1:8080 http://127.0.0.1:9099 ws://127.0.0.1:8080; frame-src 'none'; form-action 'self'; worker-src 'none'; object-src 'none'; base-uri 'self'";

function createServer() {
  return http.createServer(async (req, res) => {
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Refuse forwarded/non-loopback Host values (including DNS rebinding).
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) {
      res.writeHead(403).end('Loopback only'); return;
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/__test/payment') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end('<h1>Paiement simulé</h1><p>Aucun paiement ne sera effectué. Le statut membre reste inchangé.</p>'); return;
    }
    if (url.pathname.startsWith('/__test/services/')) {
      const service = url.pathname.split('/').pop();
      // Discard bodies: never persist personal data or forward to a provider.
      req.resume();
      res.setHeader('Content-Type', 'application/json');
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
