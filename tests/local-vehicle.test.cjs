'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { persistVehicle } = require('../greaz-local-vehicle.js');

function store(profile) {
  return {
    collection: name => ({ doc: uid => `${name}/${uid}` }),
    runTransaction: operation => operation({
      get: async key => {
        assert.equal(key, 'clients/test-user');
        return { exists: true, data: () => structuredClone(profile) };
      },
      update: (key, patch) => {
        assert.equal(key, 'clients/test-user');
        Object.assign(profile, patch);
      }
    })
  };
}

test('vehicle edits use the current stable ID and preserve maintenance and admin metadata', async () => {
  const other = { vehicle_id: 'other', make: 'Honda' };
  const existing = {
    vehicle_id: 'target', make: 'Toyota', model: 'Corolla', photo_url: 'photo-fixture',
    last_service_date: '2026-08-02', last_visit_timeframe: '3 à 6 mois',
    last_service_type: ['Vidange'], mechanic_recommendation: 'Non', financed: 'Comptant'
  };
  const profile = { vehicles: [other, existing], wants_maintenance_reminders: false };
  const database = store(profile);
  await persistVehicle(database, 'test-user', 'target', { km: '78000' }, true);
  assert.deepEqual(profile.vehicles, [other, { ...existing, km: '78000' }]);
  assert.equal(profile.wants_maintenance_reminders, false);
  await assert.rejects(persistVehicle(database, 'test-user', 'removed', { km: '1' }, true), /ne figure plus dans le profil/);
  assert.equal(profile.vehicles.length, 2);
});

test('adding a vehicle with only a make and model does not add unconfirmed information', async () => {
  const profile = { vehicles: [] };
  const changes = { make: 'Toyota', model: 'Corolla' };
  await persistVehicle(store(profile), 'test-user', 'new', changes, false);
  assert.deepEqual(profile, { vehicles: [{ ...changes, vehicle_id: 'new' }] });
});
