'use strict';
const { createHmac, randomUUID, randomBytes } = require('node:crypto');
const { validateSubmission, createRecord, toClientSummary, canManageRequest } = require('../contracts/requests-v1.cjs');
const { validBookingDate } = require('./booking-policy.cjs');
const { find: findVehicle } = require('../greaz-vehicles.js');
const { prepareRewards, rewardAmounts } = require('./reward-ledger.cjs');
const { entitlementStatus } = require('./membership-state.cjs');
const POINTS_PER_REQUEST = rewardAmounts.request;

class ServiceError extends Error {
  constructor(code, status, field) { super(code); this.code = code; this.status = status; if (field) this.field = field; }
}
function vehicleIdentity(saved, submitted) {
  const text = key => typeof saved[key] === 'string' && saved[key].trim() && saved[key].trim().length <= 80
    ? saved[key].trim() : submitted[key];
  const year = Number(saved.year);
  return { ...submitted, make:text('make'), model:text('model'),
    year:Number.isInteger(year) && year >= 1900 && year <= 2100 ? year : submitted.year };
}
async function rememberServiceAddress(tx, uid, address) {
  if (!uid || !address) return;
  const path = 'clients/' + uid;
  const profile = await tx.get(path);
  if (profile && profile.last_service_address !== address) tx.update(path, { last_service_address: address });
}

