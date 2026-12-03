'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { initializeProfile } = require('../greaz-local-signup.js');

test('signup can retry profile initialization and leaves completed profiles intact', async () => {
  let stored;
  let writeCount = 0;
  let failing = true;
  const db = {
    collection: name => ({ doc: uid => `${name}/${uid}` }),
    runTransaction: async operation => operation({
      get: async path => {
        assert.equal(path, 'clients/fixture-user');
        return { exists: stored !== undefined };
      },
      set: (path, profile) => {
        assert.equal(path, 'clients/fixture-user');
        if (failing) throw new Error('Write interrupted');
        stored = profile;
        writeCount++;
      }
    })
  };
  const profile = { prenom: 'Camille', email: 'camille@example.test', vehicles: [], points: 0 };
  await assert.rejects(initializeProfile(db, 'fixture-user', profile), /Write interrupted/);
  assert.equal(stored, undefined);
  failing = false;
  assert.equal(await initializeProfile(db, 'fixture-user', profile), true);
  stored.points = 50;
  assert.equal(await initializeProfile(db, 'fixture-user', { prenom: 'Autre', points: 0 }), false);
  assert.equal(stored.prenom, 'Camille');
  assert.equal(stored.points, 50);
  assert.equal(writeCount, 1);
});
