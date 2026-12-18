'use strict';

const { today } = require('../greaz-civil-date.js');

const { createHash, randomInt, randomUUID } = require('node:crypto');
const { FieldPath, FieldValue } = require('firebase-admin/firestore');
const { find, hasId, label, vehicleLimit } = require('../greaz-vehicles.js');
const { ServiceError } = require('./request-service.cjs');
const { readBody } = require('./local-request-api.cjs');

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const validCode = /^[A-HJ-NP-Z2-9]{16}$/;
const validId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const ttl = 24 * 60 * 60 * 1000;
const digest = (...values) => createHash('sha256').update(JSON.stringify(values)).digest('hex');
const unavailable = () => new ServiceError('TRANSFER_UNAVAILABLE', 404);
const conflict = code => new ServiceError(code, 409);
const serviceTitles = new Map(Object.entries({
  vidange:'Changement d’huile', freins_av:'Freins avant', freins_ar:'Freins arrière', freins_full:'Freins aux quatre roues',
  pneus_pose:'Pose et équilibrage des pneus', pneus_achat:'Remplacement des pneus', batterie:'Batterie',
  demarreur:'Démarreur', alternateur:'Alternateur', climatisation:'Climatisation', suspension:'Suspension',
  echappement:'Échappement', courroie:'Courroie de distribution', transmission:'Transmission', moteur:'Moteur',
  diagnostic:'Diagnostic électronique', inspection:'Inspection', antirouille:'Traitement antirouille',
  pare_brise:'Pare-brise', amortisseurs:'Amortisseurs', radiateur:'Radiateur', bougies:'Bougies d’allumage'
}));

function vehicleDetails(vehicle) {
  const details = {};
  for (const key of ['make', 'model', 'fuel', 'color']) {
    const value = vehicle[key];
    if (typeof value === 'string' && value.trim() && value.length <= 100) details[key] = value.trim();
  }
  if (/^\d{4}$/.test(String(vehicle.year ?? ''))) details.year = String(vehicle.year);
  if (/^\d{1,7}$/.test(String(vehicle.km ?? ''))) details.km = String(vehicle.km);
  if (typeof vehicle.vin === 'string' && /^[A-HJ-NPR-Z0-9]{17}$/i.test(vehicle.vin)) details.vin = vehicle.vin.toUpperCase();
  return details;
}
function historyDetails(record) {
  if (typeof record.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.date) || record.date > today()) return null;
  const service_type = serviceTitles.has(record.service_type) ? record.service_type : '';
  return { date: record.date, service_type, title: serviceTitles.get(service_type) || 'Entretien enregistré' };
}

