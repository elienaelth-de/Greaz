'use strict';
const { randomBytes, createHmac, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { ServiceError, createRequestService } = require('./request-service.cjs');
const { toClientSummary } = require('../contracts/requests-v1.cjs');

function loadLocalSecret() {
  const file = path.join(__dirname, '../tmp/greaz-request-service.key');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try { fs.writeFileSync(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  const secret = fs.readFileSync(file, 'utf8');
  if (!/^[a-f0-9]{64}$/.test(secret)) throw new Error('Invalid local session key');
  return secret;
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let bytes = 0, chunks = [], rejected = false;
    req.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > 16384) {
        if (!rejected) reject(new ServiceError('PAYLOAD_TOO_LARGE', 413));
        rejected = true; chunks = []; return;
      }
      if (!rejected) chunks.push(chunk);
    });
    req.on('end', () => {
      if (rejected) return;
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new ServiceError('INVALID_JSON', 400)); }
    });
    req.on('error', () => reject(new ServiceError('REQUEST_INTERRUPTED', 400)));
  });
}
function createRequestApi({ service, verifyToken, listOwnRequests, secret, now = Date.now, onSaved }) {
  const sign = text => createHmac('sha256', secret).update(text).digest('hex');
  let budget = { window: -1, count: 0 };
  function session(req) {
    const value = (req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith('greaz_test_session='))?.split('=')[1];
    if (!value) return null;
    const parts = value.split('.');
    if (parts.length !== 3 || !/^[a-f0-9]{64}$/.test(parts[0]) || !/^\d{13}$/.test(parts[1]) || !/^[a-f0-9]{64}$/.test(parts[2])) return null;
    const expected = sign(parts[0] + '.' + parts[1]);
    if (!timingSafeEqual(Buffer.from(expected), Buffer.from(parts[2])) || Number(parts[1]) < now()) return null;
    return parts[0];
  }
  async function authenticatedUid(authorization) {
    if (!authorization || authorization.length > 8192 || !/^Bearer \S+$/.test(authorization)) throw new ServiceError('AUTH_REQUIRED', 401);
    const identity = await verifyToken(authorization.slice(7)).catch(() => null);
    if (!identity?.uid) throw new ServiceError('AUTH_REQUIRED', 401);
    return identity.uid;
  }
  return async (req, res) => {
    const reply = (status, body) => {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body));
    };
    try {
      const host = req.headers.host || '';
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) throw new ServiceError('ORIGIN_REJECTED', 403);
      if (req.headers['sec-fetch-site'] === 'cross-site' || (req.headers.origin && req.headers.origin !== 'http://' + host)) throw new ServiceError('ORIGIN_REJECTED', 403);
      const window = Math.floor(now() / 60000);
      if (budget.window !== window) budget = { window, count: 0 };
      if (++budget.count > 120) throw new ServiceError('RATE_LIMITED', 429);
      if (req.url === '/__test/request-session' && req.method === 'GET') {
        if (!session(req)) {
          const value = randomBytes(32).toString('hex') + '.' + String(now() + 8 * 3600000);
          res.setHeader('Set-Cookie', `greaz_test_session=${value}.${sign(value)}; HttpOnly; SameSite=Strict; Path=/__test/; Max-Age=28800`);
        }
        reply(200, { ready: true, environment: 'local' }); return;
      }
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname === '/__test/requests/mine' && req.method === 'GET') {
        const uid = await authenticatedUid(req.headers.authorization);
        const after = url.searchParams.get('after');
        const mode = url.searchParams.get('kind');
        const pageSize = url.searchParams.get('size');
        if ((after && !/^[\w-]{1,180}$/.test(after)) || (mode && mode !== 'appointments') ||
            (pageSize !== null && !/^(?:[1-9]|1\d|20)$/.test(pageSize))) throw new ServiceError('FIELD_INVALID', 400);
        return reply(200, await listOwnRequests(uid, { after, appointments:mode === 'appointments', size:pageSize === null ? 20 : Number(pageSize) }));
      }
      const requestPath = /^\/__test\/requests\/(status|manage|booking)\/([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.exec(req.url);
      if (requestPath) {
        const [, action, id] = requestPath;
        const read = req.method === 'GET';
        if (!read && !(req.method === 'PATCH' && action === 'booking') && !(action === 'manage' && ['PATCH', 'DELETE'].includes(req.method))) {
          throw new ServiceError('METHOD_NOT_ALLOWED', 405);
        }
        if (!read && req.headers.origin !== 'http://' + host) throw new ServiceError('ORIGIN_REJECTED', 403);
        if (!read && !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')) throw new ServiceError('JSON_REQUIRED', 415);
        const uid = req.headers.authorization === undefined ? null : await authenticatedUid(req.headers.authorization);
        if (action === 'booking' && !uid) throw new ServiceError('AUTH_REQUIRED', 401);
        const guest = uid ? null : session(req);
        if (!uid && !guest) throw new ServiceError('SESSION_REQUIRED', 428);
        const actor = { uid, scope: service.scopeFor(uid ? 'uid' : 'guest', uid || guest) };
        if (action === 'status') return reply(200, { request: await service.status(id, actor) });
        if (action === 'booking') return reply(200, read ? await service.bookingDetails(id, actor)
          : { request: await service.book(id, actor, await readBody(req)) });
        return reply(200, await service.manage(id, actor, req.method, read ? null : await readBody(req)));
      }
      const claiming = req.url === '/__test/requests/claim';
      if ((!claiming && req.url !== '/__test/requests') || req.method !== 'POST') throw new ServiceError('METHOD_NOT_ALLOWED', 405);
      if (req.headers.origin !== 'http://' + host) throw new ServiceError('ORIGIN_REJECTED', 403);
      if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')) throw new ServiceError('JSON_REQUIRED', 415);
      if (Number(req.headers['content-length']) > 16384) { req.resume(); throw new ServiceError('PAYLOAD_TOO_LARGE', 413); }
      let actor;
      const authorization = req.headers.authorization;
      if (claiming) {
        const uid = await authenticatedUid(authorization);
        const { request } = await service.claim(await readBody(req), uid);
        return reply(200, { request });
      }
      if (authorization !== undefined) {
        const uid = await authenticatedUid(authorization);
        actor = { uid, scope: service.scopeFor('uid', uid) };
      } else {
        const guest = session(req);
        if (!guest) throw new ServiceError('SESSION_REQUIRED', 428);
        actor = { uid: null, scope: service.scopeFor('guest', guest) };
      }
      const result = await service.submit(await readBody(req), actor);
      reply(result.replayed ? 200 : 201, { request: result.request, claim: result.claim });
      if (onSaved) void Promise.resolve().then(() => onSaved(result.request.request_id)).catch(() => {});
    } catch (error) {
      const known = error instanceof ServiceError;
      if (error.code === 'RATE_LIMITED') res.setHeader('Retry-After', '60');
      reply(known ? error.status : 503, { error: { code: known ? error.code : 'SERVICE_UNAVAILABLE', ...(known && error.field ? { field: error.field } : {}) } });
    }
  };
}
function createLocalRequestApi({
  store = require('./local-store.cjs').createLocalStore(), secret = loadLocalSecret(), now = Date.now, readProfessional, notificationTransport
} = {}) {
  const service = createRequestService({ store, secret, now, readProfessional });
  async function listOwnRequests(uid, { after, appointments, size = 20 }) {
    const collection = store.db.collection('requests_v1');
    let base = collection.where('ownership.client_uid', '==', uid);
    if (appointments) base = base.where('appointment.state', 'in', ['requested','pending','confirmed','completed','cancelled','failed']);
    let query = base.orderBy('created_at', 'desc');
    if (after) {
      const cursor = await collection.doc(after).get();
      if (cursor.data()?.ownership?.client_uid !== uid) throw new ServiceError('FIELD_INVALID', 400);
      query = query.startAfter(cursor);
    }
    const docs = await query.limit(size + 1).get();
    const page = docs.docs.slice(0, size);
    const records = page.map(doc => doc.data()).filter(record => !record.deleted_at);
    try { await service.settleListedRewards(uid, records); }
    catch (error) { console.error('Local reward reconciliation failed:', error.code || error.name); }
    return {
      requests:records.map(record => ({ ...toClientSummary(record), created_at: record.created_at, need: record.need,
        vehicle_label: [record.vehicle?.year, record.vehicle?.make, record.vehicle?.model].filter(Boolean).join(' ') })),
      next:docs.size > size ? page.at(-1).id : null
    };
  }
  const delivery = require('./delivery-service.cjs').createDeliveryService(store,{ now, transport:notificationTransport });
  return createRequestApi({ service, verifyToken: store.verifyToken, listOwnRequests, secret, now,
    onSaved:delivery.dispatch });
}
module.exports = { createRequestApi, createLocalRequestApi, loadLocalSecret, readBody };
