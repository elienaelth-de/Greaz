'use strict';

const { createHash } = require('node:crypto');
const { profileReady:profileComplete } = require('../greaz-contact.js');
const rewardAmounts = { request: 10, profile: 10 };

const validBalance = profile => {
  const balance = profile?.points ?? 0;
  return profile && Number.isSafeInteger(balance) && balance >= 0 ? balance : null;
};
const hasText = value => typeof value === 'string' && Boolean(value.trim());
function legacyProfileComplete(profile) {
  return Boolean(profile && ['address', 'birthdate', 'insurer', 'insurer_since'].every(field => hasText(profile[field]))
    && Array.isArray(profile.vehicles) && profile.vehicles.some(vehicle => hasText(vehicle?.financed)));
}
const openingPath = uid => 'reward_opening_balances/' + uid;
function recordOpeningBalance(tx, uid, profile, date) {
  const balance = validBalance(profile);
  if (balance === null) return;
  tx.create(openingPath(uid), { opening_points: balance, profile_bonus_eligible: !legacyProfileComplete(profile), created_at: date });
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
module.exports = { rewardAmounts, validBalance, profileComplete, legacyProfileComplete, openingPath, recordOpeningBalance, prepareRewards };
