'use strict';

const { requireAdmin } = require('./local-admin-access.cjs');
const { readBody } = require('./local-request-api.cjs');
const { ServiceError } = require('./request-service.cjs');
const { newInvitationService, updateTeam } = require('./admin-invitations.cjs');
const { assignLegacyRecord, confirmLegacyAppointment } = require('./admin-assignments.cjs');
const { createDeliveryService } = require('./delivery-service.cjs');

function createOperationsApi(store) {
  const invites = newInvitationService(store);
  const notifications = createDeliveryService(store);
  return async function operations(req,res) {
    const reply = (status,body) => res.writeHead(status,{ 'Content-Type':'application/json','Cache-Control':'no-store' }).end(JSON.stringify(body));
    try {
      const origin = 'http://' + req.headers.host;
      if (req.headers['sec-fetch-site'] === 'cross-site' || (req.headers.origin && req.headers.origin !== origin)) throw new ServiceError('ORIGIN_REJECTED',403);
      const authorization = req.headers.authorization || '';
      if (authorization.length > 8192 || !/^Bearer \S+$/.test(authorization)) throw new ServiceError('AUTH_REQUIRED',401);
      const actor = await store.verifyToken(authorization.slice(7)).catch(() => null);
      if (!actor?.uid) throw new ServiceError('AUTH_REQUIRED',401);
      const role = await requireAdmin(store,actor,'gestionnaire');
      if (req.method === 'GET') {
        const [invitations,incidents] = await Promise.all([
          invites.list(role), store.db.collection('admin_operation_errors').limit(50).get()
        ]);
        return reply(200,{ invitations, incidents:incidents.docs.map(doc => ({
          id:doc.id, code:doc.get('code'), updated_at:doc.get('updated_at')
        })) });
      }
      if (req.method !== 'POST') throw new ServiceError('METHOD_NOT_ALLOWED',405);
      if (req.headers.origin !== origin) throw new ServiceError('ORIGIN_REJECTED',403);
      if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')) throw new ServiceError('JSON_REQUIRED',415);
      const body = await readBody(req);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ServiceError('OPERATION_INVALID',422);
      switch (body.action) {
        case 'invite': return reply(200,await invites.create(actor,body));
        case 'retry_invite': return reply(200,await invites.retry(actor,body.id));
        case 'role':
        case 'revoke':
          await updateTeam(store,actor,body);
          return reply(200,{ saved:true });
        case 'assign': return reply(200,await assignLegacyRecord(store,actor,body));
        case 'cancel_appointment': return reply(200,await require('./admin-assignments.cjs').cancelLegacyAppointment(store,actor,body));
        case 'confirm_appointment': {
          const result = await confirmLegacyAppointment(store,actor,body);
          reply(200,{ saved:true, replayed:result.replayed });
          notifications.dispatch(result.job);
          return;
        }
        default: throw new ServiceError('OPERATION_INVALID',422);
      }
    } catch (error) {
      return reply(error instanceof ServiceError ? error.status : 503, {
        error:error instanceof ServiceError ? error.code : 'OPERATION_UNAVAILABLE'
      });
    }
  };
}

module.exports = { createOperationsApi };
