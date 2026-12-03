const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createContext, runInContext } = require('node:vm');

const html = readFileSync(require.resolve('../index.html'), 'utf8');
const helpers = html.slice(html.indexOf('function safeWebUrl('), html.indexOf('function closeReceiptCapture('));

test('web URLs accept usable receipt links and exclude unsupported schemes and credentials', () => {
  const context = createContext({ URL, document: { baseURI: 'https://greaz.example/' } });
  runInContext(helpers, context);
  assert.equal(context.safeWebUrl('https://storage.example/facture.pdf?x=1&y=2'), 'https://storage.example/facture.pdf?x=1&y=2');
  assert.equal(context.safeWebUrl('/facture.jpg'), 'https://greaz.example/facture.jpg');
  for (const value of [null, '', 'data:text/plain,test', 'file:///tmp/reçu.pdf', 'https://test:pass@greaz.example/']) {
    assert.equal(context.safeWebUrl(value), '');
  }
});

test('garage and review fields render harmless angle brackets as text', async () => {
  const marker = 'Atelier <fictif> & amis';
  const fields = {};
  const element = {
    querySelector(selector) { return fields[selector] ||= {}; },
    replaceChildren() { this.innerHTML = ''; },
    insertAdjacentHTML(position, value) { this.innerHTML += value; },
    isConnected: true
  };
  const reviews = { ...element };
  const context = createContext({
    URL, document: { baseURI: 'https://greaz.example/', getElementById: id => id.startsWith('reviews-list-') ? reviews : element },
    allPros: [{ id: 'garage', name: marker, city: marker, bio: marker, services: marker, vehicle_types: marker }],
    CERT: {}, DAYS: [], initials: () => '<A', hasSchedule: () => true, parseSchedule: () => ({}),
    parsePricing: () => [{ service: marker, price: marker }],
    GreazAccess: { open() {} }, loadFullRating() {}, loadHeroStats() {},
    db: { collection: () => ({ where: () => ({ orderBy() {} }) }) },
    firestorePage: async () => ({ docs: [{ data: () => ({ author_name: marker, comment: marker }) }] })
  });
  runInContext(helpers + html.slice(html.indexOf('function openProfile('), html.indexOf('/* Remplit la note')) +
    html.slice(html.indexOf('function loadFullReviews('), html.indexOf('function openBooking(')), context);
  context.openProfile('garage');
  assert.match(element.innerHTML, /profile-bio">Atelier &lt;fictif&gt; &amp; amis/);
  assert.doesNotMatch(element.innerHTML, /<fictif>/);
  await new Promise(setImmediate);
  assert.doesNotMatch(reviews.innerHTML, /<fictif>/);
  assert.match(reviews.innerHTML, /review-text">Atelier &lt;fictif&gt; &amp; amis/);
  assert.match(reviews.innerHTML, /font-size:13px;color:#171A20">Atelier &lt;fictif&gt; &amp; amis/);
});
