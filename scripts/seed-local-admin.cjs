'use strict';

const { createLocalStore } = require('../server/local-store.cjs');
const { PASSWORD } = require('./seed-local.cjs');

async function seedAdmin() {
  const { auth, db } = createLocalStore();
  const uid = 'greaz-demo-admin';
  const profile = { email: 'admin@example.test', displayName: 'Admin Démo', password: PASSWORD };
  try {
    await auth.updateUser(uid, profile);
  } catch (error) {
    if (error.code !== 'auth/user-not-found') throw error;
    await auth.createUser({ ...profile, uid });
  }
  await auth.setCustomUserClaims(uid, { greaz_local_admin: true });
  await db.collection('admins').doc(uid).set({ email: profile.email, name: profile.displayName, role: 'founder' });
  console.log(`Compte administrateur local prêt : ${profile.email}`);
}

seedAdmin().catch(error => { console.error(error.message); process.exitCode = 1; });
