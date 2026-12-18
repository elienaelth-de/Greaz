const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');

const source = readFileSync('index.html', 'utf8');
const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));

function harness() {
  const A = { uid: 'account-A' };
  const B = { uid: 'account-B' };
  let finishSignOut;
  let observer;
  const auth = {
    currentUser: A,
    onAuthStateChanged: callback => { observer = callback; },
    signOut: () => new Promise(resolve => { finishSignOut = () => { auth.currentUser = null; observer(null); resolve(); }; })
  };
  const nodes = new Map();
  function node(id) {
    if (!nodes.has(id)) {
      const classes = new Set();
      nodes.set(id, {
        textContent: '', value: '', style: {}, dataset: {}, isConnected: true,
        replaceChildren() { this.textContent = ''; },
        classList: { add: k => classes.add(k), remove: k => classes.delete(k), contains: k => classes.has(k),
          toggle: (k, on) => on ? classes.add(k) : classes.delete(k) }
      });
    }
    return nodes.get(id);
  }
  const stops = [];
  let timeout;
  const window = new EventTarget();
  window.resetShortRequestSession = uid => stops.push(['form', uid]);
  let resolvedRead;
  const read = new Promise(resolve => { resolvedRead = resolve; });
  const shown = [];
  const navigation = [];
  const location = { hash:'' };
  A.getIdToken = B.getIdToken = async () => 'test-token';
  const context = vm.createContext({
    GreazCivilDate: require('../greaz-civil-date.js'),
    AbortController, AbortSignal, Event, window, location, GreazNotificationLinks:require('../greaz-notification-links.js'),
    document: { body: node('body'), getElementById: node, querySelectorAll: () => [], createElement: () => ({ isConnected:true }) },
    firebase: { auth: () => auth }, GreazEnvironment: { local: true },
    GreazSession: require('../greaz-session.js'),
    GreazSignup: { busy: () => false, clearDraft: uid => stops.push(['draft', uid]) },
    GreazClaim: { close: () => stops.push('claim') }, GreazVehicle: { resetSession() {} },
    GreazAccess: { close() {} },
    localStorage: { removeItem() {} }, signupDraft: { clear() {} },
    clearClientMapContext() {}, clearClientPriceCheck() {}, clearClientPushSubscription: () => stops.push('push'),
    watchClientProfile: () => stops.push('points'), stopClientChatWatch: () => stops.push('chat'),
    stopClientRdvWatch: () => stops.push('rdv'), stopClientHistoryWatch: () => stops.push('history'),
    closeChatDrawer() {}, stopGasSlideshow: () => stops.push('gas'), stopEvSlideshow: () => stops.push('ev'),
    clearClientNotifBadge() {}, ccStopMic() {}, resetLegacyRequestForm() {}, bindLegacyDraftScope() {},
    setAccountTabCount: (key,count) => stops.push(['badge',key,count]),
    updateNavAccount() {}, renderHomeDashboard() {}, toast() {}, clientProfileLoadVersion: 0,
    greazRoute: () => 'mon-espace',
    navigateGreaz(route) { navigation.push(route); location.hash = '#' + route; },
    applyGreazRoute: options => shown.push(options.jump ? 'restored route' : 'route'),
    loadClientProfile() {}, setTimeout: callback => { timeout = callback; return 1; }, clearTimeout: () => stops.push('timer'),
    db: { collection: () => ({ where() { return this; }, orderBy() { return this; } }) },
    addPageControl() {}, accountReadNotice() {}, renderExpenseTabs() {},
    accountFirestorePage: () => read,
    renderExpenseList: () => shown.push(context._clientExpenses),
    renderExpenseTotals: () => shown.push('totals')
  });
  vm.runInContext([
    section('let clientUser = null;', 'var _authMode'),
    section('function setClientIdentity(user)', 'function updateNavAccount()'),
    section('async function clientLogout(', '/* ── Espace client'),
    section('var _expState =', 'var _expReturnTo ='),
    section('function expenseQuery(', 'function renderExpenseTotals(')
  ].join('\n'), context);
  node('body').classList.add('auth-pending');
  return { context, A, B, auth, observer, node, stops, location, navigation, finishSignOut: () => finishSignOut(), timeout: () => timeout(), resolvedRead, shown };
}

test('the restored account route waits for the first Auth result', () => {
  const h = harness();
  assert.equal(h.node('body').classList.contains('auth-pending'), true);
  assert.deepEqual(h.shown, []);
  h.observer(h.A);
  assert.equal(h.node('body').classList.contains('auth-pending'), false);
  assert.equal(h.node('body').classList.contains('auth-signed-in'), true);
  assert.deepEqual(h.shown, ['restored route']);
});

