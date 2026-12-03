const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const page = readFileSync('index.html', 'utf8');
const between = (start, end) => page.slice(page.indexOf(start), page.indexOf(end, page.indexOf(start)));

test('lazy resources share one request and can be retried after a network failure', async () => {
  const nodes = [];
  const load = vm.runInNewContext(
    between('const optionalResources = ', 'if(GreazEnvironment.local){') + 'loadOptionalResource',
    {
      document: {
        createElement: tag => ({ tag, remove() { this.removed = true; } }),
        head: { append: node => nodes.push(node) }
      },
      setTimeout, clearTimeout
    }
  );
  const url = 'https://fixture.example/leaflet.css';
  const integrity = 'sha384-' + 'a'.repeat(64);
  const first = load(url, true, integrity);
  assert.equal(load(url, true), first);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].tag, 'link');
  assert.equal(nodes[0].href, url);
  assert.equal(nodes[0].integrity, integrity);
  assert.equal(nodes[0].crossOrigin, 'anonymous');
  nodes[0].onerror();
  await assert.rejects(first, /Ressource indisponible/);
  assert.equal(nodes[0].removed, true);
  const retry = load(url, true, integrity);
  nodes[1].onload();
  await retry;
  assert.equal(load(url, true), retry);
});

test('ratings and market prices load once when an attached element approaches the viewport', () => {
  const seen = [];
  const observed = new Set();
  let notify;
  const near = vm.runInNewContext(
    between('function whenNearViewport(', "window.addEventListener('DOMContentLoaded'") + 'whenNearViewport',
    {
      window: { IntersectionObserver:true },
      IntersectionObserver: class {
        constructor(callback) { notify = callback; }
        observe(element) { observed.add(element); }
        unobserve(element) { observed.delete(element); }
        disconnect() { observed.clear(); }
      }
    }
  );
  const visible = { isConnected:true };
  const removed = { isConnected:false };
  const offscreen = { isConnected:true };
  const stop = near([visible, removed, offscreen], element => seen.push(element));
  notify([
    { target:visible, isIntersecting:true }, { target:removed, isIntersecting:true },
    { target:offscreen, isIntersecting:false }
  ]);
  assert.deepEqual(seen, [visible]);
  assert.deepEqual([...observed], [offscreen]);
  stop();
  assert.equal(observed.size, 0);
});
