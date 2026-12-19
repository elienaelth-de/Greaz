const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');

test('worker waits for normal activation and keeps other caches', async () => {
  const handlers = new Map();
  let skip = 0;
  let installedCache;
  const removed = [];
  const self = {
    registration: { scope: 'https://fixture.example/' },
    clients: { claim() {} },
    skipWaiting: async () => { skip++; },
    addEventListener: (name, handler) => handlers.set(name, handler)
  };
  const caches = {
    open: async name => {
      installedCache = name;
      return { addAll: async () => {} };
    },
    keys: async () => ['greaz-shell-v1', installedCache, 'other-app'],
    delete: async key => removed.push(key)
  };
  vm.runInNewContext(readFileSync('sw.js', 'utf8'), { self, caches, URL, Set, importScripts() {} });
  let work;
  const event = { waitUntil: promise => { work = promise; } };
  handlers.get('install')(event);
  await work;
  assert.equal(skip, 0);
  assert.equal(handlers.has('message'), false);
  handlers.get('activate')(event);
  await work;
  assert.deepEqual(removed, ['greaz-shell-v1']);
  handlers.get('fetch')({ request: { url: 'https://fixture.example/__test/requests/mine', method: 'GET' },
    respondWith() { assert.fail('Private API responses must bypass the service worker cache'); } });
});

test('updates stay silent while offline and reconnection notices remain functional', async () => {
  const actions = [];
  const serviceWorker = new EventTarget();
  serviceWorker.controller = {};
  const registration = new EventTarget();
  registration.waiting = { postMessage: message => actions.push(message.type) };
  registration.update = async () => actions.push('check');
  serviceWorker.register = async () => registration;
  const window = new EventTarget();
  window.location = { reload: () => actions.push('reload') };
  window.addEventListener('greaz:before-reload', () => actions.push('store'));
  const document = new EventTarget();
  const nodes = [];
  document.createElement = tag => {
    const node = { tag, style: {}, setAttribute() {}, append() {} };
    nodes.push(node);
    return node;
  };
  document.body = { append() {} };
  document.getElementById = () => null;
  const navigator = { serviceWorker, onLine:true };
  vm.runInNewContext(readFileSync('greaz-app-update.js', 'utf8'), {
    document, window, navigator, Event
  });
  await new Promise(resolve => setImmediate(resolve));
  const notice = nodes.find(node => node.tag === 'aside');
  assert.equal(nodes.some(node => node.tag === 'button'), false);
  assert.equal(notice.hidden, true);
  serviceWorker.controller = {};
  serviceWorker.dispatchEvent(new Event('controllerchange'));
  assert.deepEqual(actions, []);
  registration.waiting = null;
  navigator.onLine = false;
  window.dispatchEvent(new Event('offline'));
  assert.equal(notice.hidden, false);
  assert.match(nodes.find(node => node.tag === 'p').textContent,/Hors connexion/);
  document.hidden = true;
  navigator.onLine = true;
  window.dispatchEvent(new Event('online'));
  assert.equal(notice.hidden, true);
  assert.deepEqual(actions, []);
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(actions, ['check']);
});
