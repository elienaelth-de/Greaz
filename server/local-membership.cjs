'use strict';

const { createHash, randomUUID } = require('node:crypto');
const { membershipView } = require('./membership-state.cjs');
const { validBalance, profileComplete, legacyProfileComplete, openingPath, recordOpeningBalance, prepareRewards, rewardAmounts } = require('./reward-ledger.cjs');
const { requireAdmin } = require('./local-admin-access.cjs');
const { ServiceError, createRequestService } = require('./request-service.cjs');
const { readBody, loadLocalSecret } = require('./local-request-api.cjs');

const uidValid = uid => typeof uid === 'string' && uid.length >= 1 && uid.length <= 128 && !/[\/\u0000-\u001f]/.test(uid) && !['.','..'].includes(uid);
const checkoutIdValid = id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);
const invalid = () => new ServiceError('MEMBERSHIP_INVALID', 422);

function createMembershipService({ store, secret = loadLocalSecret(), now = Date.now }) {
  const scope = createRequestService({ store, secret, now }).scopeFor;
  const rightsPath = uid => 'request_entitlements/' + scope('uid',uid);
  const checkoutPath = uid => 'membership_checkouts/' + uid;

  async function customer(uid, action = 'status', id) {
    return store.run(async tx => {
      const [profile, entitlement, checkout, opening] = await Promise.all([
        tx.get('clients/' + uid), tx.get(rightsPath(uid)), tx.get(checkoutPath(uid)), tx.get(openingPath(uid))
      ]);
      if (!profile) throw new ServiceError('PROFILE_REQUIRED', 404);
      const instant = now();
      const date = new Date(instant).toISOString();
      const state = membershipView(entitlement,checkout,instant);
      let next = checkout;
      let earned = 0;
      const eligible = opening?.profile_bonus_eligible ?? !legacyProfileComplete(profile);
      const profileReward = action === 'profile' && eligible && profileComplete(profile) && validBalance(profile) !== null;
      if (profileReward) {
        const credit = await prepareRewards(tx,uid,profile,[{ kind:'profile', source:'completion' }],date,opening);
        credit.write();
        if (credit.points !== null) {
          tx.update('clients/' + uid,{ points:credit.points });
          earned = rewardAmounts.profile;
        }
      }
      if (action === 'open' && !state.active && !['open','pending'].includes(state.state)) {
        next = { id:randomUUID(), state:'open', created_at:date, expires_at:instant + 86400000 };
      }
      if (['pending','abandon'].includes(action) && !state.active) {
        if (!checkout || checkout.id !== id || !['open','pending','abandoned'].includes(state.state)) {
          throw new ServiceError('CHECKOUT_CHANGED',409);
        }
        if (['open','pending'].includes(state.state)) {
          next = { ...checkout, state:action === 'abandon' ? 'abandoned' : 'pending', updated_at:date };
        }
      }
      if (!opening && !profileReward) recordOpeningBalance(tx,uid,profile,date);
      if (next !== checkout) tx.set(checkoutPath(uid),next);
      return { membership:membershipView(entitlement,next,instant), earned, points:validBalance(profile) === null ? null : validBalance(profile) + earned };
    });
  }

  async function review(operator, { uid, action, reference, active_until }) {
    if (!uidValid(uid) || !['activate','cancel'].includes(action) || typeof reference !== 'string'
        || !/^[A-Za-z0-9_:-]{4,120}$/.test(reference)) throw invalid();
    const instant = now();
    const end = action === 'activate' && typeof active_until === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(active_until) ? Date.parse(active_until) : NaN;
    if (action === 'activate' && !Number.isFinite(end)) throw invalid();
    if (action === 'cancel' && active_until !== undefined) throw invalid();
    const expiry = action === 'activate' ? new Date(end).toISOString() : null;
    const eventPath = 'membership_reviews/' + createHash('sha256').update(reference).digest('hex');
    return store.run(async tx => {
      const [profile, entitlement, checkout, prior] = await Promise.all([
        tx.get('clients/' + uid), tx.get(rightsPath(uid)), tx.get(checkoutPath(uid)), tx.get(eventPath)
      ]);
      if (!profile) throw new ServiceError('PROFILE_REQUIRED',404);
      if (prior) {
        if (prior.uid !== uid || prior.action !== action || prior.active_until !== expiry) throw new ServiceError('PAYMENT_REFERENCE_USED',409);
        return { membership:membershipView(entitlement,checkout,instant), replayed:true };
      }
      if (action === 'activate' && end <= instant) throw invalid();
      const date = new Date(instant).toISOString();
      const active = action === 'activate';
      const next = active ? { verified:true, active:true, active_until:expiry }
        : { verified:true, active:false, cancelled_at:date };
      tx.create(eventPath,{ uid, action, reference, active_until:expiry, operator_uid:operator, reviewed_at:date, source:'local_manual_review' });
      tx.set(rightsPath(uid),next);
      if (checkout) tx.set(checkoutPath(uid),{ ...checkout, state:'reviewed', reviewed_at:date });
      return { membership:membershipView(next,null,instant), replayed:false };
    });
  }

  async function inspect(uids) {
    const instant = now();
    const paths = uids.flatMap(uid => [rightsPath(uid), checkoutPath(uid)]);
    const docs = paths.length ? await store.db.getAll(...paths.map(path => store.db.doc(path))) : [];
    return Object.fromEntries(uids.map((uid,i) => [uid,membershipView(docs[2*i].data(),docs[2*i+1].data(),instant)]));
  }
  return { customer, review, inspect };
}

