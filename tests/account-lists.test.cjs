const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

const html = readFileSync(require.resolve('../index.html'), 'utf8');
const source = (start,end) => html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));

function element() {
  return {
    children:[], attributes:{}, dataset:{}, value:'', isConnected:true,
    get textContent() { return this.text || ''; },
    set textContent(text) { this.replaceChildren(); this.text = text; this.markup = ''; },
    get innerHTML() { return this.markup || ''; },
    set innerHTML(markup) { this.replaceChildren(); this.markup = markup; this.text = ''; },
    append(...children) { children.forEach(child => { child.parent = this; child.isConnected = true; }); this.children.push(...children); },
    replaceChildren(...children) { this.children.forEach(child => { child.isConnected = false; }); this.children = []; this.text = ''; this.markup = ''; this.append(...children); },
    setAttribute(key,value) { this.attributes[key] = value; },
    removeAttribute(key) { delete this.attributes[key]; },
    insertAdjacentHTML(where,markup) { this.markup = this.innerHTML + markup; },
    querySelector(selector) {
      return this.children.find(child => child.selector === selector) ||
        (this.innerHTML.includes('class="' + selector.slice(1) + '"') ? this.addChild(selector) : null);
    },
    addChild(selector) { const child = element(); child.selector = selector; this.append(child); return child; }
  };
}

function app(options = {}) {
  const content = new Map(['acc-demandes','acc-rdvs','acc-history','dashboard-requests','dashboard-bookings','exp-list','exp-totals']
    .map(id => [id,Object.assign(element(),{ id })]));
  for(const [key,label] of [['requests','Demandes'],['bookings','Rendez-vous à venir']]){
    content.set('account-count-'+key,Object.assign(element(),{ dataset:{ label }, parentElement:element() }));
  }
  const queries = [];
  const context = {
    document:{ createElement:element, getElementById:id => content.get(id) },
    GreazCivilDate:{ today:() => '2026-12-03' }, GreazEnvironment:{ local:true },
    GreazDashboard:require('../greaz-dashboard.js'),
    GreazRequestProgress:require('../greaz-request-progress.js'),
    captureClientSession:() => ({ user:{ uid:'owner' } }), isClientSession:() => true, clientData:{},
    requestDetailId:() => null,
    requestDisplay:request => ({ title:request.public_reference, description:'' }),
    requestProgressCard:title => Object.assign(element(),{ textContent:title }),
    renderTopAlertFromDate() {},
    renderExpenseTabs() {},
    db:{ collection(name){
      function query(filters = []){
        return {
          name, filters, where:(key,op,value) => query([...filters,[key,op,value]]),
          orderBy:() => query(filters), limit:() => query(filters),
          get:async opts => { queries.push({ name, filters, opts }); return { docs:[] }; }
        };
      }
      return query();
    } },
    ...options
  };
  runInNewContext(source('function setAccountTabCount(', 'function updateAccountNavigation(') +
    source('async function firestorePage(', 'function requestProgressCard(') +
    source('function loadClientDemandes(', 'function renderLoyaltyBalance(') +
    source('function loadClientRdvs(', 'function updateDashboardNextBooking(') +
    source('function expenseQuery(', 'function renderExpenseTotals('),context);
  return { context, content, queries };
}

const permissionDenied = () => Object.assign(new Error('Forbidden'), { code:'permission-denied' });

test('server-backed reads reject offline data instead of accepting an empty cache', async () => {
  const { context } = app();
  const query = { limit: () => ({ get: async options => {
    if(options?.source === 'server') throw new Error('Network unavailable');
    return { docs:[] };
  } }) };
  assert.deepEqual(Array.from((await context.firestorePage(query)).docs),[]);
  await assert.rejects(context.accountFirestorePage(query), /Network unavailable/);
});

test('requests keep the valid source and retry only the source that failed', async () => {
  let failed = true;
  let legacyReads = 0;
  const { context,content } = app({
    GreazClaim:{ requestPage:async () => {
      if(failed) throw permissionDenied();
      return { requests:[{ public_reference:'GZ-test' }], next:null };
    } }
  });
  context.accountFirestorePage = async query => { if(query.name === 'leads') legacyReads++; return { docs:[], next:null }; };
  const pending = context.loadClientDemandes();
  const [rows,controls] = content.get('acc-demandes').children;
  assert.match(controls.children[0].textContent,/Chargement/);
  await pending;
  assert.equal(content.get('dashboard-requests').textContent,'—');
  assert.equal(content.get('account-count-requests').hidden,true);
  assert.doesNotMatch(rows.innerHTML,/Aucune demande/);
  assert.match(controls.children[0].textContent,/Impossible/);
  failed = false;
  await controls.children.find(child => child.textContent === 'Réessayer').onclick();
  assert.equal(legacyReads,1);
  assert.equal(content.get('dashboard-requests').textContent,'1');
  assert.equal(content.get('account-count-requests').textContent,'1');
  assert.equal(content.get('account-count-requests').parentElement.attributes['aria-label'],'Demandes · 1');
  assert.equal(rows.children[0].textContent,'GZ-test');
});