test('logout removes account data before Firebase finishes and rejects delayed work from A', async () => {
  const h = harness();
  h.observer(h.A);
  h.shown.length = 0;
  h.node('account-body').textContent = 'Dossier A';
  h.node('chat-input').value = 'Message A';
  h.node('home-dash-body').textContent = 'Véhicule A';
  const sessionA = h.context.captureClientSession();
  const lateRead = h.context.loadClientExpenses();
  let timerRan = false;
  h.context.clientTimeout(() => { timerRan = true; }, 100);
  const logout = h.context.clientLogout();
  assert.equal(sessionA.signal.aborted, true);
  assert.equal(h.node('account-body').textContent, '');
  assert.equal(h.node('home-dash-body').textContent, '');
  assert.equal(h.node('chat-input').value, '');
  assert.deepEqual(Array.from(h.context._clientExpenses), []);
  assert.deepEqual(h.stops.filter(item => item[0] === 'badge'),
    [['badge','requests',null],['badge','bookings',null],['badge','vehicles',null]]);
  assert.ok(h.stops.some(item => Array.isArray(item) && item[0] === 'draft' && item[1] === h.A.uid));
  for (const name of ['points', 'chat', 'rdv', 'history', 'gas', 'ev', 'push', 'claim', 'timer']) assert.ok(h.stops.includes(name), name);
  h.finishSignOut();
  await logout;
  h.auth.currentUser = h.B;
  h.observer(h.B);
  h.shown.length = 0;
  h.resolvedRead({ docs: [{ id: 'expense-A', data: () => ({ title: 'Dépense A' }) }] });
  await lateRead;
  h.timeout();
  assert.equal(timerRan, false);
  assert.deepEqual(Array.from(h.context._clientExpenses), []);
  assert.deepEqual(h.shown, []);
  assert.equal(h.context.captureClientSession().user.uid, h.B.uid);
  assert.equal('clientUser' in h.context, false);
  assert.equal('clientData' in h.context, false);
});

test('returning from history leaves the profile hidden until Auth validates it', async () => {
  const h = harness();
  h.observer(h.A);
  let verify;
  h.A.getIdToken = force => {
    assert.equal(force, true);
    return new Promise(resolve => { verify = resolve; });
  };
  const freeze = new Event('pagehide');
  Object.defineProperty(freeze, 'persisted', { value: true });
  h.context.window.dispatchEvent(freeze);
  const resumed = h.context.resumeAccountView();
  assert.equal(h.node('body').classList.contains('account-state-suspended'), true);
  verify('fixture');
  await resumed;
  assert.equal(h.node('body').classList.contains('account-state-suspended'), false);
});

test('an expired session on history return clears the profile and signs out', async () => {
  const h = harness();
  h.observer(h.A);
  h.node('account-body').textContent = 'Dossier A';
  h.node('body').classList.add('account-state-suspended');
  h.A.getIdToken = async () => { throw Object.assign(new Error('Expired'), { code: 'auth/user-token-expired' }); };
  const resumed = h.context.resumeAccountView();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.node('account-body').textContent, '');
  assert.equal(h.context.captureClientSession().user, null);
  h.finishSignOut();
  await resumed;
  assert.equal(h.node('body').classList.contains('account-state-suspended'), false);
});

const { fragment } = require('../greaz-notification-links.js');
const allowAsyncWork = () => new Promise(resolve => setImmediate(resolve));

test('a notification waits for authentication, then opens the owning account destination', async () => {
  const h = harness();
  h.location.hash = await fragment({ target:'messages', recipient_uid:h.A.uid });
  h.auth.currentUser = null;
  h.observer(null);
  await h.context.openPendingGreazNotification();
  assert.deepEqual(h.navigation,[]);
  h.auth.currentUser = h.A;
  h.observer(h.A);
  for (let i = 0; i < 40 && !h.navigation.length; i++) await new Promise(resolve => setTimeout(resolve,5));
  assert.deepEqual(h.navigation,['messages']);
  assert.equal(h.location.hash,'#messages');
});

test('an expired session preserves the notification and a different account opens only its dashboard', async () => {
  const h = harness();
  const link = await fragment({ target:'history', recipient_uid:h.A.uid });
  h.location.hash = link;
  h.A.getIdToken = async () => { throw Object.assign(new Error(),{ code:'auth/user-token-expired' }); };
  h.observer(h.A);
  await allowAsyncWork();
  h.finishSignOut();
  await allowAsyncWork();
  assert.equal(h.location.hash,link);
  assert.deepEqual(h.navigation,[]);
  h.auth.currentUser = h.B;
  h.observer(h.B);
  for (let i = 0; i < 40 && !h.navigation.length; i++) await new Promise(resolve => setTimeout(resolve,5));
  assert.deepEqual(h.navigation,['mon-espace']);
});

test('profile and recent record listeners refresh the active account and unsubscribe together', () => {
  const watches = new Map(), changes = [];
  const user = {uid:'owner'};
  let current = true, stops = 0;
  const scope = vm.createContext({
    GreazEnvironment:{local:false}, clientData:{points:1},
    captureClientSession:()=>({user}), isClientSession:()=>current,
    document:{getElementById:()=>null},
    syncProfileVehicles:rows=>changes.push(rows[0].km),
    refreshVisibleAccountReads:kind=>changes.push(kind),
    db:{collection(name){ return {
      doc(uid){assert.equal(uid,user.uid);return this;},
      where(key,op,uid){assert.deepEqual([key,op,uid],['client_uid','==',user.uid]);return this;},
      orderBy(){return this;},limit(n){assert.equal(n,20);return this;},
      onSnapshot(options,send){assert.ok(!watches.has(name));watches.set(name,send);return ()=>stops++;}
    };}}
  });
  vm.runInContext(section('var stopClientProfileWatch','function setClientIdentity'),scope);
  scope.watchClientProfile(user);
  scope.watchClientProfile(user);
  const snapshot = {metadata:{},exists:true,data:()=>({vehicles:[{km:123}],points:1}),docChanges:()=>[{}]};
  const profile = watches.get('clients');
  profile({...snapshot,metadata:{hasPendingWrites:true}});
  profile({...snapshot,metadata:{fromCache:true}});
  for(const name of ['leads','expenses']){
    watches.get(name)(snapshot);
    watches.get(name)(snapshot);
  }
  profile(snapshot);
  current = false;
  scope.watchClientProfile(null);
  for(const send of watches.values()) send(snapshot);
  assert.equal(stops,3);
  assert.deepEqual(changes,['requests','expenses',123]);
});
