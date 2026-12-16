const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createTracker } = require('../greaz-metrics.js');
const { summarize } = require('../scripts/metrics-report.cjs');

test('measurements reject arbitrary fields, personal data and raw errors', () => {
  const tracker = createTracker({ enabled: true });
  for (const payload of [
    { email: 'private@example.test' }, { contact: 'private@example.test' },
    { phone: '5145551234' }, { description: 'private text' },
    { group: 'VIN-ABC123' }, { status: 'permission denied for user ABC' },
    { password: 'secret' }, { file: '/private/invoice.pdf' }, { toString: 'unsafe' }
  ]) assert.equal(tracker.record('concierge', 'record_saved', payload), false);
  assert.equal(tracker.record('private@example.test', 'record_saved'), false);
  assert.equal(tracker.record('concierge', 'error: private details'), false);
  assert.equal(tracker.snapshot().events.length, 0);
  tracker.record('concierge', 'submit_attempted', Object.create({ contact: 'private@example.test' }));
  let reads = 0;
  tracker.record('concierge', 'submit_attempted', {
    get contact() { return ++reads === 1 ? 'email' : 'private@example.test'; }
  });
  assert.equal(reads, 1);
  assert.doesNotMatch(JSON.stringify(tracker.snapshot()), /private@example/);
});

test('failed save and retry stay in one flow and do not inflate conversion', () => {
  let now = 1000;
  const tracker = createTracker({ enabled: true, device: 'mobile', now: () => now });
  tracker.record('concierge', 'flow_started');
  tracker.record('concierge', 'flow_started');
  tracker.record('concierge', 'submit_attempted', { contact: 'phone' });
  tracker.record('concierge', 'validation_failed', { contact: 'phone', group: 'contact' });
  tracker.record('concierge', 'submit_attempted', { contact: 'phone' });
  tracker.record('concierge', 'record_failed');
  now += 1234;
  tracker.record('concierge', 'submit_attempted', { contact: 'phone' });
  tracker.record('concierge', 'record_saved', { contact: 'phone', status: 'attente_abonnement' });
  const snapshot = tracker.snapshot();
  assert.equal(snapshot.events.at(-1).elapsed_ms, 1200);
  const report = summarize(snapshot);
  assert.equal(report.production_events_present, false);
  assert.equal(report.segments.length, 1);
  assert.deepEqual(report.segments[0].saved_by_status, { attente_abonnement: 1 });
  assert.equal(report.segments[0].started, 1);
  assert.equal(report.segments[0].submit_attempts, 3);
  assert.equal(report.segments[0].saved_flows, 1);
  assert.equal(report.segments[0].save_failure_events, 1);
  assert.equal(report.segments[0].saved_per_started, 1);
  assert.equal(report.segments[0].validation_errors.contact, 1);
  tracker.record('concierge', 'submit_attempted', { contact: 'email' });
  assert.equal(new Set(tracker.snapshot().events.map(row => row.flow)).size, 2);
});

test('disabled collection, bounded buffer, copied snapshots and clear work', () => {
  const disabled = createTracker({ enabled: false, environment: 'production' });
  disabled.record('signup', 'signup_completed');
  assert.equal(disabled.snapshot().events.length, 0);
  const tracker = createTracker({ enabled: true });
  for (let i = 0; i < 600; i++) tracker.record('concierge', 'submit_attempted');
  const snapshot = tracker.snapshot();
  assert.equal(snapshot.events.length, 500);
  assert.equal(snapshot.dropped_events, 101);
  assert.equal(summarize(snapshot).incomplete, true);
  snapshot.events.length = 0;
  assert.equal(tracker.snapshot().events.length, 500);
  tracker.clear();
  assert.equal(tracker.snapshot().dropped_events, 0);
  assert.equal(tracker.snapshot().events.length, 0);
});

