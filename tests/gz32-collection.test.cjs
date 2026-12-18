const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { profileReady } = require('../greaz-contact.js');
const GreazVehicles = require('../greaz-vehicles.js');

const html = readFileSync('index.html','utf8');
const extract = (first,last) => html.slice(html.indexOf(first),html.indexOf(last,html.indexOf(first)));

test('profile readiness uses only a first name and one service contact', () => {
  assert.equal(profileReady({ prenom:'Camille',email:'camille@example.test' }),true);
  assert.equal(profileReady({ prenom:'Camille',phone:'514-555-0123' }),true);
  assert.equal(profileReady({ prenom:'Camille',phone:'1',birthdate:'1990-01-01',insurer:'Intact',insurer_since:'5 ans' }),false);
  assert.equal(profileReady({ prenom:' ',email:'camille@example.test' }),false);
});

test('optional check-ins require a saved vehicle and respect earlier explicit preferences', () => {
  const context = vm.createContext({ GreazVehicles });
  vm.runInContext(extract('function checkinEnabled(','function chkSel('),context);
  const vehicle = { vehicle_id:'vehicle-test',make:'Toyota',model:'Corolla' };
  context.clientData = { vehicles:[vehicle] };
  assert.equal(context.isCheckinDue(),false);
  context.clientData = { vehicles:[vehicle],checkin_frequency:2 };
  assert.equal(context.isCheckinDue(),true);
  context.clientData = { vehicles:[vehicle],checkin_frequency:2,checkin_enabled:false };
  assert.equal(context.isCheckinDue(),false);
  const now = Date.now();
  context.Date = {now:()=>now};
  const day = 86400000;
  for(const months of [1,2,3]){
    context.clientData = { vehicles:[vehicle],checkin_enabled:true,checkin_frequency:months,
      checkin_last_answered:now-months*30*day+1 };
    assert.equal(context.isCheckinDue(),false);
    context.clientData.checkin_last_answered--;
    assert.equal(context.isCheckinDue(),true);
    context.clientData.checkin_snooze_until = now+1;
    assert.equal(context.isCheckinDue(),false);
    context.clientData.checkin_snooze_until = now;
    assert.equal(context.isCheckinDue(),true);
  }
  context.clientData = { vehicles:[],checkin_enabled:true };
  assert.equal(context.isCheckinDue(),false);
});

test('a vehicle estimate interpolates only within the mileage covered by comparable records', () => {
  const interpolate = vm.runInNewContext(extract('function vehValueInterpolate(','function renderVehicleValueCard(')+'vehValueInterpolate');
  const points = [{ km:50000,price:20000 },{ km:100000,price:15000 }];
  assert.equal(interpolate(points,49999),null);
  assert.equal(interpolate(points,75000),17500);
  assert.equal(interpolate(points,100000),15000);
  assert.equal(interpolate(points,100001),null);
});

test('ordinary bookings and leads do not copy sensitive fields from the profile', () => {
  for(const section of [
    extract('async function submitBooking(','function openDrawer('),
    extract('async function submitClient(','function openDirectReview(')
  ]){
    assert.ok(section.includes('GreazRequests.addLegacyRecord'));
    assert.doesNotMatch(section,/client_birthdate|client_insurer|vehicle_financed/);
  }
  assert.match(html,/<details class="cc-partner-code">/);
});
