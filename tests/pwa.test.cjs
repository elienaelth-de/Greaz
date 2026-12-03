const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const notificationLinks = require('../greaz-notification-links.js');
const { createServer } = require('../scripts/dev-server.cjs');

function worker({ clients = {}, fetchOffline = false } = {}) {
  const handlers = new Map();
  const notifications = [];
  const opened = [];
  const stored = new Map();
  const context = vm.createContext({
    URL, Set, Response, TextEncoder, crypto:global.crypto,
    importScripts() {
      vm.runInContext(readFileSync('greaz-notification-links.js','utf8'),context);
    },
    self:{
      registration:{ scope:'https://example.test/app/', showNotification:(...args) => notifications.push(args) },
      clients:{ matchAll:async () => [], openWindow:async href => opened.push(href), ...clients },
      addEventListener:(name,handler) => handlers.set(name,handler)
    },
    caches:{ open:async () => ({
      addAll:async paths => {
        for (const path of paths) stored.set(new URL(path,'https://example.test/app/').href,
          new Response(readFileSync(path === './' ? './index.html' : path.split('?')[0])));
      },
      match:async path => stored.get(path)?.clone(),
      put:async (path,response) => stored.set(path,response)
    }) },
    fetch:async () => {
      if (fetchOffline) throw new Error('offline');
      return new Response('online');
    }
  });
  vm.runInContext(readFileSync('sw.js','utf8'),context);
  async function send(type,event) {
    let pending;
    handlers.get(type)({ ...event, waitUntil:promise => { pending = promise; }, respondWith:promise => { pending = promise; } });
    return pending;
  }
  return { send,opened,notifications,stored };
}

test('notifications route to the intended account section without carrying client data', async () => {
  const uid = 'synthetic-account-a';
  const state = worker();
  await state.send('push',{ data:{ json:() => ({
    purpose:'garage_message', recipient_uid:uid, title:'private subject',body:'private chat text',url:'https://other.test/'
  }) } });
  const [title,{ body,data }] = state.notifications[0];
  assert.equal(title,'Greaz');
  assert.doesNotMatch(JSON.stringify([body,data]),/private|synthetic-account|other\.test/);
  const intent = notificationLinks.parse(data.hash);
  assert.equal(await notificationLinks.authorize(intent,null),null);
  assert.equal(await notificationLinks.authorize(intent,uid),'messages');
  assert.equal(await notificationLinks.authorize(intent,'synthetic-account-b'),'mon-espace');

  await state.send('notificationclick',{ notification:{ data, close() {} } });
  assert.equal(state.opened[0],'https://example.test/app/index.html' + data.hash);
  assert.equal(await notificationLinks.fragment({ tab:'history' }),'#notification/mon-espace');
  assert.equal(await notificationLinks.fragment({ target:'https://other.test/',recipient_uid:uid }),'#notification/mon-espace');
});

test('a click reuses only a Greaz client window and preserves its path and query', async () => {
  const operations = [];
  const state = worker({ clients:{ matchAll:async () => [
    { url:'https://example.test/app/admin/', navigate:async () => assert.fail('different area') },
    { url:'https://other.test/app/', navigate:async () => assert.fail('different origin') },
    { url:'https://example.test/app/?pwa=1#historique', navigate:async url => {
      operations.push(url);
      return { focus:async () => operations.push('focus') };
    } }
  ] } });
  const hash = await notificationLinks.fragment({ target:'history', recipient_uid:'fixture' });
  await state.send('notificationclick',{ notification:{ data:{ hash,url:'https://other.test/' }, close() {} } });
  assert.deepEqual(operations,['https://example.test/app/?pwa=1'+hash,'focus']);
  assert.deepEqual(state.opened,[]);
});

