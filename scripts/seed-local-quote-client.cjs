'use strict';

const { PASSWORD } = require('./seed-local.cjs');
const { createLocalStore } = require('../server/local-store.cjs');
const { loadLocalSecret } = require('../server/local-request-api.cjs');
const { createRequestService } = require('../server/request-service.cjs');

async function seedQuoteClient(tier) {
  if (!['free', 'paid'].includes(tier)) throw new Error('Usage: node scripts/seed-local-quote-client.cjs [free|paid]');
  const paid = tier === 'paid';
  const store = createLocalStore();
  const { auth, db } = store;
  const uid = `greaz-demo-${tier}-client`;
  const email = `${tier}-client@example.test`;
  const account = { email, password: PASSWORD, displayName: 'Camille Démo' };
  try {
    await auth.updateUser(uid, account);
  } catch (error) {
    if (error.code !== 'auth/user-not-found') throw error;
    await auth.createUser({ ...account, uid });
  }

  const service = createRequestService({ store, secret: loadLocalSecret() });
  const scope = service.scopeFor('uid', uid);
  const ledger = await db.runTransaction(async transaction => {
    const prior = await transaction.get(db.collection('request_ledgers').doc(scope));
    const profile = db.collection('clients').doc(uid);
    const existing = await transaction.get(profile);
    const data = { prenom: 'Camille', nom: 'Démo', email, membre: paid };
    if (paid && !existing.exists) {
      data.vehicles = [{ vehicle_id: 'greaz-demo-paid-vehicle', make: 'Toyota', model: 'Corolla', year: 2020, km: 65000 }];
    }
    transaction.set(profile, data, { merge: true });
    transaction.set(db.collection('request_entitlements').doc(scope), paid
      ? { verified: true, active: true, active_until: '2099-01-01T00:00:00.000Z' }
      : { verified: true, active: false });
    return prior.data();
  });
  if (paid) {
    console.log(`${email} — adhésion de test active`);
    return;
  }
  const allowance = !ledger || ledger.free_used === false ? 'demande gratuite disponible' : 'demande gratuite déjà utilisée ou à vérifier';
  console.log(`${email} — ${allowance}`);
}

seedQuoteClient(process.argv[2] || 'free').catch(error => { console.error(error.message); process.exitCode = 1; });