test('a queued lead, Auth-only account and appointment request are distinct outcomes', () => {
  const tracker = createTracker({ enabled: true });
  tracker.record('maintenance_simulator', 'submit_attempted', { contact: 'email' });
  tracker.record('maintenance_simulator', 'record_queued', { contact: 'email' });
  tracker.record('signup', 'auth_created', { contact: 'email' });
  tracker.record('signup', 'signup_failed', { contact: 'email', group: 'account' });
  tracker.record('booking', 'record_saved', { contact: 'both', status: 'en_attente' });
  const report = summarize(tracker.snapshot());
  assert.equal(report.segments[0].saved_flows, 0);
  assert.equal(report.segments[0].queued_events, 1);
  assert.equal(report.segments[1].auth_created_flows, 1);
  assert.equal(report.segments[1].signup_completed_flows, 0);
  assert.equal(report.segments[1].signup_failure_events, 1);
  assert.deepEqual(report.segments[2].saved_by_status, { en_attente: 1 });
  assert.ok(report.unavailable_backend_measures.includes('appointment_confirmed'));
  assert.equal(summarize({ schema_version: 1, environment: 'local', dropped_events: 0, events: [] }).segments.length, 0);
});

test('short request metrics keep each entry and omit edits from submission totals', async () => {
  const source = fs.readFileSync(path.join(__dirname,'../greaz-short-request.js'),'utf8');
  const tracker = createTracker({ enabled:true });
  const form = { addEventListener(event,handler) { this[event] = handler; } };
  const context = vm.createContext({
    form, sending:false, pending:null, editing:false, entryPoint:'home',
    chosenChannel:() => 'phone', clearValidation() {}, feedback:{},
    checkForm:() => [{},'contact'], GreazAccess:{ revealField() {} },
    ccStopMic() {}, saveEdit:async () => {},
    greazMeasure:(entry,event,contact,group) => tracker.record(entry,event,{ contact, group:group || 'unknown' })
  });
  const start = source.indexOf('  const requestMetricEntries = new Map');
  const end = source.indexOf('\n  });',start) + '\n  });'.length;
  vm.runInContext(source.slice(start,end),context);
  for (const entryPoint of ['home','account','price_checker','client_drawer']) {
    context.entryPoint = entryPoint;
    await form.submit({ preventDefault() {} });
  }
  context.editing = true;
  await form.submit({ preventDefault() {} });
  const segments = summarize(tracker.snapshot()).segments;
  assert.deepEqual(segments.map(segment => segment.entry),
    ['request_home','request_account','request_price_checker','request_client_drawer']);
  for (const segment of segments) {
    assert.equal(segment.submit_attempts,1);
    assert.deepEqual(segment.validation_errors,{ contact:1 });
  }
});

test('claim measurements use the confirmed server response and keep retries in one flow', async () => {
  const source = fs.readFileSync(path.join(__dirname,'../greaz-claim.js'),'utf8');
  const tracker = createTracker({ enabled:true });
  const nodes = new Map();
  const get = id => {
    if(!nodes.has(id)) nodes.set(id,{ classList:{ contains:() => true }, value:'' });
    return nodes.get(id);
  };
  const responses = [
    { ok:false, json:async () => ({ error:{ code:'CLAIM_INVALID', detail:'private raw error' } }) },
    { ok:true, json:async () => ({ request:{ public_reference:'GZ-PRIVATE-FIXTURE' } }) }
  ];
  const context = vm.createContext({
    AbortController, URLSearchParams, location:{ hash:'' }, GreazEnvironment:{ local:true },
    document:{ getElementById:id => id === 'claim-confirm' && !get('account-body').innerHTML?.includes('id="claim-confirm"') ? null : get(id) },
    clientUser:{ email:'client-private@example.test' }, captureClientSession:() => ({}),
    isClientSession:() => true, greazRoute:() => 'mon-espace', renderAccount() {}, toast() {},
    sendClientRequest:async () => responses.shift(),
    greazMeasure:(entry,event) => tracker.record(entry,event)
  });
  context.window = context;
  vm.runInContext(source,context);
  context.GreazClaim.enterProof();
  get('claim-proof').value = 'a'.repeat(64);
  get('claim-form').onsubmit({ preventDefault() {} });
  assert.equal(context.GreazClaim.showAccountClaim(),true);
  await get('claim-confirm').onclick();
  await get('claim-confirm').onclick();
  const snapshot = tracker.snapshot();
  assert.doesNotMatch(JSON.stringify(snapshot),/GZ-PRIVATE|client-private|private raw error|a{64}/);
  const [segment] = summarize(snapshot).segments;
  assert.equal(segment.submit_attempts,2);
  assert.equal(segment.claim_confirmed_flows,1);
  assert.equal(segment.claim_failure_events,1);
  assert.equal(segment.claim_confirmed_per_submitted,1);
  assert.equal(segment.saved_per_started,null);
  assert.equal(tracker.record('signup','claim_confirmed'),false);
  assert.equal(tracker.record('claim','record_saved'),false);
});

