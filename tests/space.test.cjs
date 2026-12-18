'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const D = require('../greaz-dashboard.js');
const V = require('../greaz-vehicles.js');
const { fixture } = require('../scripts/seed-dashboard.cjs');
const { memoryStore } = require('./helpers/memory-request-store.cjs');
const { processAdminRequest } = require('../server/admin-request-workflow.cjs');
const { bookingReward } = require('../server/reward-ledger.cjs');

for(const electric of [false,true]) test('dashboard data '+(electric ? 'electric' : 'gasoline'),() => {
  const { profile,receipts } = fixture(electric);
  const v = profile.vehicles[0];
  const rows = receipts.map(([date,title,category,total,km]) => ({ id:date,date,title,category,total,km,vehicle_id:v.vehicle_id,scheduled_service:km%10000 === 0 }));
  const summary = D.expenses([...rows,rows.at(-1)],'2026-01-01','2026-12-31');
  assert.equal(summary.total,electric ? 18000 : 78500);
  assert.equal(summary.categories.get('pneus'),electric ? 18000 : 24000);
  assert.equal(D.valuation(v.valuations,12).delta,electric ? -441000 : -270000);
  assert.equal(D.valuation(v.valuations,3).delta,electric ? 48500 : -60000);
  const plan = D.maintenance(v,rows,'2026-12-17');
  assert.equal(plan.remaining,electric ? 3587 : 5750);
  assert.equal(plan.tasks.some(t => /huile/.test(t)),!electric);
  assert.equal(D.maintenance({...v,km:'140000'},rows,'2026-12-17').status,'En retard');
  assert.equal(D.energySlides(profile.demo_energy,v.fuel)[0].unit,electric ? 'kWh' : 'L');
  assert.deepEqual(fixture(electric).profile,profile);
});

test('no data, winter-rated tires, plug-in hybrid, expired and grandfathered fleets',() => {
  assert.equal(D.expenses([],'','').total,0);
  assert.deepEqual(D.energySlides({}),[]);
  assert.deepEqual(D.valuation([],6).points,[]);
  const v = { ...fixture(false).profile.vehicles[0], fuel:'Hybride rechargeable',tires:'winter-rated',km_recorded_on:'2024-01-01' };
  assert.ok(!D.maintenance(v,[],'2026-10-01').tasks.some(t => t.includes('saisonnier')));
  const profile = { vehicles:[v,{...v,vehicle_id:'second'}],vehicle_plan:{limit:3,expires_ms:200} };
  assert.equal(V.vehicleLimit(profile,100),3);
  assert.equal(V.vehicleLimit(profile,201),1);
  assert.equal(profile.vehicles.length,2);
  assert.equal(V.vehicleLimit({vehicles:[]}),1);
});

test('eligible booking credits once and reverses once through the workflow',async () => {
  const store = memoryStore();
  const uid = 'member', id = 'booking', actor = {uid:'staff'};
  const date = '2026-12-17T14:00:00Z';
  store.seed('clients/'+uid,{points:45});
  store.seed('requests_v1/'+id,{ request_id:id,ownership:{client_uid:uid},operations:{assigned_uid:actor.uid},
    workflow:{stage:'processing'},eligibility:{decision:'allowed',basis:'member'},appointment:{state:'pending',details:{date:'2026-12-20'}} });
  const event = state => store.run(tx => bookingReward(tx,uid,id,state,true,date));
  await event('pending');
  assert.equal(store.get('clients/'+uid).points,45);
  await processAdminRequest(store,id,actor,{action:'confirm_appointment',revision:0},date);
  await Promise.all([event('confirmed'),event('confirmed')]);
  assert.equal(store.get('clients/'+uid).points,55);
  await processAdminRequest(store,id,actor,{action:'cancel_appointment',revision:1},date);
  await event('cancelled');
  await event('confirmed');
  assert.equal(store.get('clients/'+uid).points,45);
  assert.deepEqual(store.entries('reward_entries/').map(([,e]) => e.points),[10,-10]);
});
