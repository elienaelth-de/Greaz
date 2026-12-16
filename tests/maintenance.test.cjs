const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');

const html = fs.readFileSync('greaz-entretien.html', 'utf8');
const source = (start, end) => html.slice(html.indexOf(start), html.indexOf(end, html.indexOf(start)));
const projection = vm.runInNewContext(
  source('function normalizeFreq(', '// ═══════════ VALEUR MARCHANDE') +
  source('function ownershipProjection(', 'function updateOwnership(') + 'ownershipProjection'
);
const basics = {
  annualCost:1200, profile:'proprietaire', payMode:'credit', fuel:null, insurance:null, rate:null,
  price:null, down:null, years:5, paid:null, paidFrequency:'month'
};

test('unknown costs leave an estimated maintenance subtotal and no invented financing', () => {
  const result = projection(basics);
  assert.equal(result.totalMonthly, 100);
  assert.equal(result.fuelCost.month, null);
  assert.equal(result.carPaymentMonthly, null);
  assert.equal(result.ownership, null);
  assert.equal(result.monthlyPartial, true);
});

test('zero can be a known expense and a current payment does not require the purchase price', () => {
  const result = projection({ ...basics, fuel:0, fuelFrequency:'week', insurance:80, insuranceFrequency:'month', paid:200 });
  assert.equal(result.fuelCost.month, 0);
  assert.equal(result.totalMonthly, 380);
  assert.equal(result.monthlyPartial, false);
  assert.equal(result.ownership.grandTotal, 22800);
});

test('an unspecified credit rate stays unknown and a cash purchase has no recurring auto payment', () => {
  const buyer = { ...basics, profile:'acheteur', price:12000 };
  assert.equal(projection(buyer).carPaymentMonthly, null);
  assert.equal(projection({ ...buyer, rate:0 }).carPaymentMonthly, 200);
  const cash = projection({ ...buyer, payMode:'comptant' });
  assert.equal(cash.carPaymentMonthly, 0);
  assert.equal(cash.ownership.grandTotal, 18000);
  assert.equal(cash.ownership.partial, true);
});

const home = fs.readFileSync('index.html', 'utf8');
const homeSource = (start, end) => home.slice(home.indexOf(start), home.indexOf(end, home.indexOf(start)));
const { computeRealRange, priceSamplePeriod } = vm.runInNewContext(
  homeSource('function computeRealRange(', 'var priceCheckVersion') + '({ computeRealRange, priceSamplePeriod })'
);

test('price comparison dates describe the retained sample and never imply a date for missing entries', () => {
  const dated = (price, iso) => ({ price, created_at: { toMillis: () => Date.parse(iso) } });
  const now = Date.parse('2026-12-02T12:00:00Z');
  const samples = [
    ...[200, 210, 220, 230, 240, 250].map(price => dated(price, '2025-05-01T12:00:00Z')),
    dated(260, '2026-11-20T12:00:00Z'), { price:270 },
    dated(1100, '2020-01-01T12:00:00Z'),
    dated(280, '2027-01-01T12:00:00Z'),
  ];
  const range = computeRealRange(samples, now);
  assert.deepEqual({ ...range }, {
    min:220, max:260, count:9, undated:2,
    oldest:Date.parse('2025-05-01T12:00:00Z'), newest:Date.parse('2026-11-20T12:00:00Z')
  });
  assert.match(priceSamplePeriod(range), /2025.*2026.*2 prix/);
  assert.equal(computeRealRange(samples.slice(0, 7), now), null);
  assert.match(priceSamplePeriod(computeRealRange(samples.slice(0, 8).map(({ price }) => ({ price })), now)), /inconnues/);
});

test('the dashboard renders declared history separately from mileage estimates', () => {
  const vehicle = { vehicle_id:'toyota', make:'Toyota', model:'Corolla', km:9900, fuel:'Essence', last_service_date:'2026-11-30', last_service_type:['Vidange'] };
  const render = vm.runInNewContext(
    homeSource('var MAINTENANCE = [', '/* Grille "santé') +
    homeSource('function renderRecordedMaintenance(', '/* Petit badge rouge') + 'renderVehicleMaintenance',
    {
      GreazEnvironment:{ local:true }, GreazVehicles:require('../greaz-vehicles.js'),
      GreazVehicle:{ maintenanceInvite:() => '' }, escHtml:String
    }
  );
  const calendar = render(vehicle);
  assert.match(calendar, /^<details class="veh-maintenance"[^>]*><summary>.*Prochain entretien.*Corolla.*dans ~100 km.*<\/summary>/);
  assert.match(calendar, /sans inspection du véhicule/);
  assert.match(calendar, /Dernier entretien déclaré.*30 novembre 2026 · Vidange.*Repère proche/);
  assert.doesNotMatch(calendar, />OK</);
  assert.match(render({ ...vehicle, km:'9700', km_recorded_on:'2026-12-02' }), /dans ~300 km/);
  vehicle.fuel = '';
  assert.match(render(vehicle), /Carburant à préciser.*Dernier entretien déclaré.*Précise le carburant/);
  assert.equal(vehicle.last_service_date, '2026-11-30');
  const second = render({ vehicle_id:'other', make:'Hyundai', model:'Palisade' });
  assert.match(second, /Palisade.*Kilométrage à renseigner.*openVehicleMileage\('other'\)/);
  assert.doesNotMatch(second, /Corolla|30 novembre|dans ~/);
});

test('unanswered history fields produce no changes and an explicit date is saved', () => {
  const fields = new Map([
    ['h-date-unknown', { classList:{ contains:() => false } }],
    ...['h-date', 'h-q5-detail', 'h-q6-detail'].map(id => [id, { value:'' }])
  ]);
  const collect = vm.runInNewContext(
    homeSource('function collectVehicleHistoryAnswers(', 'async function saveVehicleHistoryAnswers(') + 'collectVehicleHistoryAnswers',
    { document:{ getElementById:id => fields.get(id) }, getHistChipVal:() => '', getHistChipMulti:() => [] }
  );
  assert.deepEqual({ ...collect() }, {});
  fields.get('h-date').value = '2026-11-30';
  assert.deepEqual({ ...collect() }, { last_service_date:'2026-11-30', last_service_unknown:false });
});

test('an automatic motorization is recalculated when the vehicle model changes', () => {
  const fields = { motor:{ value:'essence' }, 'motor-ic':{}, model:{ value:'Leaf ⚡' } };
  const detect = vm.runInNewContext(
    source('function autoDetectMotor(', '// ═══════════ DISTRIBUTION') + 'autoDetectMotor',
    {
      _motorManual:false, document:{ getElementById:id => fields[id] },
      MOTOR_ICONS:{ electrique:'⚡', essence:'⛽' }, EV_KEYWORDS:[], HYBRID_KEYWORDS:[], updateFuelLabel:() => {}
    }
  );
  detect();
  assert.equal(fields.motor.value, 'electrique');
  fields.model.value = 'Versa';
  detect();
  assert.equal(fields.motor.value, 'essence');
});
