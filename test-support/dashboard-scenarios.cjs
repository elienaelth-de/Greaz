'use strict';
const { fixture } = require('../scripts/seed-dashboard.cjs');

// Return a fresh model on each call so tests can mutate it independently.
function scenario(name){
  const data = fixture(false);
  const { profile } = data;
  const car = profile.vehicles[0];
  data.history = data.receipts.map(([date,title,category,cost,km]) =>
    ({ date,title,category,cost,km,vehicle_id:car.vehicle_id }));
  switch(name){
    case 'empty': profile.vehicles = []; data.receipts = []; data.history = []; break;
    case 'no-invoices': data.receipts = []; break;
    case 'no-service': data.history = []; break;
    case 'stale': car.km_recorded_on = '2024-01-01'; break;
    case 'no-value': delete car.valuations; break;
    case 'expired': profile.vehicle_plan.expires_ms = 0; profile.membership = {state:'expired',active:false}; break;
    case 'multi':
    case 'downgraded':
      profile.vehicles.push(fixture(true).profile.vehicles[0]);
      if(name === 'multi') Object.assign(profile.vehicle_plan,{name:'Démo Famille',limit:3});
      break;
    case 'plug-in':
      Object.assign(car,{fuel:'Hybride rechargeable',model:'RAV4 Prime'});
      profile.demo_energy.stations.push(...fixture(true).profile.demo_energy.stations);
      break;
    case 'all-weather': car.tires = 'winter-rated'; break;
    case 'all-season': car.tires = 'all-season'; break;
    case 'no-energy': profile.demo_energy = null; break;
    case 'reversed':
      data.booking = {status:'annule',id:'greaz-demo-gasoline-annule'};
      break;
    default: throw new Error('Unknown dashboard scenario');
  }
  return data;
}
module.exports = { scenario };
