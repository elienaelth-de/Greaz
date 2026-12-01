'use strict';
const { createHmac, randomUUID, randomBytes } = require('node:crypto');
const { validateSubmission, createRecord, toClientSummary } = require('../contracts/requests-v1.cjs');

class ServiceError extends Error {
  constructor(code, status, field) { super(code); this.code = code; this.status = status; if (field) this.field = field; }
}
function createRequestService({ store, secret, now = Date.now, scopeLimit = 5, globalLimit = 100 }) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('A server secret of at least 32 characters is required');
  const digest = value => createHmac('sha256', secret).update(value).digest('hex');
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
            return { replayed: true, request: prior.response };
          }
          // All policy, quota and ownership reads precede every write.
          const ledger = await tx.get(`request_ledgers/${actor.scope}`);
          const entitlement = await tx.get(`request_entitlements/${actor.scope}`);
          const scopeQuota = await tx.get(`request_limits/${actor.scope}`);
          const globalQuota = await tx.get('request_limits/global');
          const scopeCount = scopeQuota?.window === window ? scopeQuota.count : 0;
          const globalCount = globalQuota?.window === window ? globalQuota.count : 0;
          if (scopeCount >= scopeLimit || globalCount >= globalLimit) throw new ServiceError('RATE_LIMITED', 429);
          if (input.vehicle?.vehicle_id) {
            if (!actor.uid) throw new ServiceError('VEHICLE_NOT_AUTHORIZED', 403);
            const grant = await tx.get(`request_vehicle_grants/${digest(actor.uid + ':' + input.vehicle.vehicle_id)}`);
            if (!grant || grant.client_uid !== actor.uid || grant.vehicle_id !== input.vehicle.vehicle_id) throw new ServiceError('VEHICLE_NOT_AUTHORIZED', 403);
          }
          const professional = input.entry.professional_id || input.appointment_preference?.professional_id;
          if (professional) {
            const selected = await tx.get(`request_professionals/${professional}`);
            if (!selected || selected.active !== true) throw new ServiceError('PROFESSIONAL_UNAVAILABLE', 422);
          }
          // Demo-only policy. Missing authenticated entitlement is NOT treated as free.
          const ledgerValid = ledger === null || typeof ledger.free_used === 'boolean';
          const entitlementValid = entitlement?.verified === true && typeof entitlement.active === 'boolean'
            && (!entitlement.active || (typeof entitlement.active_until === 'string' && Number.isFinite(Date.parse(entitlement.active_until))));
          const known = ledgerValid && (entitlementValid || (!actor.uid && entitlement === null));
          const member = known && entitlementValid && entitlement.active && Date.parse(entitlement.active_until) > instant;
          const used = ledger?.free_used === true;
          const decision = !known ? 'unverified' : member || !used ? 'allowed' : 'requires_membership';
          const basis = !known ? 'unknown' : member ? 'member' : !used ? 'first_free' : 'none';
          const record = createRecord(input, {
            request_id: requestId, public_reference: reference, client_uid: actor.uid,
            eligibility: { decision, basis, policy_version: 'demo-session-v1-not-for-production' }, now: date
          });
          const response = toClientSummary(record);
          tx.create(`requests_v1/${requestId}`, record);
          tx.create(`request_public_refs/${reference}`, { request_id: requestId });
          tx.create(`request_submissions/${key}`, { fingerprint, request_id: requestId, response, created_at: date });
          tx.create(`request_outbox/${requestId}`, {
            request_id: requestId, created_at: date,
            admin_notification: { state: 'pending', idempotency_key: requestId + '/admin' },
            reward: { state: member && decision === 'allowed' ? 'pending' : 'not_applicable', idempotency_key: requestId + '/reward' }
          });
          if (known) tx.set(`request_ledgers/${actor.scope}`, { free_used: used || basis === 'first_free', updated_at: date });
          tx.set(`request_limits/${actor.scope}`, { window, count: scopeCount + 1 });
          tx.set('request_limits/global', { window, count: globalCount + 1 });
          return { replayed: false, request: response };
        });
      } catch (error) {
        if (error instanceof ServiceError) throw error;
        throw new ServiceError('STORE_UNAVAILABLE', 503);
      }
    }
  };
}
module.exports = { createRequestService, ServiceError };
