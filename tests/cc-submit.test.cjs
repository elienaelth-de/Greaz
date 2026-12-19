const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const start = html.indexOf('async function ccSubmit(){');
const end = html.indexOf('function ccShowSuccess(', start);
assert.ok(start >= 0 && end > start);
const addressHelper = html.slice(html.indexOf('async function rememberRequestAddress('), html.indexOf('function savedVehicleOptions('));

test('direct bookings accept one contact and associate hosted bookings with the login email', async () => {
  const user = {uid:'client',email:'login@example.test'};
  let session = {user};
  const fields = {
    b_date:{value:'2099-01-01',validity:{}}, b_prenom:{value:'Camille'}, b_nom:{value:''},
    b_phone:{value:''}, b_email:{value:'contact@example.test'}, b_vtype:{value:''},
    b_make:{value:''}, b_model:{value:''}, b_year:{value:''}, b_desc:{value:''},
    'booking-err':{style:{}}, 'booking-submit-btn':{disabled:false}, 'booking-drawer-body':{},
  };
  const writes = [], refreshed = [], validation = [];
  const ctx = vm.createContext({
    document:{getElementById:id=>fields[id],querySelector:()=>null},
    captureClientSession:()=>session, isClientSession:()=>true, greazMeasure(){},
    GreazEnvironment:{local:false}, GreazContact:require('../greaz-contact.js'),
    GreazVehicles:require('../greaz-vehicles.js'), selectedProfileVehicle:()=>null,
    GreazRequests:{addLegacyRecord:async (_db,collection,record)=>writes.push({collection,record})},
    db:{}, currentProfile:{id:'garage',name:'Garage Test',type:'garage'},
    selSlot:'matin', _bookingProblem:'', clientUser:user,
    firebase:{firestore:{FieldValue:{serverTimestamp:()=>null}}},
    rememberRequestAddress:async ()=>{}, notifyAdminsPush(){}, spawnConfetti(){}, escHtml:String,
    reportRequestFieldError:(...args)=>validation.push(args),
    loadClientDemandes:()=>refreshed.push('requests'),loadClientRdvs:()=>refreshed.push('appointments'),
  });
  vm.runInContext(html.slice(html.indexOf('async function submitBooking('),html.indexOf('function openDrawer(')),ctx);
  fields['acc-demandes'] = {};
  fields['acc-rdvs'] = {};
  await ctx.submitBooking();
  assert.equal(writes[0].collection,'appointments');
  assert.equal(writes[0].record.client_email,user.email);
  assert.equal(writes[0].record.client_phone,'');
  assert.equal(writes[0].record.client_uid,user.uid);
  assert.equal(writes[0].record.status,'en_attente');
  assert.deepEqual(refreshed,['appointments','requests']);

  session = {user:null};
  ctx.clientUser = null;
  fields['booking-submit-btn'].disabled = false;
  fields.b_email.value = '';
  await ctx.submitBooking();
  assert.equal(writes.length,1);
  assert.equal(validation[0][0],'b_phone');
  fields.b_phone.value = '514-555-0100';
  await ctx.submitBooking();
  assert.equal(writes[1].record.client_phone,'+15145550100');
  assert.equal(writes[1].record.client_email,'');
});

// Execute the actual submission, counter and paywall functions, with no SDK or network.
function setup({ member = false, count = 0, signedIn = false, route = 'soumission' } = {}) {
  const values = {
    'cc-vehicle': 'Toyota Corolla', 'cc-year': '2020', 'cc-km': '65000',
    'cc-name': 'Camille', 'cc-surname': 'Test', 'cc-phone': '514-555-1234',
    'cc-email': 'camille@example.test', 'cc-address': '123 rue Exemple, Montréal',
    'cc-valuation-sector': 'Laval',
    'cc-desc': 'Freins bruyants',
  };
  const elements = Object.fromEntries(Object.entries(values).map(([id, value]) => [id, { value }]));
  elements['cc-cta'] = { disabled: false, innerHTML: 'Envoyer ma demande →' };
  elements['cc-form'] = { innerHTML: 'formulaire original', scrollIntoView() {} };
  const stored = new Map([['greaz_dem_count', String(count)]]);
  const calls = { writes: [], success: [], toast: [], notifications: 0, points: 0, metrics: [] };
  let fail = false;
  let save = async () => { if (fail) throw new Error('permission-denied'); };
  const ctx = vm.createContext({
    document: { getElementById: id => elements[id] },
    GreazContact: require('../greaz-contact.js'), GreazRequests: require('../greaz-requests.js'),
    GreazVehicles: require('../greaz-vehicles.js'), selectedProfileVehicle: () => null,
    localStorage: { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) },
    console: { error() {} },
    _ccProblem: 'Freins', clientUser: signedIn ? { uid: 'test-user' } : null, greazRoute: () => route,
    clientData: { membre: member, address: values['cc-address'] },
    firebase: { firestore: { FieldValue: { serverTimestamp: () => 'test-timestamp' } } },
    db: { collection: name => {
      if (name === 'clients') return { doc: () => ({ update: async data => { calls.profileUpdate = data; } }) };
      assert.equal(name, 'leads');
      return {
        add: async data => { calls.writes.push(data); await save(); },
        where: () => ({ get: async () => ({ size: count }) }),
      };
    } },
    refreshMemberStatus: async () => {}, isMember: () => member,
    getReferralCode: () => '', GREAZ_PRICE: '14,99 $',
    ccShowSuccess: (...args) => calls.success.push(args),
    clearLegacyRequestDraft() {},
    captureClientSession: () => ({ user: signedIn ? { uid: 'test-user' } : null }),
    isClientSession: () => true,
    ccToast: message => calls.toast.push(message),
    greazMeasure: (...args) => calls.metrics.push(args),
    notifierNouvelleDemandeClient: () => { calls.notifications++; },
    notifyAdminsPush: () => { calls.notifications++; },
    awardPoints: async () => { calls.points++; },
  });
  ctx.window = ctx;
  const sectorHelper = html.match(/^function legacyValuationSectorOnly\(\).*$/m)[0];
  vm.runInContext(sectorHelper + '\n' + addressHelper + html.slice(start, end), ctx);
  return { ctx, calls, elements, values, stored, setFailure: value => { fail = value; }, setSave: fn => { save = fn; } };
}

