'use strict';

const assert = require('node:assert/strict');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');

const project = 'demo-greaz-restore';

const uid = 'gz31-restore-operator';
const email = 'gz31-restore-operator@example.test';
const password = 'Backup-Only-Synthetic-31!';
const source = 'appointments/gz31-restore-source';
const assignment = 'jobs/gz31-restore-mission';
const notification = 'request_outbox/gz31-restore-notice';

async function main(mode) {
  assert.ok(['seed','verify'].includes(mode),'Usage: node scripts/check-local-restore.cjs seed|verify');
  assert.equal(process.env.GCLOUD_PROJECT,project);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:18080');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:19099');
  const app = initializeApp({ projectId:project });
  const db = getFirestore(app);
  const auth = getAuth(app);
  try {
    if (mode === 'seed') {
      await auth.createUser({ uid,email,password });
      await auth.setCustomUserClaims(uid,{ greaz_local_admin:true });
      const batch = db.batch();
      batch.create(db.doc('admins/' + uid),{ role:'founder',active:true });
      batch.create(db.doc(source),{ date:'2099-12-21',status:'confirme',job_created:true,assignment_id:'gz31-restore-mission' });
      batch.create(db.doc(assignment),{ source:'appointments',source_id:'gz31-restore-source',status:'envoye' });
      batch.create(db.doc(notification),{ kind:'appointment_confirmation',admin_notification:{ state:'failed',attempts:2 } });
      await batch.commit();
      console.log('Exercice : un compte et quatre documents fictifs créés.');
      return;
    }

    const login = await fetch('http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key',{
      method:'POST',headers:{ 'Content-Type':'application/json' },body:JSON.stringify({ email,password,returnSecureToken:true })
    });
    assert.equal(login.status,200);
    const identity = await auth.verifyIdToken((await login.json()).idToken);
    assert.equal(identity.uid,uid);
    assert.equal(identity.greaz_local_admin,true);
    const docs = await db.getAll(...['admins/' + uid,source,assignment,notification].map(path => db.doc(path)));
    assert.equal(docs[0].get('role'),'founder');
    assert.equal(docs[1].get('assignment_id'),docs[2].id);
    assert.equal(docs[2].get('source_id'),docs[1].id);
    assert.equal(docs[1].get('status'),'confirme');
    assert.deepEqual(docs[3].get('admin_notification'),{ state:'failed',attempts:2 });
    const restricted = await fetch('http://127.0.0.1:18080/v1/projects/' + project + '/databases/(default)/documents/' + assignment);
    assert.equal(restricted.status,403);
    console.log('Restauration vérifiée : connexion Auth, rôle, lien rendez-vous–mission, notification échouée, accès anonyme refusé.');
  } finally {
    await db.terminate();
  }
}

main(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
