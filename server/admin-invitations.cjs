'use strict';

const { createHash,randomUUID } = require('node:crypto');
const { FieldValue } = require('firebase-admin/firestore');
const { checkAdmin,roles } = require('./local-admin-access.cjs');
const { ServiceError } = require('./request-service.cjs');

const targets = {
  affiliate:'affiliates',
  garage_owner:'mechanics_public',
  garage_staff:'mechanics_public',
  fleet_owner:'fleets',
  fleet_driver:'fleets'
};
const validId = value => typeof value === 'string' && /^[\w-]{1,180}$/.test(value);
const invitationId = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const fail = (code,status = 422) => { throw new ServiceError(code,status); };

function input(body) {
  const { kind, target, vehicle, role } = body;
  if (typeof kind !== 'string' || !(kind === 'team' || Object.hasOwn(targets,kind))) fail('INVITATION_INVALID');
  if (kind === 'team' ? (!roles.includes(role) || target !== undefined) : (!validId(target) || role !== undefined)) fail('INVITATION_INVALID');
  if (kind === 'fleet_driver' ? !validId(vehicle) : vehicle !== undefined) fail('INVITATION_INVALID');
  if (Object.keys(body).some(key => !['action','kind','target','vehicle','role','email','name'].includes(key))) fail('INVITATION_INVALID');
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!name || name.length > 100 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('INVITATION_INVALID');
  return { kind,name,email,target:target || null,vehicle:vehicle || null,role:role || null };
}

function newInvitationService(store,{ now = Date.now, sendInvitation = sendReset } = {}) {
  const path = id => 'admin_invitations/' + id;
  const permission = kind => kind === 'team' ? 'founder' : 'gestionnaire';

  async function targetLink(tx, record) {
    if (record.kind === 'team') {
      const ref = 'admins/' + record.uid;
      const admin = await tx.get(ref);
      if (admin) fail('ACCOUNT_ALREADY_LINKED',409);
      return () => tx.create(ref,{ name:record.name,email:record.email,role:record.role,active:true,created_by_uid:record.created_by_uid });
    }
    const ref = targets[record.kind] + '/' + record.target;
    const target = await tx.get(ref);
    if (!target) fail('INVITATION_TARGET_MISSING',404);
    if (record.kind === 'affiliate') {
      if (String(target.owner_email || '').trim().toLowerCase() !== record.email ||
          target.owner_uid && target.owner_uid !== record.uid) fail('ACCOUNT_ALREADY_LINKED',409);
      return () => tx.update(ref,{ owner_uid:record.uid });
    }
    if (record.kind === 'garage_owner' || record.kind === 'fleet_owner') {
      if (target.owner_uid && target.owner_uid !== record.uid) fail('ACCOUNT_ALREADY_LINKED',409);
      const link = record.kind === 'garage_owner' ? { claimed:true } : { login_email:record.email };
      return () => tx.update(ref,{ ...link,owner_uid:record.uid });
    }
    if (record.kind === 'fleet_driver') {
      const vehicle = await tx.get('fleet_vehicles/' + record.vehicle);
      if (vehicle?.fleet_id !== record.target) fail('INVITATION_TARGET_MISSING',404);
      return () => tx.set('fleet_drivers/' + record.uid + '_' + record.target,{
        uid:record.uid,fleet_id:record.target,fleet_name:target.name || '',vehicle_id:record.vehicle,name:record.name,email:record.email
      });
    }
    return () => tx.set('garage_staff/' + record.uid + '_' + record.target,{
      uid:record.uid,garage_id:record.target,garage_name:target.name || '',name:record.name,email:record.email,role:'employe'
    });
  }

  async function dispatch(actor,id,details) {
    if (!invitationId(id)) fail('INVITATION_INVALID');
    const lease = randomUUID();
    const claimed = await store.run(async tx => {
      const [admin,stored] = await Promise.all([tx.get('admins/' + actor.uid),tx.get(path(id))]);
      const item = stored || details;
      if (!item) fail('INVITATION_MISSING',404);
      checkAdmin(actor,admin,permission(item.kind));
      if (stored && details && ['kind','target','role','vehicle'].some(key => stored[key] !== details[key])) fail('INVITATION_CONFLICT',409);
      if (stored?.state === 'invited') return { state:'invited' };
      if (stored?.state === 'sending' && stored.lease_until > now()) return { state:'sending' };
      if (stored?.state === 'conflict') fail('INVITATION_CONFLICT',409);
      const record = { ...item,uid:stored?.uid || 'invite-' + randomUUID(), state:'sending', lease,lease_until:now() + 30000,
        created_by_uid:stored?.created_by_uid || actor.uid, attempts:(stored?.attempts || 0) + 1,
        updated_at:new Date(now()).toISOString(), error:null };
      if (!record.linked) await targetLink(tx,record);
      tx.set(path(id),record);
      return { record };
    });
    const record = claimed.record;
    if (!record) return { id,state:claimed.state };
    try {
      let user = await store.auth.getUser(record.uid).catch(error => {
        if (error.code !== 'auth/user-not-found') throw error;
        return null;
      });
      if (!user) {
        try { user = await store.auth.createUser({ uid:record.uid,email:record.email,displayName:record.name }); }
        catch (error) {
          if (!['auth/email-already-exists','auth/uid-already-exists'].includes(error.code)) throw error;
          user = await store.auth.getUser(record.uid).catch(() => null);
        }
      }
      if (user?.email?.toLowerCase() !== record.email) fail('ACCOUNT_ALREADY_EXISTS',409);
      if (record.kind === 'team' && !user.customClaims?.greaz_local_admin) {
        await store.auth.setCustomUserClaims(user.uid,{ ...user.customClaims,greaz_local_admin:true });
      }
      await store.run(async tx => {
        const [admin,job] = await Promise.all([tx.get('admins/' + actor.uid),tx.get(path(id))]);
        checkAdmin(actor,admin,permission(record.kind));
        if (job?.lease !== lease) fail('INVITATION_IN_PROGRESS',409);
        if (!job.linked) {
          const link = await targetLink(tx,record);
          link();
          tx.update(path(id),{ linked:true });
        }
      });
      await sendInvitation(record.email);
      await finish('invited',null);
      return { id,state:'invited' };
    } catch (error) {
      const state = ['ACCOUNT_ALREADY_EXISTS','ACCOUNT_ALREADY_LINKED'].includes(error.code) ? 'conflict' : 'failed';
      await finish(state,state === 'conflict' ? error.code : 'INVITATION_UNAVAILABLE');
      if (state === 'conflict') throw error;
      return { id,state };
    }

    async function finish(state,error) {
      await store.run(async tx => {
        if ((await tx.get(path(id)))?.lease !== lease) return;
        tx.update(path(id),{ state,error,lease:null,lease_until:null,updated_at:new Date(now()).toISOString() });
      });
    }
  }

  return {
    create(actor,body) {
      const details = input(body);
      const id = createHash('sha256').update(details.email).digest('hex');
      return dispatch(actor,id,details);
    },
    retry:dispatch,
    async list(role) {
      let query = store.db.collection('admin_invitations').where('state','in',['failed','sending','conflict']);
      if (role !== 'founder') query = query.where('kind','in',Object.keys(targets));
      const snapshot = await query.limit(50).get();
      return snapshot.docs.map(doc => {
        const { kind,state,attempts,updated_at,lease_until } = doc.data();
        return { id:doc.id,kind,state,attempts,updated_at,can_retry:state === 'failed' || (state === 'sending' && lease_until <= now()) };
      });
    }
  };
}

