/* ═══ Greaz — Service Worker ═══
   Permet à la page d'être "installable" (icône sur l'écran d'accueil,
   ouverture en plein écran comme une vraie app) et garde une version
   de secours en cache pour un chargement quasi-instantané / hors-ligne
   partiel. On ne met en cache QUE les fichiers du site lui-même —
   jamais les appels Firebase/EmailJS, pour ne jamais servir de données
   clients périmées. */

var CACHE_NAME = 'greaz-shell-v21';
var CORE_ASSETS = [
  './',
  './index.html',
  './greaz-environment.js?v=2',
  './greaz-supabase-config.js',
  './greaz-metrics.js',
  './greaz-drafts.js?v=2',
  './greaz-contact.js',
  './greaz-requests.js?v=2',
  './greaz-session.js',
  './greaz-vehicles.js',
  './greaz-dashboard.js?v=7',
  './greaz-app-update.js',
  './greaz-accessibility.js?v=2',
  './greaz-entretien.html',
  './greaz-local-signup.js?v=4',
  './greaz-local-vehicle.js?v=6',
  './greaz-claim.js?v=5',
  './greaz-request-progress.js?v=8',
  './greaz-short-request.js?v=18',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', function(event){
  event.waitUntil(caches.open(CACHE_NAME).then(function(cache){ return cache.addAll(CORE_ASSETS); }));
});

self.addEventListener('message', function(event){
  if(event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', function(event){
  event.waitUntil(caches.keys().then(function(keys){
    return Promise.all(keys.filter(function(key){
      return key.startsWith('greaz-shell-') && key !== CACHE_NAME;
    }).map(function(key){ return caches.delete(key); }));
  }).then(function(){ return self.clients.claim(); }));
});

// ═══ Notifications push — reçues même quand l'app est complètement
// fermée. Le serveur (fonction Supabase "send-push") envoie un message
// chiffré ; c'est ce code qui l'affiche comme une vraie notification. ═══
self.addEventListener('push', function(event){
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch(e){}
  var title = data.title || '🔧 Greaz';
  var body = data.body || 'Nouvelle activité sur ton compte Greaz.';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: body,
      icon: 'icon-192.png',
      badge: 'icon-192.png',
      tag: 'greaz-client-push-' + Date.now(),
      data: { tab: data.tab || '' }
    })
  );
});

self.addEventListener('notificationclick', function(event){
  event.notification.close();
  var targetUrl = './index.html';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(clientList){
      for (var i = 0; i < clientList.length; i++){
        var c = clientList[i];
        if ('focus' in c) return c.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});

const scope = new URL(self.registration.scope);
const shell = new Set(CORE_ASSETS.map(asset => new URL(asset, scope).href));
const pages = new Set(['./', './index.html', './greaz-entretien.html'].map(asset => new URL(asset, scope).href));

self.addEventListener('fetch', function(event){
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== scope.origin) return;
  if (req.mode === 'navigate') url.search = '';
  if (!shell.has(url.href)) return;

  event.respondWith(caches.open(CACHE_NAME).then(async cache => {
    if (!pages.has(url.href)) {
      const saved = await cache.match(url.href);
      if (saved) return saved;
    }
    try {
      const response = await fetch(req, { cache: 'no-store' });
      if (response.ok) {
        // Cache pages under their canonical URL, without query strings or links.
        await cache.put(url.href, response.clone()).catch(() => {});
      }
      return response;
    } catch {
      const saved = await cache.match(url.href);
      return saved || new Response('Greaz est indisponible hors connexion. Réessaie une fois reconnecté.', {
        status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  }));
});
