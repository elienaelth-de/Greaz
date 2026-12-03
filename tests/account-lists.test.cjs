const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

const html = readFileSync(require.resolve('../index.html'), 'utf8');
const source = (start,end) => html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));

function element() {
  return {
    children:[], attributes:{}, value:'', isConnected:true,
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
  const content = new Map(['acc-demandes','acc-rdvs','acc-history','dashboard-requests','dashboard-bookings','exp-list','exp-totals'].map(id => [id,element()]));
  const queries = [];
  const context = {
    document:{ createElement:element, getElementById:id => content.get(id) },
    GreazCivilDate:{ today:() => '2026-12-03' }, GreazEnvironment:{ local:true },
    GreazDashboard:{ upcomingBookings:(local,linked) => local.concat(linked) },
    captureClientSession:() => ({ user:{ uid:'owner' } }), isClientSession:() => true, clientData:{},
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
  runInNewContext(source('async function firestorePage(', 'function requestProgressCard(') +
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
  context.accountFirestorePage = async () => { legacyReads++; return { docs:[], next:null }; };
  const pending = context.loadClientDemandes();
  const [rows,controls] = content.get('acc-demandes').children;
  assert.match(controls.children[0].textContent,/Chargement/);
  await pending;
  assert.equal(content.get('dashboard-requests').textContent,'—');
  assert.doesNotMatch(rows.innerHTML,/Aucune demande/);
  assert.match(controls.children[0].textContent,/Impossible/);
  failed = false;
  await controls.children.find(child => child.textContent === 'Réessayer').onclick();
  assert.equal(legacyReads,1);
  assert.equal(content.get('dashboard-requests').textContent,'1');
  assert.equal(rows.children[0].textContent,'GZ-test');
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