async function sendReset(email) {
  const { emulatorHost } = require('../scripts/seed-local.cjs');
  const authority = emulatorHost(process.env.FIREBASE_AUTH_EMULATOR_HOST,9099);
  const result = await fetch('http://' + authority + '/identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=demo-api-key',{
    method:'POST', headers:{ 'Content-Type':'application/json' }, signal:AbortSignal.timeout(8000),
    body:JSON.stringify({ requestType:'PASSWORD_RESET',email })
  });
  if (!result.ok) fail('INVITATION_UNAVAILABLE',503);
  await result.arrayBuffer();
}

async function updateTeam(store,actor,{ target,role,action }) {
  if (!validId(target) || target === actor.uid || (action === 'role' && !roles.includes(role))) fail('TEAM_CHANGE_INVALID');
  const ref = 'admins/' + target;
  await store.run(async tx => {
    const [operator,record] = await Promise.all([tx.get('admins/' + actor.uid),tx.get(ref)]);
    checkAdmin(actor,operator,'founder');
    if (!record || record.active === false) fail('TEAM_ACCOUNT_UNAVAILABLE',404);
    const date = new Date().toISOString();
    tx.update(ref,action === 'revoke' ? { active:false,revoked_at:date } : { role,updated_at:date });
    tx.create('admin_access_events/' + randomUUID(),{ operator_uid:actor.uid,target_uid:target,action,role:role || null,created_at:FieldValue.serverTimestamp() });
  });
}

module.exports = { newInvitationService,updateTeam };