function createVehicleTransferService(db, { now = Date.now, pageSize = 50 } = {}) {
  const transfers = db.collection('vehicle_transfer_sessions');
  const clients = db.collection('clients');
  const codes = db.collection('vehicle_transfer_codes');
  const slots = db.collection('vehicle_transfer_slots');
  const attempts = db.collection('vehicle_transfer_attempts');
  const history = db.collection('service_history');
  const slot = (uid, id) => slots.doc(digest(uid, id));
  function status(record) {
    return ['pending', 'claimed'].includes(record.state) && record.expires_at <= now() ? 'expired' : record.state;
  }
  function view(id, record, uid) {
    const own = record.seller_uid === uid;
    const state = status(record);
    return { id, role: own ? 'seller' : 'buyer', state, vehicle: record.vehicle_label, expires_at: record.expires_at,
      count: record.copied || 0,
      ...(own && state === 'pending' ? { code: record.code } : {}) };
  }
  function historyPage(record, after) {
    let query = history.where('client_uid', '==', record.seller_uid).where('vehicle_id', '==', record.vehicle_id).orderBy(FieldPath.documentId());
    if (after) query = query.startAfter(after);
    return query.limit(pageSize + 1);
  }
  function findOwned(profile, id) { return find(profile.data()?.vehicles, id); }

  async function create(uid, vehicleId) {
    if (!hasId({vehicle_id: vehicleId})) throw new ServiceError('INVALID_TRANSFER', 422);
    const ref = transfers.doc(randomUUID());
    const activeRef = slot(uid, vehicleId);
    const code = Array.from({length: 16}, () => alphabet[randomInt(alphabet.length)]).join('');
    return db.runTransaction(async tx => {
      const [profile, active] = await tx.getAll(clients.doc(uid), activeRef);
      const vehicle = findOwned(profile, vehicleId);
      if (!vehicle) throw unavailable();
      if (active.exists) {
        const existing = await tx.get(transfers.doc(active.data().id));
        if (existing.exists && ['pending', 'claimed', 'transferring'].includes(status(existing.data()))) {
          return view(existing.id, existing.data(), uid);
        }
      }
      const instant = now();
      const record = { seller_uid: uid, buyer_uid: null, vehicle_id: vehicleId, vehicle_label: label(vehicleDetails(vehicle)),
        code, state: 'pending', created_at: instant, expires_at: instant + ttl };
      tx.create(ref, record);
      tx.create(codes.doc(digest(code)), { id: ref.id });
      tx.set(activeRef, { id: ref.id });
      return view(ref.id, record, uid);
    });
  }

  async function claim(uid, code, email) {
    const key = typeof code === 'string' ? code.trim().toUpperCase().replace(/[- ]/g, '') : '';
    const counts = attempts.doc(digest(uid));
    const result = await db.runTransaction(async tx => {
      const counter = await tx.get(counts);
      const window = Math.floor(now() / (15 * 60 * 1000));
      const count = counter.get('window') === window ? counter.get('count') : 0;
      if (count >= 8) throw new ServiceError('TRANSFER_RATE_LIMIT', 429);
      const lookup = validCode.test(key) ? await tx.get(codes.doc(digest(key))) : null;
      const ref = lookup?.exists ? transfers.doc(lookup.get('id')) : null;
      const record = ref ? (await tx.get(ref)).data() : null;
      const state = record && status(record);
      if (record?.buyer_uid === uid && ['claimed', 'transferring', 'completed'].includes(state)) return view(ref.id, record, uid);
      const buyer = record?.seller_uid !== uid && state === 'pending' ? await tx.get(clients.doc(uid)) : null;
      tx.set(counts, { window, count: count + 1 });
      if (!buyer?.exists) return null;
      if ((buyer.data().vehicles || []).some(vehicle => vehicle.vehicle_id === record.vehicle_id)) return null;
      const profile = buyer.data();
      const name = [profile.prenom, profile.nom].filter(value => typeof value === 'string' && value.trim())
        .map(value => value.trim().slice(0, 80)).join(' ');
      const address = typeof email === 'string' ? /^([^@])[^@]*@([^@])[^@]*$/.exec(email) : null;
      const changes = { state: 'claimed', buyer_uid: uid, expires_at: now() + ttl,
        buyer_name: name || null, buyer_contact: address ? address[1] + '***@' + address[2] + '***' : null };
      tx.update(ref, changes);
      return view(ref.id, { ...record, ...changes }, uid);
    });
    if (!result) throw unavailable();
    return result;
  }

  async function preview(uid, id, after) {
    const snapshot = await transfers.doc(id).get();
    const record = snapshot.data();
    if (record?.seller_uid !== uid || status(record) !== 'claimed') throw unavailable();
    const [profile, page] = await Promise.all([clients.doc(uid).get(), historyPage(record, after).get()]);
    const vehicle = findOwned(profile, record.vehicle_id);
    if (!vehicle) throw unavailable();
    const rows = page.docs.slice(0, pageSize);
    return { buyer: { name: record.buyer_name || null, contact: record.buyer_contact || null },
      vehicle: vehicleDetails(vehicle), history: rows.map(row => historyDetails(row.data())).filter(Boolean),
      next: page.docs.length > pageSize ? rows.at(-1).id : null };
  }

  async function cancel(uid, id) {
    const ref = transfers.doc(id);
    return db.runTransaction(async tx => {
      const record = (await tx.get(ref)).data();
      if (record?.seller_uid !== uid) throw unavailable();
      if (record.state === 'cancelled') return view(id, record, uid);
      if (!['pending', 'claimed'].includes(status(record))) throw conflict('TRANSFER_CLOSED');
      const changes = { state: 'cancelled' };
      tx.update(ref, changes);
      return view(id, { ...record, ...changes }, uid);
    });
  }

  async function confirm(uid, id) {
    const ref = transfers.doc(id);
    return db.runTransaction(async tx => {
      const record = (await tx.get(ref)).data();
      if (record?.seller_uid !== uid) throw unavailable();
      const state = status(record);
      if (['transferring', 'completed'].includes(state)) return view(id, record, uid);
      if (state !== 'claimed') throw conflict('TRANSFER_CLOSED');
      const sellerRef = clients.doc(uid);
      const buyerRef = clients.doc(record.buyer_uid);
      const buyerSlot = slot(record.buyer_uid, record.vehicle_id);
      const sellerSlot = slot(uid, record.vehicle_id);
      const [seller, buyer, active] = await tx.getAll(sellerRef, buyerRef, sellerSlot);
      const vehicle = findOwned(seller, record.vehicle_id);
      if (!vehicle || active.get('id') !== id || !buyer.exists) throw conflict('TRANSFER_OWNERSHIP_CHANGED');
      const buyerVehicles = buyer.data().vehicles || [];
      if (buyerVehicles.length >= vehicleLimit(buyer.data())) throw conflict('VEHICLE_LIMIT');
      if (buyerVehicles.some(item => item.vehicle_id === record.vehicle_id)) throw conflict('TRANSFER_OWNERSHIP_CHANGED');
      const details = vehicleDetails(vehicle);
      const changes = { state: 'transferring', vehicle_label: label(details), copied: 0, cursor: null };
      tx.update(sellerRef, { vehicles: seller.data().vehicles.filter(item => item.vehicle_id !== record.vehicle_id) });
      tx.update(buyerRef, { vehicles: [...buyerVehicles, { ...details, vehicle_id: record.vehicle_id }] });
      tx.set(buyerSlot, { id });
      tx.update(ref, { ...changes, confirmed_at: FieldValue.serverTimestamp() });
      return view(id, { ...record, ...changes }, uid);
    });
  }

  async function resume(uid, id) {
    const ref = transfers.doc(id);
    return db.runTransaction(async tx => {
      const record = (await tx.get(ref)).data();
      if (!record || ![record.seller_uid, record.buyer_uid].includes(uid)) throw unavailable();
      if (record.state === 'completed') return view(id, record, uid);
      if (record.state !== 'transferring') throw conflict('TRANSFER_CLOSED');
      const page = await tx.get(historyPage(record, record.cursor));
      const rows = page.docs.slice(0, pageSize);
      let copied = record.copied;
      for (const row of rows) {
        // Only rows already created when the seller confirmed can follow the vehicle.
        if (row.createTime > record.confirmed_at) continue;
        const details = historyDetails(row.data());
        if (!details) continue;
        tx.create(history.doc(), {
          ...details, source: 'vehicle_transfer', client_uid: record.buyer_uid, vehicle_id: record.vehicle_id,
          vehicle_label: record.vehicle_label, created_at: FieldValue.serverTimestamp()
        });
        copied++;
      }
      const complete = page.docs.length <= pageSize;
      const changes = { copied, cursor: rows.at(-1)?.id || record.cursor, state: complete ? 'completed' : 'transferring' };
      tx.update(ref, changes);
      if (complete) tx.delete(slot(record.buyer_uid, record.vehicle_id));
      return view(id, { ...record, ...changes }, uid);
    });
  }

  async function list(uid) {
    const sides = await Promise.all(['seller_uid', 'buyer_uid'].map(field => transfers.where(field, '==', uid).orderBy('created_at', 'desc').limit(20).get()));
    return sides.flatMap(side => side.docs).sort((a,b) => b.get('created_at') - a.get('created_at')).map(doc => view(doc.id, doc.data(), uid));
  }
  return { create, claim, preview, cancel, confirm, resume, list };
}

