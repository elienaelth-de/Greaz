const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const { createServer } = require('../scripts/dev-server.cjs');

test('the directory proxy sends one bounded page per cursor and can resolve an unloaded garage', async t => {
  const garages = Array.from({length:185},(_,i) => ({id:'garage-'+i,city:i%2 ? 'Laval' : 'Québec'}));
  const calls = [];
  const server = createServer({readDirectory:async (collection,options) => {
    assert.equal(collection,'mechanics_public');
    if(!options) return garages;
    calls.push(options);
    const start = Number(options.after || 0);
    const end = start + options.size;
    return {records:garages.slice(start,end),next:end < garages.length ? String(end) : null};
  }});
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:'+server.address().port;
  let path = '/__live/garages?size=60';
  const found = [];
  while(path){
    const response = await fetch(origin+path);
    const page = await response.json();
    assert.ok(page.records.length <= 60);
    found.push(...page.records.filter(garage => garage.city === 'Laval'));
    if(calls.length === 1) assert.equal(page.records.length,60);
    path = page.next ? '/__live/garages?size=60&after='+page.next : null;
    assert.ok(calls.length <= 4);
  }
  assert.equal(calls.length,4);
  assert.equal(found.length,92);
  assert.equal((await (await fetch(origin+'/__live/garages/garage-183')).json()).id,'garage-183');
  assert.equal((await fetch(origin+'/__live/garages?size=101')).status,400);
});

test('bounded document listeners start once, unsubscribe, and ignore stale data after a switch', () => {
  const source = readFileSync('index.html','utf8');
  const listeners = [];
  const alerts = [];
  const refreshes = [];
  const stale = [];
  let currentSession = 1;
  const scope = vm.createContext({
    GreazCivilDate: require('../greaz-civil-date.js'),
    GreazEnvironment:{local:true},
    clientUser:{uid:'a'},
    captureClientSession:() => ({ epoch:currentSession, user:scope.clientUser }),
    isClientSession:session => session.epoch === currentSession,
    refreshVisibleAccountReads:kind => refreshes.push(kind),
    markAccountSectionStale:kind => stale.push(kind),
    bumpClientNotif:(title,detail) => alerts.push([title,detail]),
    db:{collection(name){
      const bounds = [];
      return {
        where(field,op,value){ bounds.push([field,op,value]); return this; },
        orderBy(field,dir){ bounds.push([field,dir]); return this; },
        limit(size){ bounds.push(size); return this; },
        onSnapshot(options,send,fail){ assert.equal(options.includeMetadataChanges,true); const watch = {name,bounds,send,fail,stops:0}; listeners.push(watch); return () => watch.stops++; }
      };
    }}
  });
  vm.runInContext(source.slice(source.indexOf('var _clientRdvUnsub'),source.indexOf('function renderChatMsgs('))
    + source.slice(source.indexOf('function missingActivityIndex('),source.indexOf('function accountActivitySources(')),scope);
  scope.watchClientRdvBadge();
  scope.watchClientHistoryBadge();
  scope.watchClientHistoryBadge();
  assert.equal(listeners.length,2);
  const [appointments,history] = listeners;
  assert.equal(appointments.bounds.at(-1),40);
  assert.equal(history.bounds.at(-1),20);
  const change = (id, value, type = 'added') => ({type,doc:{id,data:() => value}});
  const snap = (...changes) => ({docs:changes.map(change => change.doc),docChanges:() => changes});
  const timestamp = n => ({toMillis:() => n});
  appointments.send(snap(change('r',{status:'en_attente',date:'2099-01-01'})));
  history.send(snap(change('old',{created_at:timestamp(5)})));
  assert.equal(alerts.length,0);
  appointments.send(snap(change('r',{status:'confirme',date:'2099-01-01'},'modified')));
  history.send(snap(change('older',{created_at:timestamp(4)}),change('new',{created_at:timestamp(6)})));
  assert.equal(alerts.length,2);
  assert.deepEqual(refreshes,['appointments','requests','history']);
  appointments.send({ ...snap(change('r',{status:'en_attente'},'modified')), metadata:{ fromCache:true } });
  history.send({ ...snap(change('draft',{created_at:timestamp(7)})), metadata:{ hasPendingWrites:true } });
  assert.deepEqual(refreshes,['appointments','requests','history']);
  assert.deepEqual(stale,['appointments']);
  appointments.send(snap());
  assert.deepEqual(refreshes,['appointments','requests','history','appointments','requests']);
  scope.stopClientRdvWatch();
  scope.stopClientHistoryWatch();
  currentSession++;
  scope.clientUser = {uid:'b'};
  scope.watchClientHistoryBadge();
  assert.deepEqual(listeners.map(listener => listener.stops),[1,1,0]);
  assert.deepEqual(listeners[2].bounds[0],['client_uid','==','b']);
  history.send(snap(change('late',{created_at:timestamp(9)})));
  assert.equal(alerts.length,2);
});
