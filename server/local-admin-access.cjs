'use strict';

const { ServiceError } = require('./request-service.cjs');

const roles = ['support','gestionnaire','founder'];
const levels = { support:0, gestionnaire:1, founder:2 };

function checkAdmin(actor, record, minimum = 'support') {
  const role = record?.role ?? 'support';
  if (!actor?.localAdmin || !record || record.active === false || !roles.includes(role)) {
    throw new ServiceError('ADMIN_REQUIRED',403);
  }
  if (levels[role] < levels[minimum]) throw new ServiceError('ROLE_REQUIRED',403);
  return role;
}

async function requireAdmin(store, actor, minimum) {
  if (!actor?.localAdmin) throw new ServiceError('ADMIN_REQUIRED',403);
  const record = (await store.db.doc('admins/' + actor.uid).get()).data();
  return checkAdmin(actor,record,minimum);
}

module.exports = { roles,checkAdmin,requireAdmin };