test('hosted account activity shows direct bookings when the ordered query needs an index', async () => {
  const queryLog = [];
  const { context,content } = app({
    GreazEnvironment:{local:false}, clientData:{email:'contact@example.test'},
    captureClientSession:() => ({user:{uid:'owner',email:'login@example.test'}}),
    fmtRdvDate:date=>date, appointmentSlots:{},
  });
  const booking = {date:'2026-12-12',created_at:'2026-12-04',status:'en_attente',mechanic_name:'Garage Test'};
  context.accountFirestorePage = async ({ name,filters }) => {
    queryLog.push({name,filters});
    if(name === 'leads') return {docs:[],next:null};
    assert.deepEqual(filters[0],['client_email','==','login@example.test']);
    if(queryLog.filter(query => query.name === 'appointments').length % 2 === 1){
      throw Object.assign(new Error('The query requires an index.'),{code:'failed-precondition'});
    }
    assert.equal(filters.length,1);
    return {docs:[{id:'appointment',data:()=>booking}],next:null};
  };
  for(const id of ['acc-demandes','acc-rdvs']) content.get(id).dataset.preview = '';
  await context.loadClientDemandes();
  const recent = content.get('acc-demandes').children[0].children[0].children[0].children[0];
  assert.equal(recent.href,'#mes-rendez-vous');
  assert.equal(recent.children.at(-2).textContent,'Rendez-vous · Garage Test');
  await context.loadClientRdvs();
  const upcoming = content.get('acc-rdvs').children[0].children[0].children[0].children[0];
  assert.equal(upcoming.children.at(-2).textContent,'Garage Test');
  assert.equal(content.get('dashboard-bookings').textContent,'1');
});

test('appointments show the empty state only after all sources respond successfully', async () => {
  let failed = true;
  const { context,content } = app({
    GreazClaim:{ requestPage:async () => ({ requests:[], next:null }) }
  });
  context.accountFirestorePage = async ({ filters }) => {
    if(failed && filters.some(([key, op]) => key === 'date' && op === '>=')) throw permissionDenied();
    return { docs:[], next:null };
  };
  await context.loadClientRdvs();
  const [rows,controls] = content.get('acc-rdvs').children;
  assert.equal(content.get('dashboard-bookings').textContent,'—');
  assert.doesNotMatch(rows.innerHTML,/Aucun rendez-vous/);
  failed = false;
  await controls.children.find(child => child.textContent === 'Réessayer').onclick();
  assert.match(rows.innerHTML,/Aucun rendez-vous/);
  assert.equal(content.get('dashboard-bookings').textContent,'0');
  assert.equal(content.get('account-count-bookings').hidden,false);
  assert.equal(content.get('account-count-bookings').textContent,'0');
});

test('navigation indicates lower bounds without claiming a complete count', () => {
  const { context,content } = app();
  context.accountReadCount(content.get('dashboard-requests'),20,true);
  const badge = content.get('account-count-requests');
  assert.equal(badge.textContent,'≥20');
  assert.equal(badge.parentElement.attributes['aria-label'],'Demandes · au moins 20');
});