function createLocalMembershipApi(store) {
  const service = createMembershipService({ store });
  return async (req,res,admin) => {
    const reply = (status,body) => res.writeHead(status,{ 'Content-Type':'application/json','Cache-Control':'no-store' }).end(JSON.stringify(body));
    try {
      const origin = 'http://' + req.headers.host;
      if (req.headers['sec-fetch-site'] === 'cross-site' || (req.headers.origin && req.headers.origin !== origin)) throw new ServiceError('ORIGIN_REJECTED',403);
      const match = /^Bearer (\S+)$/.exec(req.headers.authorization || '');
      if (!match || match[1].length > 8192) throw new ServiceError('AUTH_REQUIRED',401);
      const actor = await store.verifyToken(match[1]).catch(() => null);
      if (!uidValid(actor?.uid)) throw new ServiceError('AUTH_REQUIRED',401);
      if (admin) await requireAdmin(store,actor,'gestionnaire');
      if (!admin && req.method === 'GET') return reply(200,await service.customer(actor.uid));
      if (req.method !== 'POST') {
        res.setHeader('Allow',admin ? 'POST' : 'GET, POST');
        throw new ServiceError('METHOD_NOT_ALLOWED',405);
      }
      if (req.headers.origin !== origin) throw new ServiceError('ORIGIN_REJECTED',403);
      if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')) throw new ServiceError('JSON_REQUIRED',415);
      const body = await readBody(req);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid();
      const { action, checkout_id, uids } = body;
      if (admin) {
        if (action === 'inspect') {
          if (Object.keys(body).length !== 2 || !Array.isArray(uids) || uids.length > 50 || !uids.every(uidValid)) throw invalid();
          return reply(200,{ memberships:await service.inspect([...new Set(uids)]) });
        }
        if (Object.keys(body).some(key => !['action','uid','reference','active_until'].includes(key))) throw invalid();
        return reply(200,await service.review(actor.uid,body));
      }
      const whenCheckout = ['pending','abandon'].includes(action);
      if (whenCheckout ? Object.keys(body).length !== 2 || !checkoutIdValid(checkout_id)
        : Object.keys(body).length !== 1 || !['open','profile'].includes(action)) throw invalid();
      return reply(200,await service.customer(actor.uid,action,checkout_id));
    } catch (error) {
      return reply(error instanceof ServiceError ? error.status : 503,{ error:error instanceof ServiceError ? error.code : 'MEMBERSHIP_UNAVAILABLE' });
    }
  };
}

module.exports = { createMembershipService, createLocalMembershipApi };