function createVehicleTransferApi(store) {
  const service = createVehicleTransferService(store.db);
  return async (req, res) => {
    const reply = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
    try {
      const origin = 'http://' + req.headers.host;
      if (req.headers['sec-fetch-site'] === 'cross-site' || (req.headers.origin && req.headers.origin !== origin)) throw new ServiceError('ORIGIN_REJECTED', 403);
      const authorization = req.headers.authorization;
      if (!authorization || authorization.length > 8192 || !/^Bearer \S+$/.test(authorization)) throw new ServiceError('AUTH_REQUIRED', 401);
      const actor = await store.verifyToken(authorization.slice(7)).catch(() => null);
      if (!actor?.uid) throw new ServiceError('AUTH_REQUIRED', 401);
      if (req.method === 'GET') {
        const params = new URL(req.url, origin).searchParams;
        const id = params.get('preview'), after = params.get('after');
        if ((id && !validId.test(id)) || (after && (!id || after.length > 1500 || after.includes('/')))) throw new ServiceError('INVALID_TRANSFER', 422);
        return reply(200, id ? await service.preview(actor.uid, id, after) : { transfers: await service.list(actor.uid) });
      }
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        throw new ServiceError('METHOD_NOT_ALLOWED', 405);
      }
      if (req.headers.origin !== origin) throw new ServiceError('ORIGIN_REJECTED', 403);
      if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')) throw new ServiceError('JSON_REQUIRED', 415);
      const body = await readBody(req);
      const key = { create: 'vehicle_id', claim: 'code', cancel: 'id', confirm: 'id', resume: 'id' }[body?.action];
      if (!key || typeof key !== 'string' || Object.keys(body).length !== 2 || typeof body[key] !== 'string' ||
          (key === 'id' && !validId.test(body[key]))) throw new ServiceError('INVALID_TRANSFER', 422);
      const result = body.action === 'claim' ? await service.claim(actor.uid, body.code, actor.email)
        : await service[body.action](actor.uid, body[key]);
      return reply(200, result);
    } catch (error) {
      return reply(error instanceof ServiceError ? error.status : 503, { error: error instanceof ServiceError ? error.code : 'TRANSFER_TEMPORARY_FAILURE' });
    }
  };
}

module.exports = { createVehicleTransferService, createVehicleTransferApi };