test('a signed-in legacy valuation uses the sector and preserves the street address on the profile', async () => {
  const app = setup({ signedIn:true, member:true, route:'evaluation' });
  await app.ctx.ccSubmit();
  assert.equal(app.calls.writes[0].address, 'Laval');
  assert.equal(app.calls.profileUpdate, undefined);
  assert.equal(app.ctx.clientData.address, '123 rue Exemple, Montréal');
});

test('the legacy submission remembers a service address only after saving the request', async () => {
  const app = setup({ signedIn:true, member:true });
  app.elements['cc-address'].value = '45 rue du Test, Laval';
  app.setFailure(true);
  await app.ctx.ccSubmit();
  assert.equal(app.calls.profileUpdate, undefined);
  app.setFailure(false);
  await app.ctx.ccSubmit();
  assert.equal(app.calls.profileUpdate.last_service_address, '45 rue du Test, Laval');
  assert.equal(app.ctx.clientData.last_service_address, '45 rue du Test, Laval');
  assert.equal(app.ctx.clientData.address, '123 rue Exemple, Montréal');
});

for (const scenario of [
  { name: 'first free request', count: 0 },
  { name: 'subsequent non-member request', count: 1 },
  { name: 'member request', count: 2, member: true, signedIn: true },
]) {
  test(`failed save preserves input and permits retry: ${scenario.name}`, async () => {
    const app = setup(scenario);
    const label = app.elements['cc-cta'].innerHTML;
    app.setFailure(true);
    await app.ctx.ccSubmit();
    assert.equal(app.calls.success.length, 0);
    assert.equal(app.elements['cc-form'].innerHTML, 'formulaire original');
    assert.equal(app.stored.get('greaz_dem_count'), String(scenario.count));
    assert.equal(app.calls.notifications, 0);
    assert.equal(app.calls.points, 0);
    assert.equal(app.calls.metrics.filter(row => row[1] === 'record_saved').length, 0);
    assert.equal(app.calls.metrics.filter(row => row[1] === 'record_failed').length, 1);
    assert.equal(app.elements['cc-cta'].disabled, false);
    assert.equal(app.elements['cc-cta'].innerHTML, label);
    assert.match(app.calls.toast[0], /n’a pas pu être enregistrée/);
    for (const [id, value] of Object.entries(app.values)) assert.equal(app.elements[id].value, value);

    app.setFailure(false);
    await app.ctx.ccSubmit();
    assert.equal(app.calls.writes.length, 2);
    assert.equal(app.calls.metrics.filter(row => row[1] === 'record_saved').length, 1);
    assert.equal(app.elements['cc-cta'].disabled, true);
    if (!scenario.member && scenario.count > 0) {
      assert.equal(app.calls.success.length, 0);
      assert.equal(app.calls.writes[1].status, 'attente_abonnement');
      assert.match(app.elements['cc-form'].innerHTML, /Ta demande est en attente d’abonnement/);
      assert.match(app.elements['cc-form'].innerHTML, /camille@example.test/);
    } else {
      assert.equal(app.calls.writes[1].status, 'nouveau');
      assert.equal(app.calls.success.length, 1);
      assert.match(app.calls.success[0][0], /^GZ-\d{5}$/);
      assert.equal(app.calls.success[0][1], app.values['cc-address']);
      assert.equal(app.calls.success[0][2], !scenario.member);
      assert.equal(app.calls.writes[1].is_first_free, !scenario.member);
    }
    assert.equal(app.stored.get('greaz_dem_count'), String(scenario.signedIn ? scenario.count : scenario.count + 1));
    assert.equal(app.calls.points, 0);
  });
}

test('a pending submission cannot be sent twice', async () => {
  const app = setup();
  let release;
  app.setSave(() => new Promise(resolve => { release = resolve; }));
  const first = app.ctx.ccSubmit();
  await app.ctx.ccSubmit();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.calls.writes.length, 1);
  release();
  await first;
  assert.equal(app.calls.success.length, 1);
  assert.equal(app.stored.get('greaz_dem_count'), '1');
});

test('preparation failure restores the form without writing', async () => {
  const app = setup();
  app.ctx.refreshMemberStatus = async () => { throw new Error('offline'); };
  await app.ctx.ccSubmit();
  assert.equal(app.calls.writes.length, 0);
  assert.equal(app.elements['cc-cta'].disabled, false);
  assert.equal(app.calls.success.length, 0);
  assert.equal(app.stored.get('greaz_dem_count'), '0');
});

for (const asynchronous of [false, true]) {
  test(`notification failure does not undo a saved request (async=${asynchronous})`, async () => {
    const app = setup();
    const fail = () => {
      if (asynchronous) return Promise.reject(new Error('notification unavailable'));
      throw new Error('notification unavailable');
    };
    app.ctx.notifierNouvelleDemandeClient = fail;
    app.ctx.notifyAdminsPush = fail;
    await app.ctx.ccSubmit();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(app.calls.writes.length, 1);
    assert.equal(app.calls.success.length, 1);
    assert.equal(app.calls.toast.length, 0);
    assert.equal(app.stored.get('greaz_dem_count'), '1');
  });
}
