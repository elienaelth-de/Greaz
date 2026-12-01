'use strict';

const { createLocalStore } = require('./local-store.cjs');
const { toClientSummary } = require('../contracts/requests-v1.cjs');

function renderLocalAdmin(source) {
  const replacements = [
    ['<div class="login-sub">Accès administrateur</div>', '<div class="login-sub">Accès administrateur · Mode local</div>'],
    ['<div class="tabs" id="tabsScroll">', '<div class="tabs" id="tabsScroll">\n    <button type="button" class="tab" id="tab-local-requests" onclick="switchTab(\'local-requests\'); loadLocalQuotes()">Soumissions locales</button>'],
    ['<!-- CLIENTS -->', `<section class="panel" id="panel-local-requests" aria-labelledby="local-quotes-title">
      <div class="toolbar">
        <h2 id="local-quotes-title">Soumissions locales</h2>
        <button class="tool-btn" onclick="loadLocalQuotes()">Rafraîchir</button>
      </div>
      <p id="local-quotes-status" role="status"></p>
      <div id="local-quotes-list" style="display:grid;gap:12px;margin-top:12px"></div>
    </section>
    <!-- CLIENTS -->`],
    [/firebase\.initializeApp\(\{[\s\S]*?\n\}\);/, 'firebase.initializeApp({});'],
    [/(<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@emailjs\/browser[^>]*><\/script>)/, '$1\n<script src="/admin/greaz-local-admin.js"></script>'],
    [/<link rel="manifest"[^>]*>/, '']
  ];
  let html = source;
  for (const [target, replacement] of replacements) {
    if (html.search(target) < 0) throw new Error('Unsupported admin panel source');
    html = html.replace(target, replacement);
  }
  return html.replace(/https:\/\/[\w.-]+\.supabase\.co\/functions\/v1\/([\w-]+)/g, '/__test/services/$1')
    .replace("if('serviceWorker' in navigator){\n  var _swRefreshingDash", "if(false){\n  var _swRefreshingDash");
}

async function localQuotes(req, res) {
  const reply = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return reply(405, { error: 'METHOD_NOT_ALLOWED' });
  }
  if (req.headers['sec-fetch-site'] === 'cross-site' || (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`)) {
    return reply(403, { error: 'ORIGIN_REJECTED' });
  }
  const authorization = req.headers.authorization;
  if (!authorization || authorization.length > 8192 || !/^Bearer \S+$/.test(authorization)) return reply(401, { error: 'AUTH_REQUIRED' });
  try {
    const { auth, db } = createLocalStore();
    const user = await auth.verifyIdToken(authorization.slice(7), true).catch(() => null);
    if (!user) return reply(401, { error: 'AUTH_REQUIRED' });
    if (user.greaz_local_admin !== true || !(await db.collection('admins').doc(user.uid).get()).exists) {
      return reply(403, { error: 'ADMIN_REQUIRED' });
    }
    const snapshot = await db.collection('requests_v1').orderBy('created_at', 'desc').limit(50).get();
    const outbox = snapshot.empty ? [] : await db.getAll(...snapshot.docs.map(doc => db.collection('request_outbox').doc(doc.id)));
    const jobs = new Map(outbox.map(doc => [doc.id, doc.data()?.admin_notification?.state]));
    return reply(200, { requests: snapshot.docs.map(doc => {
      const record = doc.data();
      const summary = toClientSummary(record);
      return {
        reference: summary.public_reference,
        status: summary.label,
        entry: record.entry.point,
        price_check: record.entry.price_check,
        customer: record.customer.first_name,
        contact: record.customer.contact,
        location: record.location.sector.value,
        address: record.location.service_address,
        need: record.need.description || record.need.category,
        referral: record.entry.referral_code,
        notification: jobs.get(doc.id) ?? null
      };
    }) });
  } catch (error) {
    console.error('Local admin:', error.message);
    return reply(503, { error: 'LOCAL_ADMIN_UNAVAILABLE' });
  }
}

module.exports = { localQuotes, renderLocalAdmin };