test('the dashboard shows at most three requests and the dedicated page can load the next batch', async () => {
  const reads = [];
  const requests = Array.from({ length:6 },(_,i) => ({
    state:'received', created_at:'2026-12-0'+(i+1), public_reference:'GZ-'+(i+1)
  })).reverse();
  const { context,content } = app({
    GreazClaim:{ requestPage:async (user,options) => {
      reads.push(options);
      return options.after ? { requests:[requests.at(-1)], next:null }
        : { requests:requests.slice(0,5), next:'cursor' };
    } }
  });
  const surface = content.get('acc-demandes');
  surface.dataset.preview = '';
  await context.loadClientDemandes();
  let [rows,controls] = surface.children;
  assert.equal(rows.children[0].children.length,3);
  const first = rows.children[0].children[0].children[0];
  assert.equal(first.dataset.state,'received');
  assert.equal(first.children[0].className,'request-symbol');
  assert.match(first.children[0].innerHTML,/<svg/);
  assert.equal(first.children.at(-2).textContent,'GZ-6');
  assert.equal(first.children.at(-1).textContent,'Demande reçue');
  assert.equal(context.requestPreviewItem({record:{need:{category:'engine'}},title:'Moteur',summary:{state:'processing'}}).symbol,'engine');
  assert.equal(controls.children.length,0);
  delete surface.dataset.preview;
  await context.loadClientDemandes();
  [rows,controls] = surface.children;
  assert.equal(rows.children.length,5);
  await controls.children.find(child => child.textContent === 'Afficher plus de demandes').onclick();
  assert.equal(rows.children.length,6);
  assert.deepEqual(reads.map(read => [read.size,read.after]),[[20,null],[8,null],[8,'cursor']]);
  requests[5] = {...requests[5],public_reference:'GZ-updated'};
  await surface.refreshStructured();
  await surface.refreshStructured();
  assert.equal(rows.children.length,6);
  assert.equal(rows.children.at(-1).textContent,'GZ-updated');
});

test('history keeps a successful date section when the other section fails', async () => {
  let fail = true;
  const { context,content } = app();
  context.accountFirestorePage = async ({ filters }) => {
    if(fail && filters.some(([,op,value]) => op === '>=' && value === '2026-12-03')) throw permissionDenied();
    return { docs:[], next:null };
  };
  await context.loadClientServiceHistory();
  const history = content.get('acc-history').children[0].querySelector('.history-pages');
  const upcoming = history.children[0].querySelector('.history-rows');
  const previous = history.children[1].querySelector('.history-rows');
  assert.match(upcoming.children[0].textContent,/Impossible/);
  assert.match(previous.textContent,/Aucun entretien/);
  fail = false;
  await upcoming.children.find(child => child.textContent === 'Réessayer').onclick();
  assert.match(upcoming.textContent,/Aucun entretien/);
});

test('an unavailable expense list never publishes a zero total and can be retried', async () => {
  let fail = true;
  const totals = [];
  const { context,content } = app({
    _expState:{ year:'2026', month:'all', vehicleId:'', category:'all' }, _clientExpenses:[],
    renderExpenseList() {}, renderExpenseTabs() {},
    renderExpenseTotals:list => totals.push(list.length)
  });
  context.accountFirestorePage = async () => {
    if(fail) throw new Error('Offline');
    return { docs:[], next:null };
  };
  await context.loadClientExpenses();
  assert.deepEqual(totals,[]);
  assert.match(content.get('exp-totals').children[0].children[0].textContent,/indisponibles/);
  assert.match(content.get('exp-list').children[0].textContent,/Impossible/);
  fail = false;
  await content.get('exp-list').children.find(child => child.textContent === 'Réessayer').onclick();
  assert.deepEqual(totals,[0]);
});

test('structured refresh updates dashboard cards and reminder without rereading legacy lists',async () => {
  let state='pending', editing=false, current=true;
  const reminders=[];
  const {context,content,queries}=app({
    isClientSession:()=>current,
    updateDashboardNextBooking:(_,booking)=>reminders.push(booking?.state),
    GreazClaim:{ requestPage:async (_,options)=>({requests:[options.appointments
      ? {appointment_state:state,appointment_details:{date:'2026-12-22',garage:'Garage',time:'10:00'}}
      : {public_reference:'GZ-test',state:state==='pending'?'received':'processing'}],next:null}) }
  });
  content.set('dashboard-next-booking',element());
  const requests=content.get('acc-demandes'), appointments=content.get('acc-rdvs');
  requests.dataset.preview=appointments.dataset.preview='';
  await context.loadClientDemandes();
  await context.loadClientRdvs();
  const reads=queries.length;
  const row=surface=>surface.children[0].children[0].children[0].children[0];
  const original=row(requests);
  await requests.refreshStructured();
  assert.equal(row(requests),original);
  state='confirmed';
  await requests.refreshStructured();
  assert.equal(row(requests).dataset.state,'processing');
  appointments.querySelector=()=>editing ? {} : null;
  editing=true;
  await appointments.refreshStructured();
  assert.equal(reminders.at(-1),'pending');
  editing=false;
  await appointments.refreshStructured();
  assert.equal(reminders.at(-1),'confirmed');
  assert.equal(row(appointments).dataset.state,'confirmed');
  state='cancelled';
  await appointments.refreshStructured();
  assert.equal(reminders.at(-1),undefined);
  current=false;
  state='confirmed';
  await appointments.refreshStructured();
  assert.equal(reminders.at(-1),undefined);
  assert.equal(queries.length,reads);
});
