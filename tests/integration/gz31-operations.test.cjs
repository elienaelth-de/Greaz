const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createLocalStore } = require('../../server/local-store.cjs');
const { createServer } = require('../../scripts/dev-server.cjs');
const { newInvitationService } = require('../../server/admin-invitations.cjs');

test('GZ-31 separates local admin roles and resumes invitations and source assignments', async t => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:18080');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:19099');
  const store = createLocalStore();
  const { db,auth } = store;
  t.after(() => store.close());
  const server = createServer();
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const authOrigin = 'http://127.0.0.1:19099';
  const firestore = 'http://127.0.0.1:18080/v1/projects/demo-greaz/databases/(default)/documents';
  const tag = randomUUID();
  const password = 'Only-Synthetic-GZ31!';
  const emailFor = label => 'gz31-' + label + '-' + tag + '@example.test';
  const authApi = (action,body) => fetch(authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:' + action + '?key=demo-api-key',{
    method:'POST',headers:{ 'Content-Type':'application/json' },body:JSON.stringify(body)
  });
  const login = async (email, chosen = password) => {
    const response = await authApi('signInWithPassword',{ email,password:chosen,returnSecureToken:true });
    assert.equal(response.status,200);
    const data = await response.json();
    return { uid:data.localId,localAdmin:true,headers:{ Authorization:'Bearer ' + data.idToken } };
  };
  async function identity(label,role,active = true) {
    const email = emailFor(label);
    const { uid } = await auth.createUser({ email,password });
    if (role) {
      await auth.setCustomUserClaims(uid,{ greaz_local_admin:true });
      await db.doc('admins/' + uid).set({ role,active });
    }
    return login(email);
  }
  const [owner,founder,manager,support,revoked] = await Promise.all([
    identity('client'),identity('founder','founder'),identity('manager','gestionnaire'),identity('support','support'),identity('revoked','founder',false)
  ]);
  const operations = (actor,body) => fetch(origin+'/__test/admin/operations',{
    method:body ? 'POST' : 'GET',headers:{ ...actor?.headers,...(body ? { Origin:origin,'Content-Type':'application/json' } : {}) },
    body:body ? JSON.stringify(body) : undefined
  });
  const post = async (actor,body,status = 200) => {
    const response = await operations(actor,body);
    assert.equal(response.status,status);
    return response.json();
  };
  const team = { action:'invite',kind:'team',email:emailFor('recipient'),name:'Essai GZ-31',role:'support' };
  assert.equal((await operations(null,team)).status,401);
  for (const actor of [owner,support,revoked,manager]) assert.equal((await operations(actor,team)).status,403);
  assert.equal((await fetch(origin+'/__test/admin/quotes',{ headers:revoked.headers })).status,403);
  assert.equal((await fetch(origin+'/__test/admin/quotes',{ headers:support.headers })).status,200);
  assert.equal((await fetch(firestore+'/admins/'+founder.uid,{ headers:support.headers })).status,403);
  assert.equal((await fetch(firestore+'/admins/'+manager.uid,{ headers:manager.headers })).status,200);
  assert.equal((await fetch(firestore+'/admins/'+manager.uid,{ headers:founder.headers })).status,200);
  assert.equal((await operations(founder,{ ...team,password })).status,422);
  const invitations = await Promise.all([post(founder,team),post(founder,team)]);
  assert.equal(invitations[0].id,invitations[1].id);
  assert.ok(invitations.some(row => row.state === 'invited'));
  assert.equal((await post(founder,team)).state,'invited');
  const newAccount = await auth.getUserByEmail(team.email);
  const codes = await (await fetch(authOrigin + '/emulator/v1/projects/demo-greaz/oobCodes')).json();
  const reset = codes.oobCodes.filter(item => item.email === team.email);
  assert.equal(reset.length,1);
  assert.equal((await authApi('signInWithPassword',{ email:team.email,password })).status,400);
  const chosen = 'Recipient-Choices-Only-GZ31!';
  assert.equal((await authApi('resetPassword',{ oobCode:reset[0].oobCode,newPassword:chosen })).status,200);
  assert.equal((await authApi('resetPassword',{ oobCode:reset[0].oobCode,newPassword:chosen })).status,400);
  const recipient = await login(team.email,chosen);
  assert.equal(recipient.uid,newAccount.uid);
  assert.equal((await fetch(origin+'/__test/admin/quotes',{ headers:recipient.headers })).status,200);
  await post(founder,{ action:'role',target:recipient.uid,role:'gestionnaire' });
  assert.equal((await operations(recipient)).status,200);
  await post(founder,{ action:'revoke',target:recipient.uid });
  assert.equal((await operations(recipient)).status,403);
  assert.equal((await operations(founder,{ action:'revoke',target:founder.uid })).status,422);
  const conflicting = await post(founder,{ ...team,email:emailFor('client') },409);
  assert.equal(conflicting.error,'ACCOUNT_ALREADY_EXISTS');
  assert.equal((await auth.getUser(owner.uid)).customClaims?.greaz_local_admin,undefined);

  const garage = 'garage-' + tag;
  const lead = 'lead-' + tag;
  const appointment = 'appointment-' + tag;
  await Promise.all([
    db.doc('mechanics_public/'+garage).set({ name:'Garage fictif' }),
    db.doc('leads/'+lead).set({ status:'nouveau',booking_code:'GZ-FIXTURE' }),
    db.doc('appointments/'+appointment).set({ status:'en_attente',date:'2099-12-21',time_slot:'matin',mechanic_id:garage })
  ]);
  const garageInvite = { action:'invite',kind:'garage_owner',target:garage,email:emailFor('garage'),name:'Garage fictif' };
  const failingInvites = newInvitationService(store,{ sendInvitation:async () => { throw new Error('test smtp outage'); } });
  const failed = await failingInvites.create(manager,garageInvite);
  assert.equal(failed.state,'failed');
  const operationsList = await (await operations(manager)).json();
  assert.equal(operationsList.invitations.find(item => item.id === failed.id).state,'failed');
  assert.doesNotMatch(JSON.stringify(operationsList),/test smtp outage|@example\.test/);
  assert.equal((await post(manager,{ action:'retry_invite',id:failed.id })).state,'invited');
  const garageAccount = await auth.getUserByEmail(garageInvite.email);
  assert.equal((await db.doc('mechanics_public/'+garage).get()).get('owner_uid'),garageAccount.uid);
  assert.equal(garageAccount.customClaims?.greaz_local_admin,undefined);
  const directPatch = (path,actor,field,value) => fetch(firestore+'/'+path+'?updateMask.fieldPaths='+field,{
    method:'PATCH',headers:{ ...actor.headers,'Content-Type':'application/json' },
    body:JSON.stringify({ fields:{ [field]:value } })
  });
  assert.equal((await directPatch('mechanics_public/'+garage,manager,'owner_uid',{ stringValue:manager.uid })).status,403);
  assert.equal((await directPatch('leads/'+lead,manager,'job_created',{ booleanValue:true })).status,403);
  const assignment = { action:'assign',collection:'leads',id:lead,mechanic_id:garage };
  assert.equal((await operations(support,assignment)).status,403);
  const assigned = await Promise.all([post(manager,assignment),post(manager,assignment)]);
  assert.equal(assigned[0].id,assigned[1].id);
  assert.deepEqual(assigned.map(row => row.replayed).sort(),[false,true]);
  const saved = await db.doc('leads/'+lead).get();
  assert.equal(saved.get('assignment_id'),assigned[0].id);
  assert.equal(saved.get('job_created'),true);
  const job = await db.doc('jobs/'+assigned[0].id).get();
  assert.equal(job.get('source_id'),lead);
  assert.equal(job.get('booking_code'),'GZ-FIXTURE');
  assert.equal((await directPatch('jobs/'+job.id,manager,'source_id',{ stringValue:appointment })).status,403);

  const [first,second] = await Promise.all([
    post(manager,{ action:'confirm_appointment',id:appointment }),
    post(manager,{ action:'confirm_appointment',id:appointment })
  ]);
  assert.deepEqual([first.replayed,second.replayed].sort(),[false,true]);
  assert.equal((await db.doc('appointments/'+appointment).get()).get('status'),'confirme');
  const notices = await db.collection('request_outbox').where('kind','==','appointment_confirmation').get();
  const noticeId = 'appointment-'+require('node:crypto').createHash('sha256').update(appointment).digest('hex');
  assert.equal(notices.docs.filter(doc => doc.id === noticeId).length,1);

  await db.doc('jobs/conflict-'+tag).set({ source:'leads',source_id:lead,mechanic_id:garage });
  assert.equal((await post(manager,assignment,409)).error,'ASSIGNMENT_REVIEW');
  const { incidents } = await (await operations(manager)).json();
  assert.equal(incidents[0].code,'ASSIGNMENT_REVIEW');
  assert.doesNotMatch(JSON.stringify(incidents),new RegExp(lead));
});
