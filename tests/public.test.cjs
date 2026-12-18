const {test}=require('node:test');
const assert=require('node:assert/strict');
const {rate,updated,stations}=require('../greaz-energy.js');
test('public energy prices keep power, tariffs, unavailable and stale data distinct',()=>{
  assert.equal(rate({kw:50}),'50 kW');
  assert.equal(rate({kw:50,price:0.42,unit:'kWh'}),'0,42 $/kWh');
  assert.equal(rate({price:1.56,unit:'L'}),'1,56 $/L');
  assert.equal(rate({price:-2,unit:'L'}),'Prix indisponible');
  assert.match(updated('2020-01-01'),/À vérifier/);
  assert.equal(updated(null),'Date inconnue');
});
test('guest stations reject invalid locations and avoid exposing private fields',()=>{
  const place={lat:45.61,lng:-73.7,name:'Test',max_power_kw:100,private:'secret'};
  const rows=stations([place,null,{...place,lat:80},{...place,lng:NaN}],'ev');
  assert.equal(rows.length,1);
  assert.equal(rate(rows[0]),'100 kW');
  assert.ok(!('private' in rows[0]));
});