test('report refuses unsafe input and does not echo it into output', () => {
  const tracker = createTracker({ enabled: true });
  tracker.record('concierge', 'flow_started');
  const snapshot = tracker.snapshot();
  snapshot.events[0].email = 'secret@example.test';
  assert.throws(() => summarize(snapshot), /Invalid or unsafe/);
  delete snapshot.events[0].email;
  snapshot.customer = 'secret@example.test';
  assert.throws(() => summarize(snapshot), /Unexpected snapshot/);
});

test('browser tracker is disabled in production and handles focus without reading values', () => {
  const handlers = {};
  const context = vm.createContext({
    document: { addEventListener: (name, fn) => { handlers[name] = fn; } },
    GreazEnvironment: { local: false }, innerWidth: 375
  });
  context.window = context;
  const source = fs.readFileSync(path.join(__dirname, '../greaz-metrics.js'), 'utf8');
  vm.runInContext(source, context);
  context.greazMeasure('concierge', 'record_saved', 'phone');
  assert.equal(context.GreazMetrics.snapshot().events.length, 0);
  context.GreazEnvironment.local = true;
  vm.runInContext(source, context);
  handlers.focusin({ target: { id: 'cc-name', get value() { throw new Error('Value must not be read'); } } });
  assert.equal(context.GreazMetrics.snapshot().events[0].event, 'flow_started');
  assert.equal(context.GreazMetrics.snapshot().events[0].device, 'mobile');
});

test('signup completion is emitted only after the shared profile write succeeds', async () => {
  const source = fs.readFileSync(path.join(__dirname,'../greaz-local-signup.js'),'utf8');
  for (const failure of ['auth','profile',null]) {
    const tracker = createTracker({ enabled:true });
    const nodes = new Map();
    const writes = [];
    const user = { uid:'private-uid',email:'test@example.test' };
    const auth = {
      currentUser:null,
      async createUserWithEmailAndPassword() {
        if(failure === 'auth') throw new Error('private error');
        auth.currentUser = user;
        return { user };
      }
    };
    function element(id) {
      if(!nodes.has(id)) nodes.set(id,{
        value:'',classList:{ contains:() => false },
        addEventListener(name,callback) { this[name] = callback; }
      });
      return nodes.get(id);
    }
    const draft = { load:() => null,save() {},clear() {} };
    const context = {
      GreazEnvironment:{ local:false },
      GreazDrafts:{ openDraft:() => draft,restore() {} },
      document:{ getElementById:element },
      greazMeasure:(entry,event,contact,group) => tracker.record(entry,event,{ contact:contact || 'unknown',group:group || 'unknown' }),
      firebase:{ auth:() => auth,firestore:{ FieldValue:{ serverTimestamp:() => null } } },
      db:{
        collection:() => ({doc:() => ({})}),
        runTransaction:async work => {
          if(failure === 'profile') throw new Error('private profile error');
          return work({ get:async () => ({ exists:false }),set:(_ref,record) => writes.push(record) });
        }
      },
      getReferralCode:() => '',legalTermsHtml:() => '',legalPrivacyHtml:() => '',loadClientProfile:async () => {}
    };
    context.window = context;
    vm.runInNewContext(source,context);
    context.GreazSignup.open();
    element('s-short-name').value = 'Fictif';
    element('s-short-email').value = user.email;
    element('s-short-password').value = 'not-exported';
    await element('s-short-form').submit({ preventDefault() {} });
    const events = tracker.snapshot().events.map(row => row.event);
    assert.equal(events.includes('auth_created'),failure !== 'auth');
    assert.equal(events.includes('signup_completed'),!failure);
    assert.equal(events.includes('signup_failed'),!!failure);
    assert.equal(element('s-short-password').value,'');
    assert.doesNotMatch(JSON.stringify(tracker.snapshot()),/test@example|private-|not-exported/);
    if(!failure) assert.doesNotMatch(JSON.stringify(writes),/birthdate|insurer|financed|not-exported/);
  }
});
