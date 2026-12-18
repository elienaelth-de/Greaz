'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { updateMileage, mileageValue, mileageDateIsValid } = require('../greaz-vehicles.js');
const { persistVehicle } = require('../greaz-local-vehicle.js');

function store(profile) {
  return {
    collection: name => ({ doc: uid => `${name}/${uid}` }),
    runTransaction: operation => operation({
      get: async key => {
        assert.equal(key, 'clients/test-user');
        return { exists: true, data: () => structuredClone(profile) };
      },
      update: (key, patch) => {
        assert.equal(key, 'clients/test-user');
        Object.assign(profile, patch);
      }
    })
  };
}

test('vehicle edits use the current stable ID and preserve maintenance and admin metadata', async () => {
  const other = { vehicle_id: 'other', make: 'Honda' };
  const existing = {
    vehicle_id: 'target', make: 'Toyota', model: 'Corolla', photo_url: 'photo-fixture',
    last_service_date: '2026-08-02', last_visit_timeframe: '3 à 6 mois',
    last_service_type: ['Vidange'], mechanic_recommendation: 'Non', financed: 'Comptant'
  };
  const profile = { vehicles: [other, existing], wants_maintenance_reminders: false };
  const database = store(profile);
  await persistVehicle(database, 'test-user', 'target', { km: '78000' }, true);
  assert.deepEqual(profile.vehicles, [other, { ...existing, km: '78000' }]);
  assert.equal(profile.wants_maintenance_reminders, false);
  await assert.rejects(persistVehicle(database, 'test-user', 'removed', { km: '1' }, true), /ne figure plus dans le profil/);
  assert.equal(profile.vehicles.length, 2);
});

test('adding a vehicle with only a make and model does not add unconfirmed information', async () => {
  const profile = { vehicles: [] };
  const changes = { make: 'Toyota', model: 'Corolla' };
  await persistVehicle(store(profile), 'test-user', 'new', changes, false);
  assert.deepEqual(profile, { vehicles: [{ ...changes, vehicle_id: 'new' }] });
});

test('a dated reading only updates the selected vehicle and protects against stale edits', async () => {
  const previous = { vehicle_id:'target', km:10000, color:'Bleu', vin:'NIV-FICTIF', photo_url:'photo.test', last_service_date:'2026-08-01' };
  const other = { vehicle_id:'other', km:'76000' };
  const profile = { vehicles:[other,previous] };
  const database = store(profile);
  const today = '2026-12-03';
  const recordedOn = '2026-11-30';
  const first = await updateMileage(database,'test-user','target','10100',recordedOn,today,previous);
  assert.deepEqual(first.vehicles,[other,{ ...previous, km:'10100', km_recorded_on:recordedOn }]);
  assert.deepEqual(await updateMileage(database,'test-user','target','10100',recordedOn,today,previous),first);
  await assert.rejects(updateMileage(database,'test-user','target','10200',today,today,previous), { code:'MILEAGE_CHANGED' });
  assert.deepEqual(profile.vehicles,first.vehicles);
  assert.throws(() => updateMileage(database,'test-user','target','10.1',today,today,previous), /invalide/);
  assert.throws(() => updateMileage(database,'test-user','target','10200','2026-12-04',today,previous), /invalide/);

  await persistVehicle(database,'test-user','target',{ color:'Gris' },true);
  assert.equal(profile.vehicles[1].km_recorded_on,recordedOn);
  await persistVehicle(database,'test-user','target',{ km:'10200' },true,{}, { mileageDate:today });
  assert.equal(profile.vehicles[1].km_recorded_on,today);
});

test('kilometres accept zero and whole numbers, and dates must be valid civil days', () => {
  assert.equal(mileageValue('0'),0);
  assert.equal(mileageValue('2000000'),2000000);
  for (const value of ['', '-1', '1.5', '1e3', '2000001']) assert.equal(mileageValue(value),null);
  assert.equal(mileageDateIsValid('2024-02-29','2026-12-03'),true);
  for (const date of ['2026-02-29','2026-12-04','2026-2-28','0000-01-01']) {
    assert.equal(mileageDateIsValid(date,'2026-12-03'),false);
  }
});

test('full vehicle form preserves concurrent changes and rejects stale mileage edits',async () => {
  const {readFileSync} = require('node:fs');
  const {runInNewContext} = require('node:vm');
  const html = readFileSync(require.resolve('../index.html'),'utf8');
  const original = {vehicle_id:'target',make:'Toyota',model:'RAV4',km:'84000',color:'Bleu',plate:'ABC'};
  const profile = {vehicles:[original]};
  const nodes = {'account-body':{},'account-title':{},'veh-btn':{},'veh-err':{style:{}},'veh-usage':{dataset:{}}};
  for(const key of ['make','model','year','plate','km','color','fuel','vin']) nodes['v-'+key]={value:original[key] || ''};
  const context = {
    document:{getElementById:id=>nodes[id]},clientData:profile,db:store(profile),
    GreazVehicles:require('../greaz-vehicles.js'),GreazEnvironment:{local:false},
    GreazCivilDate:{today:()=>'2026-12-18'},wizChips:()=>'',escHtml:String,
    captureClientSession:()=>({user:{uid:'test-user'}}),isClientSession:()=>true,
    isChauffeurUsage:()=>false,renderAccount(){},renderHomeDashboard(){},updateMaintenanceAlertBadge(){},toast(){}
  };
  runInNewContext(html.slice(html.indexOf('function openVehicleForm('),html.indexOf('function profilePhotoSource(')),context);
  context.openVehicleForm('target');
  profile.vehicles=[{...original,km:'85000',plate:'DEF'}];
  nodes['v-color'].value='Gris';
  await nodes['veh-btn'].onclick();
  assert.equal(profile.vehicles[0].color,'Gris');
  assert.equal(profile.vehicles[0].km,'85000');
  assert.equal(profile.vehicles[0].plate,'DEF');
  nodes['v-km'].value='85000';
  context.openVehicleForm('target');
  profile.vehicles=[{...profile.vehicles[0],km:'86000'}];
  nodes['v-km'].value='85100';
  await nodes['veh-btn'].onclick();
  assert.match(nodes['veh-err'].textContent,/kilométrage a changé/);
  assert.equal(profile.vehicles[0].km,'86000');
});
