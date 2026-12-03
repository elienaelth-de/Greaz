const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');

test('worker activation waits for an explicit message and keeps other caches', async () => {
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
  handlers.get('message')({ ...event, data: { type: 'SKIP_WAITING' } });
  await work;
  assert.equal(skip, 1);
  handlers.get('activate')(event);
  await work;
  assert.deepEqual(removed, ['greaz-shell-v1']);
  handlers.get('fetch')({ request: { url: 'https://fixture.example/__test/requests/mine', method: 'GET' },
    respondWith() { assert.fail('Private API responses must bypass the service worker cache'); } });
});

test('an update from another tab never reloads the current tab before user consent', async () => {
  const actions = [];
  const serviceWorker = new EventTarget();
  serviceWorker.controller = {};
  const registration = new EventTarget();
  registration.waiting = { postMessage: message => actions.push(message.type) };
  registration.update = async () => {};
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
  vm.runInNewContext(readFileSync('greaz-app-update.js', 'utf8'), {
    document, window, navigator: { serviceWorker, onLine: true }, Event
  });
  await new Promise(resolve => setImmediate(resolve));
  const button = nodes.find(node => node.tag === 'button');
  assert.equal(button.hidden, false);
  serviceWorker.controller = {};
  serviceWorker.dispatchEvent(new Event('controllerchange'));
  assert.deepEqual(actions, []);
  button.onclick();
  assert.deepEqual(actions, ['store', 'reload']);
});
