const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createContext, runInContext } = require('node:vm');

const html = readFileSync(require.resolve('../index.html'), 'utf8');
const source = (start, end) => html.slice(html.indexOf(start), html.indexOf(end, html.indexOf(start)));

test('leaving an account section stores its scroll position and originating control in its history entry', () => {
  const entries = [{ state: { other: true }, hash: '#mes-vehicules' }];
  const history = {
    get state() { return entries.at(-1).state; },
    replaceState(state) { entries.at(-1).state = state; },
    pushState(state, title, url) { entries.push({ state, hash: new URL(url, 'https://local.test').hash }); }
  };
  const context = createContext({
    history, window: { scrollY: 1740 }, location: { pathname: '/', search: '', hash: '#mes-vehicules' },
    clientData: {}, clientUser: {}, visibleGreazRoute: 'mes-vehicules', restoringGreazPosition: false,
    saveGreazPositionTimer: undefined, clearTimeout() {},
    isGreazAccountRoute: () => true, greazQuoteRoute: route => route === 'soumission',
    greazRoute: () => entries.at(-1).hash.slice(1), applyGreazRoute() {}
  });
  runInContext(source('function saveGreazPosition(', 'function restoreGreazPosition(') +
    source('function navigateGreaz(', 'function initGreazNavigation('), context);
  context.navigateGreaz('soumission', { trigger: { id: 'vehicle-quote-account-test' } });
  assert.equal(entries[0].state.greazView.route, 'mes-vehicules');
  assert.equal(entries[0].state.greazView.top, 1740);
  assert.equal(entries[0].state.greazView.focusId, 'vehicle-quote-account-test');
  assert.equal(entries[1].state.greazView, null);
  assert.equal(entries[1].state.greazReturn, true);
  assert.equal(entries[1].state.other, true);
});

test('browser Back restores the asynchronously loaded control and the saved scroll position', () => {
  let onMutation;
  let target;
  let focused;
  const positions = [];
  const article = {
    getClientRects: () => [{}],
    focus: options => { assert.equal(options.preventScroll, true); focused = 'request-follow'; },
    closest: () => true,
    getBoundingClientRect: () => ({ top: 300, bottom: 340 })
  };
  const context = createContext({
    AbortController, clientData: {}, restoringGreazPosition: false, stopGreazPositionRestore: undefined,
    history: { state: { greazView: { route: 'mes-demandes', top: 1210, focusId: 'request-follow' } } },
    accountRouteHeading: () => ({ focus: () => { focused = 'heading'; } }),
    window: { innerHeight: 800, addEventListener() {}, scrollTo: options => positions.push(options.top) },
    document: { documentElement: { scrollHeight: 2600 }, getElementById: id => id === 'request-follow' ? target : {} },
    MutationObserver: class {
      constructor(callback) { onMutation = callback; }
      observe() {}
      disconnect() { onMutation = undefined; }
    },
    setTimeout: () => 1, clearTimeout() {}
  });
  runInContext(source('function restoreGreazPosition(', 'function requestDetailId('), context);
  assert.equal(context.restoreGreazPosition('historique'), false);
  assert.equal(context.restoreGreazPosition('mes-demandes'), true);
  assert.equal(focused, undefined);
  target = article;
  onMutation();
  assert.equal(focused, 'request-follow');
  assert.deepEqual(positions, [1210]);
  assert.equal(onMutation, undefined);
});
