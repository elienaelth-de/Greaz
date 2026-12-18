'use strict';

const { createHash } = require('node:crypto');
const rewardAmounts = { request: 10 };

const validBalance = profile => {
  const balance = profile?.points ?? 0;
  return profile && Number.isSafeInteger(balance) && balance >= 0 ? balance : null;
};
const openingPath = uid => 'reward_opening_balances/' + uid;
function recordOpeningBalance(tx, uid, profile, date) {
  const balance = validBalance(profile);
  if (balance === null) return;
  tx.create(openingPath(uid), { opening_points: balance, created_at: date });
}
function rewardPath(uid, event) {
  const key = createHash('sha256').update(JSON.stringify([uid, event.kind, event.source])).digest('hex');
  return 'reward_entries/' + key;
}

async function prepareRewards(tx, uid, profile, events, date, opening) {
  const balance = validBalance(profile);
  if (balance === null) return { points: null, awarded: new Set(), write() {} };
  const baseline = opening === undefined ? await tx.get(openingPath(uid)) : opening;
  const checked = await Promise.all(events.map(async event => {
    const path = rewardPath(uid,event);
    return { ...event, path, prior: await tx.get(path) };
  }));
  const credits = checked.filter(event => !event.prior);
  const total = credits.reduce((sum, event) => sum + rewardAmounts[event.kind], balance);
  const safe = Number.isSafeInteger(total);
  const committed = safe ? credits : [];
  return {
    points: safe && total !== balance ? total : null,
    awarded: new Set(committed.map(event => event.source)),
    write() {
      if (!baseline) recordOpeningBalance(tx,uid,profile,date);
      for (const event of committed) {
        tx.create(event.path,{ uid, kind:event.kind, source:event.source, points:rewardAmounts[event.kind], created_at:date });
      }
    }
  };
}
// Called inside the booking transaction, before any writes. Reuse old request
// keys so confirming a previously credited request never pays it twice.
async function bookingReward(tx, uid, source, state, eligible, date) {
  if (!uid || !['confirmed','cancelled'].includes(state)) return;
  const event = { kind:'request', source };
  const reversal = rewardPath(uid,{ kind:'reversal', source });
  const [profile, prior, reversed] = await Promise.all([
    tx.get('clients/'+uid), tx.get(rewardPath(uid,event)), tx.get(reversal)
  ]);
  if (reversed || (!prior && (state !== 'confirmed' || !eligible))) return;
  if (validBalance(profile) === null) throw new Error('Invalid loyalty balance');
  if (state === 'cancelled') {
    if (!Number.isSafeInteger(prior.points) || prior.points <= 0 || profile.points < prior.points) throw new Error('Invalid reversal');
    tx.create(reversal,{ uid, kind:'reversal', source, points:-prior.points, created_at:date });
    tx.update('clients/'+uid,{ points:profile.points-prior.points });
    return { points:0, reversed:true };
  }
  if (prior) return { points:prior.points };
  const credit = await prepareRewards(tx,uid,profile,[event],date);
  if (credit.points === null) throw new Error('Invalid loyalty credit');
  credit.write();
  tx.update('clients/'+uid,{ points:credit.points });
  return { points:rewardAmounts.request };
}
module.exports = { rewardPath, bookingReward, rewardAmounts, validBalance, openingPath, recordOpeningBalance, prepareRewards };