function createRequestService({ store, secret, now = Date.now, scopeLimit = 5, globalLimit = 100, readProfessional = async () => null }) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('A server secret of at least 32 characters is required');
  const digest = value => createHmac('sha256', secret).update(value).digest('hex');
  const proofFor = (id, scope) => digest(`claim-proof:${id}:${scope}`);
  const claimKey = proof => `request_claims/${digest(`claim-lookup:${proof}`)}`;
  const earnsPoints = (record, uid) => Boolean(!record.deleted_at && uid && record.ownership?.client_uid === uid
    && record.eligibility?.decision === 'allowed' && record.eligibility.basis === 'member');
  const unavailable = () => new ServiceError('REQUEST_UNAVAILABLE', 404);
  async function ownedRequest(tx, id, actor) {
    const record = await tx.get(`requests_v1/${id}`);
    if (!record) throw unavailable();
    if (actor.uid) {
      if (record.ownership?.client_uid !== actor.uid) throw unavailable();
    } else {
      if (record.ownership?.link_state !== 'unclaimed' || record.ownership.client_uid || !record.submission_id) throw unavailable();
      const key = digest(`${actor.scope}:${record.submission_id}`);
      if ((await tx.get(`request_submissions/${key}`))?.request_id !== id) throw unavailable();
    }
    return record;
  }
  async function settleRewards(tx, uid, records) {
    const candidates = records.filter(record => earnsPoints(record, uid) && !record.reward);
    if (!candidates.length) return;
    const profilePath = `clients/${uid}`;
    const profile = await tx.get(profilePath);
    const pending = [];
    for (const record of candidates) {
      const path = `request_outbox/${record.request_id}`;
      const job = await tx.get(path);
      if (job?.reward?.state === 'pending') pending.push({ record, path, job });
    }
    if (!pending.length) return;
    const credits = await prepareRewards(tx, uid, profile,
      pending.map(({ record }) => ({ kind:'request', source:record.request_id })), new Date(now()).toISOString());
    credits.write();
    if (credits.points !== null) tx.update(profilePath, { points:credits.points });
    for (const { record, path, job } of pending) {
      if (!credits.awarded.has(record.request_id)) continue;
      record.reward = { points: POINTS_PER_REQUEST };
      tx.update(`requests_v1/${record.request_id}`, { reward: record.reward });
      tx.update(path, { reward: { ...job.reward, state: 'credited', points: POINTS_PER_REQUEST } });
    }
  }
  return {
    scopeFor: (kind, identity) => digest(`${kind}:${identity}`),
    async submit(body, actor) {
      let input;
      try { input = validateSubmission(body); }
      catch (error) { throw new ServiceError('VALIDATION_FAILED', 422, error.field || 'submission'); }
      if (!actor || !/^[a-f0-9]{64}$/.test(actor.scope) || (actor.uid !== null && (typeof actor.uid !== 'string' || !actor.uid || actor.uid.length > 128))) {
        throw new ServiceError('INVALID_CONTEXT', 500);
      }
      const fingerprint = digest(JSON.stringify(input));
      const key = digest(`${actor.scope}:${input.submission_id}`);
      const instant = now(), window = Math.floor(instant / 60000), date = new Date(instant).toISOString();
      const requestId = randomUUID(), reference = 'GZ-' + randomBytes(9).toString('hex').toUpperCase();
      try {
        return await store.run(async tx => {
          const prior = await tx.get(`request_submissions/${key}`);
          if (prior) {
            if (prior.fingerprint !== fingerprint) throw new ServiceError('IDEMPOTENCY_CONFLICT', 409);
            const record = await tx.get(`requests_v1/${prior.request_id}`);
            if (!record || record.deleted_at) throw unavailable();
            const claim = !actor.uid && prior.claim_expires_at
              ? { proof: proofFor(prior.request_id, actor.scope), expires_at: prior.claim_expires_at } : undefined;
            if (actor.uid) await settleRewards(tx, actor.uid, [record]);
            const response = record.ownership.client_uid === actor.uid ? toClientSummary(record) : { ...prior.response, editable: false };
            return { replayed: true, request: response, claim };
          }
          // All policy, quota and ownership reads precede every write.
          const ledger = await tx.get(`request_ledgers/${actor.scope}`);
          const entitlement = await tx.get(`request_entitlements/${actor.scope}`);
          const scopeQuota = await tx.get(`request_limits/${actor.scope}`);
          const globalQuota = await tx.get('request_limits/global');
          const scopeCount = scopeQuota?.window === window ? scopeQuota.count : 0;
          const globalCount = globalQuota?.window === window ? globalQuota.count : 0;
          if (scopeCount >= scopeLimit || globalCount >= globalLimit) throw new ServiceError('RATE_LIMITED', 429);
          if (input.appointment_preference && !validBookingDate(input.appointment_preference.date, instant)) {
            throw new ServiceError('VALIDATION_FAILED', 422, 'appointment_preference.date');
          }
          let profile;
          let vehicle = input.vehicle;
          if (input.vehicle?.vehicle_id) {
            if (!actor.uid) throw new ServiceError('VEHICLE_NOT_AUTHORIZED', 403);
            profile = await tx.get(`clients/${actor.uid}`);
            const saved = findVehicle(profile?.vehicles,input.vehicle.vehicle_id);
            if (!saved) throw new ServiceError('VEHICLE_NOT_AUTHORIZED', 403);
            vehicle = vehicleIdentity(saved,input.vehicle);
          }
          const professional = input.entry.professional_id || input.appointment_preference?.professional_id;
          if (professional) {
            const selected = await tx.get(`request_professionals/${professional}`);
            if (!selected || selected.active !== true) throw new ServiceError('PROFESSIONAL_UNAVAILABLE', 422);
          }
          // Demo-only policy. Missing authenticated entitlement is NOT treated as free.
          const ledgerValid = ledger === null || typeof ledger.free_used === 'boolean';
          const rights = entitlementStatus(entitlement, instant);
          const known = ledgerValid && (rights.verified || (!actor.uid && entitlement === null));
          const member = known && rights.active;
          const used = ledger?.free_used === true;
          const decision = !known ? 'unverified' : member || !used ? 'allowed' : 'requires_membership';
          const basis = !known ? 'unknown' : member ? 'member' : !used ? 'first_free' : 'none';
          const record = createRecord({ ...input, vehicle }, {
            request_id: requestId, public_reference: reference, client_uid: actor.uid,
            eligibility: { decision, basis, policy_version: 'demo-session-v1-not-for-production' }, now: date
          });
          if (record.appointment.state === 'requested') record.appointment.appointment_id = randomUUID();
          const eligible = earnsPoints(record, actor.uid);
          const profilePath = `clients/${actor.uid}`;
          const address = record.location.service_address;
          if (actor.uid && (eligible || address) && profile === undefined) profile = await tx.get(profilePath);
          const credits = eligible && await prepareRewards(tx, actor.uid, profile, [{ kind:'request', source:requestId }], date);
          const profileChanges = {};
          if (profile && address && profile.last_service_address !== address) profileChanges.last_service_address = address;
          if (credits) credits.write();
          if (credits && credits.points !== null) {
            profileChanges.points = credits.points;
            record.reward = { points: POINTS_PER_REQUEST };
          }
          if (Object.keys(profileChanges).length) tx.update(profilePath, profileChanges);
          const response = toClientSummary(record);
          const claim = actor.uid ? undefined : {
            proof: proofFor(requestId, actor.scope), expires_at: new Date(instant + 24 * 3600000).toISOString()
          };
          tx.create(`requests_v1/${requestId}`, record);
          tx.create(`request_public_refs/${reference}`, { request_id: requestId });
          tx.create(`request_submissions/${key}`, { fingerprint, request_id: requestId, response, created_at: date,
            ...(claim ? { claim_expires_at: claim.expires_at } : {}) });
          if (claim) tx.create(claimKey(claim.proof), { request_id: requestId, expires_at: claim.expires_at, owner_uid: null });
          tx.create(`request_outbox/${requestId}`, {
            kind:'request', public_reference:reference, request_id: requestId, created_at: date,
            admin_notification: { state: 'pending', idempotency_key: requestId + '/admin' },
            reward: { state: record.reward ? 'credited' : eligible ? 'pending' : 'not_applicable', idempotency_key: requestId + '/reward', ...record.reward }
          });
          if (known) tx.set(`request_ledgers/${actor.scope}`, { free_used: used || basis === 'first_free', updated_at: date });
          tx.set(`request_limits/${actor.scope}`, { window, count: scopeCount + 1 });
          tx.set('request_limits/global', { window, count: globalCount + 1 });
          return { replayed: false, request: response, claim };
        });
      } catch (error) {
        if (error instanceof ServiceError) throw error;
        throw new ServiceError('STORE_UNAVAILABLE', 503);
      }
    },
    async status(id, actor) {
      return store.run(async tx => {
        const record = await ownedRequest(tx, id, actor);
        if (record.deleted_at) throw unavailable();
        if (actor.uid) await settleRewards(tx, actor.uid, [record]);
        return toClientSummary(record, { detail: Boolean(actor.uid) });
      });
    },
    async bookingDetails(id, actor) {
      return store.run(async tx => {
        const record = await ownedRequest(tx, id, actor);
        if (record.deleted_at) throw unavailable();
        const request = toClientSummary(record);
        if (!request.can_book) throw new ServiceError('APPOINTMENT_LOCKED', 409);
        let service_address = record.appointment_preference?.service_address || record.location.service_address;
        if (!service_address && actor.uid) {
          const profile = await tx.get('clients/' + actor.uid);
          service_address = profile?.last_service_address || profile?.address;
        }
        return { request, service_address: service_address || null };
      });
    },
    async book(id, actor, body) {
      if (!body || Object.keys(body).some(key => !['professional_id', 'date', 'slot', 'service_address', 'revision'].includes(key)) ||
          !Number.isSafeInteger(body.revision) || body.revision < 0) throw new ServiceError('VALIDATION_FAILED', 422, 'booking');
      if (typeof body.professional_id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(body.professional_id)) {
        throw new ServiceError('VALIDATION_FAILED', 422, 'professional_id');
      }
      if (!['morning', 'afternoon', 'evening'].includes(body.slot)) throw new ServiceError('VALIDATION_FAILED', 422, 'slot');
      const instant = now();
      const date = new Date(instant).toISOString();
      let lookup;
      return store.run(async tx => {
        const record = await ownedRequest(tx, id, actor);
        if (record.deleted_at) throw unavailable();
        if (!toClientSummary(record).can_book) throw new ServiceError('APPOINTMENT_LOCKED', 409);
        const revision = record.client_revision ?? 0;
        const professional = await tx.get('request_professionals/' + body.professional_id)
          || await (lookup ||= readProfessional(body.professional_id));
        if (!professional || professional.active === false || !['garage', 'mecanicien', 'mobile'].includes(professional.type) || !professional.name?.trim?.()) {
          throw new ServiceError('PROFESSIONAL_UNAVAILABLE', 422, 'professional_id');
        }
        const serviceType = professional.type === 'garage' ? 'garage' : 'mobile';
        const address = body.service_address;
        if (serviceType === 'mobile' && (typeof address !== 'string' || !address.trim() || address.length > 500)) {
          throw new ServiceError('VALIDATION_FAILED', 422, 'service_address');
        }
        const preference = { professional_id: body.professional_id, professional_name: professional.name, service_type: serviceType,
          date: body.date, slot: body.slot, service_address: serviceType === 'mobile' ? address.trim() : null };
        const previous = record.appointment_preference;
        if (previous && Object.entries(preference).every(([key, value]) => previous[key] === value)) return toClientSummary(record, { detail: true });
        if (body.revision !== revision) throw new ServiceError('REQUEST_CHANGED', 409);
        if (!validBookingDate(body.date, instant)) throw new ServiceError('VALIDATION_FAILED', 422, 'date');
        const changes = { appointment_preference: preference, appointment: { ...record.appointment, state: 'requested', appointment_id: record.appointment.appointment_id || randomUUID() },
          client_revision: revision + 1, updated_at: date };
        await rememberServiceAddress(tx, actor.uid, preference.service_address);
        tx.update('requests_v1/' + id, changes);
        return toClientSummary({ ...record, ...changes }, { detail: true });
      });
    },
    async manage(id, actor, method, body) {
      return store.run(async tx => {
        const record = await ownedRequest(tx, id, actor);
        if (record.deleted_at) {
          if (method === 'DELETE') return { deleted: true };
          throw unavailable();
        }
        if (!canManageRequest(record)) throw new ServiceError('REQUEST_LOCKED', 409);
        const revision = record.client_revision ?? 0;
        const { customer, need, location, vehicle } = record;
        if (method === 'GET') return { request: toClientSummary(record), details: { customer, need, location, vehicle } };
        if (body?.revision !== revision) throw new ServiceError('REQUEST_CHANGED', 409);
        const updated_at = new Date(now()).toISOString();
        if (method === 'DELETE') {
          const jobPath = `request_outbox/${id}`;
          const job = await tx.get(jobPath);
          tx.update(`requests_v1/${id}`, { deleted_at: updated_at, updated_at, client_revision: revision + 1,
            workflow: { ...record.workflow, stage: 'closed' } });
          const cancelled = job && {
            ...(['pending','failed','sending'].includes(job.admin_notification?.state) ? { admin_notification: { ...job.admin_notification, state:'cancelled', lease_token:null, lease_until:null } } : {}),
            ...(job.reward?.state === 'pending' ? { reward: { ...job.reward, state: 'cancelled' } } : {})
          };
          if (cancelled && Object.keys(cancelled).length) tx.update(jobPath, cancelled);
          return { deleted: true };
        }
        let input;
        try {
          const fields = ['revision', 'customer', 'need', 'location', 'vehicle'];
          if (Object.keys(body).some(key => !fields.includes(key))) throw new Error('Unexpected field');
          input = validateSubmission({ schema_version: record.schema_version, submission_id: record.submission_id, kind: record.kind,
            entry: record.entry, appointment_preference: record.kind === 'appointment' && record.appointment_preference
              ? { professional_id: record.appointment_preference.professional_id, date: record.appointment_preference.date, slot: record.appointment_preference.slot } : null,
            customer: body.customer, need: body.need, location: body.location, vehicle: body.vehicle });
        } catch (error) { throw new ServiceError('VALIDATION_FAILED', 422, error.field || 'submission'); }
        if (input.vehicle?.vehicle_id) {
          if (input.vehicle.vehicle_id === vehicle?.vehicle_id) {
            input.vehicle = { ...vehicle, odometer_km:input.vehicle.odometer_km };
          } else {
            const profile = actor.uid ? await tx.get(`clients/${actor.uid}`) : null;
            const saved = findVehicle(profile?.vehicles,input.vehicle.vehicle_id);
            if (!saved) throw new ServiceError('VEHICLE_NOT_AUTHORIZED', 403);
            input.vehicle = vehicleIdentity(saved,input.vehicle);
          }
        }
        const missing = (record.workflow.missing || []).filter(field => field !== 'vehicle');
        if (!input.vehicle) missing.push('vehicle');
        const update = { customer: input.customer, need: input.need, location: input.location, vehicle: input.vehicle,
          workflow: { ...record.workflow, missing }, updated_at, client_revision: revision + 1 };
        if (input.location.service_address !== location.service_address) {
          await rememberServiceAddress(tx, actor.uid, input.location.service_address);
        }
        tx.update(`requests_v1/${id}`, update);
        return { request: toClientSummary({ ...record, ...update }) };
      });
    },
    async settleListedRewards(uid, records) {
      const candidates = records.filter(record => earnsPoints(record, uid) && !record.reward);
      if (!candidates.length) return;
      const settled = await store.run(async tx => {
        const latest = [];
        for (const record of candidates) {
          const current = await tx.get(`requests_v1/${record.request_id}`);
          if (current && earnsPoints(current, uid)) latest.push(current);
        }
        await settleRewards(tx, uid, latest);
        return new Map(latest.map(record => [record.request_id, record.reward || null]));
      });
      for (const record of candidates) if (settled.get(record.request_id)) record.reward = settled.get(record.request_id);
    },
    async claim(body, uid) {
      if (typeof uid !== 'string' || !uid || uid.length > 128) throw new ServiceError('AUTH_REQUIRED', 401);
      if (!body || Object.keys(body).length !== 1 || typeof body.proof !== 'string' || !/^[a-f0-9]{64}$/.test(body.proof)) {
        throw new ServiceError('CLAIM_INVALID', 422);
      }
      const key = claimKey(body.proof);
      const instant = now();
      try {
        return await store.run(async tx => {
          const proof = await tx.get(key);
          if (!proof) throw new ServiceError('CLAIM_INVALID', 422);
          if (proof.owner_uid && proof.owner_uid !== uid) throw new ServiceError('CLAIM_USED', 409);
          if (!proof.owner_uid && !(Date.parse(proof.expires_at) > instant)) throw new ServiceError('CLAIM_EXPIRED', 410);
          const path = `requests_v1/${proof.request_id}`;
          const record = await tx.get(path);
          if (!record || record.deleted_at) throw new ServiceError('CLAIM_INVALID', 422);
          if (proof.owner_uid === uid && record.ownership.client_uid === uid) return { request: toClientSummary(record), replayed: true };
          if (record.ownership.link_state !== 'unclaimed' || record.ownership.client_uid) throw new ServiceError('CLAIM_USED', 409);
          const ledgerPath = `request_ledgers/${digest(`uid:${uid}`)}`;
          const transferFreeUse = record.eligibility.basis === 'first_free';
          const ledger = transferFreeUse ? await tx.get(ledgerPath) : null;
          const date = new Date(instant).toISOString();
          record.ownership = { ...record.ownership, client_uid: uid, link_state: 'claimed' };
          record.updated_at = date;
          tx.set(path, record);
          tx.set(key, { ...proof, owner_uid: uid, claimed_at: date });
          if (transferFreeUse && (!ledger || ledger.free_used === false)) {
            tx.set(ledgerPath, { ...ledger, free_used: true, updated_at: date });
          }
          return { request: toClientSummary(record), replayed: false };
        });
      } catch (error) {
        if (error instanceof ServiceError) throw error;
        throw new ServiceError('STORE_UNAVAILABLE', 503);
      }
    }
  };
}
module.exports = { createRequestService, ServiceError };
