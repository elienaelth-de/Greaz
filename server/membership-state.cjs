'use strict';

function entitlementStatus(entitlement, instant) {
  const verified = entitlement?.verified === true && typeof entitlement.active === 'boolean'
    && (!entitlement.active || (typeof entitlement.active_until === 'string' && Number.isFinite(Date.parse(entitlement.active_until))));
  const active = verified && entitlement.active && Date.parse(entitlement.active_until) > instant;
  return { verified, active };
}
function membershipView(entitlement, checkout, instant) {
  const { active, verified } = entitlementStatus(entitlement, instant);
  if (active) return { state:'active', active:true, active_until:entitlement.active_until };
  const status = checkout?.state;
  if (['open','pending'].includes(status)) {
    if (checkout.expires_at > instant) return { state:status, active:false, checkout_id:checkout.id };
    return { state:'abandoned', active:false };
  }
  if (status === 'abandoned') return { state:'abandoned', active:false };
  if (verified && entitlement.active) return { state:'expired', active:false };
  if (entitlement?.cancelled_at) return { state:'cancelled', active:false };
  return { state:verified ? 'inactive' : 'unverified', active:false };
}
module.exports = { entitlementStatus, membershipView };
