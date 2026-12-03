const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createContext, runInContext } = require('node:vm');

const html = readFileSync(require.resolve('../index.html'), 'utf8');
const helpers = html.slice(html.indexOf('function safeWebUrl('), html.indexOf('function closeReceiptCapture('));
const source = (start,end) => html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));

function textNode(tag){
  const fields = new Map();
  return {
    tag, children:[], attributes:{}, isConnected:true,
    querySelector(selector){
      if(!fields.has(selector)) fields.set(selector,textNode(selector));
      return fields.get(selector);
    },
    append(...nodes){ this.children.push(...nodes); },
    replaceChildren(...nodes){ this.children = nodes; },
    setAttribute(name,value){ this.attributes[name] = value; }
  };
}

test('web URLs accept usable receipt links and exclude unsupported schemes and credentials', () => {
  const context = createContext({ URL, document: { baseURI: 'https://greaz.example/' } });
  runInContext(helpers, context);
  assert.equal(context.safeWebUrl('https://storage.example/facture.pdf?x=1&y=2'), 'https://storage.example/facture.pdf?x=1&y=2');
  assert.equal(context.safeWebUrl('/facture.jpg'), 'https://greaz.example/facture.jpg');
  for (const value of [null, '', 'javascript:void(0)', 'data:text/plain,test', 'file:///tmp/reçu.pdf', 'https://test:pass@greaz.example/']) {
    assert.equal(context.safeWebUrl(value), '');
  }
});

test('garage and review fields render harmless angle brackets as text', async () => {
  const marker = 'Atelier <fictif> & amis';
  const element = textNode('drawer');
  const reviews = textNode('reviews');
  const context = createContext({
    URL, Date, document: { baseURI: 'https://greaz.example/', createElement:textNode,
      getElementById: id => id.startsWith('reviews-list-') ? reviews : element },
    allPros: [{ id: 'garage', name: marker, city: marker, bio: marker, services: marker, vehicle_types: marker, rayon:marker }],
    CERT: {}, DAYS: [], initials: () => '<A', hasSchedule: () => true, parseSchedule: () => ({}),
    parsePricing: () => [{ service: marker, price: marker }],
    GreazAccess: { open() {} }, loadFullRating() {}, loadHeroStats() {},
    db: { collection: () => ({ where: () => ({ orderBy() {} }) }) },
    firestorePage: async () => ({ docs: [{ data: () => ({ author_name:marker, comment:marker,
      rating:'4', created_at:{ toDate:() => new Date('2026-12-03T12:00:00Z') } }) }] })
  });
  runInContext(helpers + source('function professionalCertification(', 'function parsePricing(') +
    source('function professionalTags(', 'function clusterIconContent(') +
    source('function openProfile(', '/* Remplit la note') + source('function renderReview(', 'function openBooking('), context);
  context.openProfile('garage');
  assert.match(element.innerHTML, /profile-bio">Atelier &lt;fictif&gt; &amp; amis/);
  assert.match(element.innerHTML, /Rayon Atelier &lt;fictif&gt; &amp; amis/);
  assert.doesNotMatch(element.innerHTML, /<fictif>/);
  await new Promise(setImmediate);
  assert.equal(reviews.children.length,1);
  const [review] = reviews.children;
  assert.doesNotMatch(review.innerHTML, /Atelier/);
  assert.equal(review.querySelector('.review-author').textContent,marker);
  assert.equal(review.querySelector('.review-text').textContent,marker);
  assert.equal(review.querySelector('.review-stars').textContent,'★★★★☆');
  assert.equal(review.querySelector('.review-date').hidden,false);
});

test('the map cluster uses a text node for stored city labels', () => {
  const context = createContext({ document:{ createElement:textNode } });
  runInContext(source('function clusterIconContent(', 'function switchView('),context);
  const group = cities => ({
    getAllChildMarkers:() => cities.map(_city => ({ _city })),
    getChildCount:() => cities.length
  });
  const cluster = context.clusterIconContent(group(['constructor','<fictif>','<fictif>','<fictif>','Laval','Laval']));
  assert.equal(cluster.children[0].tag,'span');
  assert.equal(cluster.children[0].textContent,'<fictif>');
  assert.equal(cluster.children[0].innerHTML,undefined);
  assert.equal(cluster.children[1].textContent,'6');
  assert.equal(context.clusterIconContent(group(['Québec','Québec'])).children.length,1);
});

test('professional schedules only use the configured weekdays', () => {
  const context = createContext({ DAYS:['Lundi','Mardi'] });
  runInContext(source('function parseSchedule(', 'function initials('),context);
  const schedule = context.parseSchedule('Lundi:Matin|Fictif:Soir|constructor:Soir');
  assert.deepEqual(Object.keys(schedule),['Lundi','Mardi']);
  assert.equal(schedule.Lundi.matin,true);
  assert.equal(schedule.Mardi.soir,false);
  assert.equal(Object.hasOwn(schedule.constructor,'soir'),false);
});

test('legacy transfer confirmation keeps the stored reference in a function, with visible text', async () => {
  const container = textNode('transfers');
  const id = 'dossier "d’été"';
  const invoked = [];
  const button = textNode('button');
  const names = [textNode('b'),textNode('b')];
  button.querySelectorAll = () => names;
  const context = createContext({
    clientUser:{ uid:'owner' }, GreazEnvironment:{ local:false },
    captureClientSession:() => ({ user:{ uid:'owner' } }), isClientSession:() => true,
    document:{ getElementById:() => container, createElement:() => button },
    db:{ collection:() => ({ where(){ return this; }, get:async () => ({
      docs:[{ id, data:() => ({ claimed_by_name:'Alex <fictif>', vehicle_label:'Auto & amis' }) }]
    }) }) },
    confirmVehicleTransfer:ref => invoked.push(ref)
  });
  runInContext(source('async function checkPendingTransferConfirmations(', 'async function confirmVehicleTransfer('),context);
  await context.checkPendingTransferConfirmations();
  assert.equal(container.children[0],button);
  assert.equal(names[0].textContent,'Alex <fictif>');
  assert.equal(names[1].textContent,'Auto & amis');
  assert.doesNotMatch(button.innerHTML,/fictif|onclick/);
  button.onclick();
  assert.deepEqual(invoked,[id]);
});

test('maintenance headlines escape stored text and station directions accept bounded numeric coordinates', () => {
  const context = createContext({ URL });
  runInContext(helpers + source('function topAlertHtml(', 'function renderTopAlertFromKm(') +
    source('function tickerCardFlat(', '/* ── Slideshow des stations'),context);
  const html = context.topAlertHtml('🗓️','soon','Entretien <fictif>','Atelier & amis');
  assert.match(html,/Entretien &lt;fictif&gt;/);
  assert.match(html,/Atelier &amp; amis/);
  assert.equal(context.stationDirectionsUrl(91,-71),'');
  assert.equal(context.stationDirectionsUrl('46.8',-71),'');
  assert.equal(context.stationDirectionsUrl(46.8,Infinity),'');
  const directions = context.stationDirectionsUrl(46.8,-71.2);
  assert.equal(new URL(directions).searchParams.get('destination'),'46.8,-71.2');
  const card = context.tickerCardFlat('⛽','Station <fictif>',1.5,'$/L','Québec & Lévis','Exemple',directions);
  assert.match(card,/^<a class="ticker-row" href="https:\/\/www.google.com\/maps\/dir\//);
  assert.match(card,/rel="noopener noreferrer"/);
  assert.match(card,/Station &lt;fictif&gt;/);
  assert.doesNotMatch(card,/onclick=/);
});
