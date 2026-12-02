'use strict';

const { createLocalStore } = require('./local-store.cjs');
const { customerDisplayName, toClientSummary } = require('../contracts/requests-v1.cjs');
const { availableActions, processAdminRequest } = require('./admin-request-workflow.cjs');
const { readBody } = require('./local-request-api.cjs');
const { ServiceError } = require('./request-service.cjs');

function renderLocalAdmin(source) {
  const replacements = [
    ['<div class="login-sub">Accès administrateur</div>', '<div class="login-sub">Accès administrateur · Mode local</div>'],
    ['<div class="tabs" id="tabsScroll">', '<div class="tabs" id="tabsScroll">\n    <button type="button" class="tab" id="tab-local-requests" onclick="switchTab(\'local-requests\'); loadLocalQuotes()">Soumissions locales</button>'],
    ['</head>', `<style>
      #panel-local-requests .quote-group{margin-top:20px}
      #panel-local-requests .quote-group h3{margin:0 0 8px;font-size:16px}
      #panel-local-requests .quote-card{background:#fff;border:1px solid #dfe5ef;border-radius:14px;padding:16px;margin-bottom:10px;overflow-wrap:anywhere}
      #panel-local-requests .quote-card h4{margin:0 0 10px;font-size:16px}
      #panel-local-requests .quote-card p{margin:4px 0;white-space:pre-wrap}
      #panel-local-requests details{margin-top:12px;padding-top:10px;border-top:1px solid #dfe5ef}
      #panel-local-requests summary{cursor:pointer;color:#254bb2;font-weight:700}
      #panel-local-requests form{display:grid;gap:12px;margin-top:10px;max-width:700px}
      #panel-local-requests fieldset{border:0;padding:0;margin:0;min-width:0;display:grid;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr))}
      #panel-local-requests fieldset[hidden]{display:none}
      #panel-local-requests label{display:grid;gap:4px;font-weight:600}
      #panel-local-requests input,#panel-local-requests select,#panel-local-requests textarea{width:100%;min-height:40px;padding:8px;border:1px solid #9ba9bf;border-radius:7px;background:#fff;color:#14203a;font:inherit}
      #panel-local-requests form button{justify-self:start;min-height:40px}
      #panel-local-requests .quote-message-field{grid-column:1/-1}
      @media(max-width:520px){#panel-local-requests fieldset{grid-template-columns:1fr}}
    </style></head>`],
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
    [/function onDossierVehPhotoSelected\(input\)\{[\s\S]*?(?=function removeDossierVehPhoto\()/,
      'function onDossierVehPhotoSelected(input){ return saveLocalVehiclePhoto(input); }\n'],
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
  const reply = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return reply(405, { error: 'METHOD_NOT_ALLOWED' });
  }
  if (req.headers['sec-fetch-site'] === 'cross-site' || (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`)) {
    return reply(403, { error: 'ORIGIN_REJECTED' });
  }
  if (req.method === 'POST' && req.headers.origin !== `http://${req.headers.host}`) return reply(403, { error: 'ORIGIN_REJECTED' });
  if (req.method === 'POST' && !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')) {
    return reply(415, { error: 'JSON_REQUIRED' });
  }
  const authorization = req.headers.authorization;
  if (!authorization || authorization.length > 8192 || !/^Bearer \S+$/.test(authorization)) return reply(401, { error: 'AUTH_REQUIRED' });
  try {
    const store = createLocalStore();
    const { auth, db } = store;
    const user = await auth.verifyIdToken(authorization.slice(7), true).catch(() => null);
    if (!user) return reply(401, { error: 'AUTH_REQUIRED' });
    if (user.greaz_local_admin !== true || !(await db.collection('admins').doc(user.uid).get()).exists) {
      return reply(403, { error: 'ADMIN_REQUIRED' });
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      if (typeof body?.id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(body.id)) {
        return reply(422, { error: 'VALIDATION_FAILED', field: 'id' });
      }
      await processAdminRequest(store, body.id, { uid: user.uid, name: user.name || user.email || 'Administrateur' }, body);
      return reply(200, { saved: true });
    }
    const snapshot = await db.collection('requests_v1').orderBy('created_at', 'desc').limit(50).get();
    const outbox = snapshot.empty ? [] : await db.getAll(...snapshot.docs.map(doc => db.collection('request_outbox').doc(doc.id)));
    const jobs = new Map(outbox.map(doc => [doc.id, doc.data()?.admin_notification?.state]));
    return reply(200, { requests: snapshot.docs.map(doc => ({ id: doc.id, record: doc.data() })).filter(({ record }) => !record.deleted_at).map(({ id, record }) => {
      const summary = toClientSummary(record);
      return {
        id,
        revision: record.client_revision ?? 0,
        reference: summary.public_reference,
        status: summary.label,
        state: summary.state,
        blocked: ['awaiting_membership', 'eligibility_check', 'unknown'].includes(summary.state),
        actions: availableActions(record, user.uid),
        assignee: record.operations?.assigned_name ?? null,
        entry: record.entry.point,
        service_kind: summary.service_kind,
        price_check: record.entry.price_check,
        customer: customerDisplayName(record.customer),
        contact: record.customer.contact,
        sector: record.location.sector,
        address: record.location.service_address,
        need: record.need.description || record.need.category,
        vehicle: record.vehicle,
        missing: record.workflow.missing || [],
        information_request: record.workflow.information_request,
        proposal: record.workflow.proposal,
        appointment: record.appointment,
        appointment_preference: record.appointment_preference,
        referral: record.entry.referral_code,
        notification: jobs.get(id) ?? null
      };
    }) });
  } catch (error) {
    if (error instanceof ServiceError) return reply(error.status, { error: error.code, field: error.field });
    console.error('Local admin:', error.message);
    return reply(503, { error: 'LOCAL_ADMIN_UNAVAILABLE' });
  }
}

module.exports = { localQuotes, renderLocalAdmin };
