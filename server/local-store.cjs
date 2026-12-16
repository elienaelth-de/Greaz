'use strict';
const { emulatorHost } = require('../scripts/seed-local.cjs');

function createLocalStore() {
  if (process.env.NODE_ENV === 'production' || (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== 'demo-greaz')) {
    throw new Error('The request service is restricted to demo-greaz emulators');
  }
  // Set before creating either SDK client. No application-default production fallback.
  process.env.FIRESTORE_EMULATOR_HOST = emulatorHost(process.env.FIRESTORE_EMULATOR_HOST, 8080);
  process.env.FIREBASE_AUTH_EMULATOR_HOST = emulatorHost(process.env.FIREBASE_AUTH_EMULATOR_HOST, 9099);
  const { initializeApp, getApps } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  const { getAuth } = require('firebase-admin/auth');
  const app = getApps().find(item => item.name === 'greaz-local-service') || initializeApp({ projectId: 'demo-greaz' }, 'greaz-local-service');
  const db = getFirestore(app);
  const auth = getAuth(app);
  return {
    db, auth,
    close: async () => {
      await require('./delivery-service.cjs').drainDeliveries(db);
      await db.terminate();
    },
    verifyToken: async token => {
      const decoded = await auth.verifyIdToken(token, true);
      return { uid: decoded.uid, email: decoded.email, localAdmin: decoded.greaz_local_admin === true };
    },
    run: callback => db.runTransaction(transaction => callback({
      get: async key => { const doc = await transaction.get(db.doc(key)); return doc.exists ? doc.data() : null; },
      create: (key, value) => transaction.create(db.doc(key), value),
      update: (key, value) => transaction.update(db.doc(key), value),
      set: (key, value) => transaction.set(db.doc(key), value)
    }), { maxAttempts: 10 })
  };
}
module.exports = { createLocalStore };
