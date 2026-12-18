/* Greaz met seulement les ressources publiques en cache. Les navigations
   sans réseau affichent une page de secours autonome. */
importScripts('./greaz-notification-links.js?v=1');

var CACHE_NAME = 'greaz-shell-v64';
var CORE_ASSETS = [
  './offline.html',
  './greaz-public.js?v=1',
  './greaz-energy.js?v=2',
  './greaz-public.css?v=2',
  './greaz-install.js?v=1',
  './greaz-notification-links.js?v=1',
  './greaz-environment.js?v=2',
  './greaz-supabase-config.js',
  './greaz-metrics.js?v=2',
  './greaz-drafts.js?v=2',
  './greaz-delivery-ui.js?v=2',
  './greaz-contact.js?v=3',
  './greaz-requests.js?v=3',
  './greaz-session.js',
  './greaz-vehicles.js?v=5',
  './greaz-dashboard.js?v=17',
  './greaz-space.js?v=6',
  './greaz-space.css?v=10',
  './greaz-motors.jpg',
  './greaz-app-update.js?v=3',
  './greaz-accessibility.js?v=2',
  './greaz-local-signup.js?v=5',
  './greaz-local-vehicle.js?v=9',
  './greaz-local-transfer.js?v=3',
  './greaz-claim.js?v=9',
  './greaz-civil-date.js',
  './greaz-request-progress.js?v=10',
  './greaz-short-request.js?v=23',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png'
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
  event.waitUntil(GreazNotificationLinks.fragment(data || {}).then(hash =>
    self.registration.showNotification('Greaz', {
      body:'Nouvelle activité dans ton espace Greaz.',
      icon:'icon-192.png', badge:'icon-192.png',
      tag:'greaz-client-push-' + Date.now(), data:{ hash }
    })
  ));
});

self.addEventListener('notificationclick', function(event){
  event.notification.close();
  const hash = event.notification.data?.hash;
  const intent = GreazNotificationLinks.parse(hash);
  const target = new URL('./index.html',scope);
  target.hash = intent?.tag ? hash : '#notification/mon-espace';
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type:'window', includeUncontrolled:true });
    for (const client of list) {
      const url = new URL(client.url);
      url.search = url.hash = '';
      if (!entryPages.has(url.href) || !client.navigate) continue;
      const destination = new URL(client.url);
      destination.hash = target.hash;
      try {
        const navigated = await client.navigate(destination.href);
        if (navigated) return await navigated.focus();
      } catch {}
    }
    return self.clients.openWindow?.(target.href);
  })());
});

const scope = new URL(self.registration.scope);
const shell = new Set(CORE_ASSETS.map(asset => new URL(asset, scope).href));
const entryPages = new Set(['./','./index.html'].map(asset => new URL(asset,scope).href));
const pages = new Set([...entryPages,new URL('./greaz-entretien.html',scope).href]);
const offlinePage = new URL('./offline.html',scope).href;

self.addEventListener('fetch', function(event){
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== scope.origin) return;
  if (req.mode === 'navigate') url.search = url.hash = '';
  if (!shell.has(url.href) && !pages.has(url.href)) return;

  event.respondWith(caches.open(CACHE_NAME).then(async cache => {
    if (!pages.has(url.href)) {
      const saved = await cache.match(url.href);
      if (saved) return saved;
    }
    try {
      const response = await fetch(req, { cache: 'no-store' });
      if (response.ok) {
        if (!pages.has(url.href)) await cache.put(url.href,response.clone()).catch(() => {});
      }
      return response;
    } catch {
      const saved = await cache.match(req.mode === 'navigate' && pages.has(url.href) ? offlinePage : url.href);
      return saved || new Response('Greaz est indisponible hors connexion. Réessaie une fois reconnecté.', {
        status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  }));
});