test('an offline launch serves the standalone explanation and never caches private APIs', async () => {
  const run = worker({ fetchOffline:true });
  await run.send('install',{});
  const nav = { method:'GET', mode:'navigate' };
  const response = await run.send('fetch',{ request:{ ...nav,url:'https://example.test/app/index.html?pwa=1#notification/mon-espace' } });
  assert.match(await response.text(),/Greaz est hors connexion/);
  const tools = await run.send('fetch',{ request:{ ...nav,url:'https://example.test/app/greaz-entretien.html' } });
  assert.match(await tools.text(),/Greaz est hors connexion/);
  for (const request of [
    { method:'GET',url:'https://example.test/app/__test/requests/mine' },
    { method:'GET',url:'https://example.test/app/__test/admin/deliveries' },
    { method:'GET',url:'https://example.test/app/__live/garages' },
    { method:'GET',url:'https://other.test/accounts' },
    { method:'POST',url:'https://example.test/app/index.html' }
  ]) assert.equal(await run.send('fetch',{ request }),undefined);
});

test('the opt-in loopback PWA serves its worker and preserves simulated service boundaries', async t => {
  const server = createServer({ pwa:true });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port;
  const resp = await fetch(url+'/sw.js');
  assert.match(resp.headers.get('content-security-policy'),/worker-src 'self'/);
  assert.equal(resp.status,200);
  assert.equal((await fetch(url+'/offline.html')).status,200);
  await assert.rejects(fetch(url+'/?pwa-test=offline'));
  const manifest = await (await fetch(url+'/manifest.json')).json();
  assert.equal(manifest.display,'standalone');
  assert.match(manifest.start_url,/pwa-test=1/);
  assert.equal((await fetch(url+'/__test/services/send-push',{ method:'POST' })).status,200);
  assert.equal((await fetch(url+'/server/local-store.cjs')).status,404);
});

test('notification permission denial leaves the account session untouched', async () => {
  const page = readFileSync('index.html','utf8');
  const start = page.indexOf('async function requestClientNotifPermission()');
  const end = page.indexOf('/* ═══ TRAFIC',start);
  const session = { user:{ uid:'test' } };
  const Notification = { permission:'default', requestPermission:async () => 'denied' };
  const context = vm.createContext({
    window:{ Notification }, Notification, clientPushAvailable:() => true,
    captureClientSession:() => session, isClientSession:given => given === session,
    localStorage:{ setItem:() => assert.fail('permission denied') },
    subscribeClientToPush:() => assert.fail('permission denied')
  });
  vm.runInContext(page.slice(start,end),context);
  assert.equal(await context.requestClientNotifPermission(),false);
  assert.equal(session.user.uid,'test');
});

test('device notifications require both browser permission and opt-in for the current account', async () => {
  const page = readFileSync('index.html','utf8');
  const start = page.indexOf('var clientPushWork =');
  const end = page.indexOf('/* ═══ TRAFIC',start);
  const stored = new Map();
  const users = ['first','second'].map(uid => ({ user:{ uid, getIdToken:async () => 'fake' }, signal:{} }));
  let session = users[0];
  let sent = 0;
  let removed = 0;
  const subscription = { toJSON:() => ({}), unsubscribe:async () => { removed++; return true; } };
  const Notification = { permission:'granted', requestPermission:() => assert.fail('already granted by browser') };
  const context = vm.createContext({
    GreazEnvironment:{ local:false }, window:{ PushManager:true, Notification }, Notification,
    navigator:{ serviceWorker:{ getRegistration:async () => ({ active:true, pushManager:{ getSubscription:async () => subscription } }) } },
    captureClientSession:() => session, isClientSession:given => given === session,
    localStorage:{ getItem:key => stored.get(key), setItem:(key,value) => stored.set(key,value), removeItem:key => stored.delete(key) },
    SUPABASE_SAVE_SUBSCRIPTION_URL:'/mock-push', SUPABASE_ANON_KEY:'fake',
    fetch:async () => { sent++; return { ok:true }; }
  });
  vm.runInContext(page.slice(start,end),context);
  assert.equal(await context.subscribeClientToPush(),false);
  assert.equal(await context.requestClientNotifPermission(),true);
  assert.equal(context.clientPushEnabled('first'),true);
  session = users[1];
  await context.clearClientPushSubscription();
  assert.equal(await context.subscribeClientToPush(),false);
  assert.equal(context.clientPushEnabled('second'),false);
  assert.equal(removed,1);
  assert.equal(sent,1);
});
