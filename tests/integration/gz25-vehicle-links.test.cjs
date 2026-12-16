const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { FieldPath, FieldValue } = require('firebase-admin/firestore');
const { createLocalStore } = require('../../server/local-store.cjs');
const { buildPlan, changeLink } = require('../../scripts/migrate-vehicle-links.cjs');
const Vehicles = require('../../greaz-vehicles.js');

let firestore;
after(() => firestore?.terminate());

test('same-model vehicles retain independent links and metadata after reordering and removal', async () => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
  const { db } = createLocalStore();
  firestore = db;
  const uid = randomUUID();
  const profile = db.collection('clients').doc(uid);
  const model = { year: '2020', make: 'Toyota', model: 'Corolla' };
  const a = { ...model, vehicle_id: 'same-a', plate: 'AAA 100', photo_url: 'first.jpg', vin: 'JTDEPRAE0LJ000001' };
  const b = { ...model, vehicle_id: 'same-b', plate: 'BBB 200', photo_url: 'second.jpg', vin: 'JTDEPRAE0LJ000002' };
  await profile.set({ vehicles: [a,b] });
  assert.notEqual(Vehicles.optionLabel(a,[a,b]), Vehicles.optionLabel(b,[a,b]));
  assert.deepEqual(Vehicles.selectable([a,{ ...b, vehicle_id: a.vehicle_id }]), []);
  const invoice = await Vehicles.addRecord(db, 'service_history', {
    client_uid: uid, ...Vehicles.reference(b), date:'2026-11-30', facture_url:'https://example.test/repair.pdf'
  });
  await Vehicles.addRecord(db, 'service_history', { client_uid: uid, ...Vehicles.reference(a), date:'2026-11-30' });
  const appointment = await Vehicles.addRecord(db, 'appointments', { client_uid: uid, ...Vehicles.reference(a) });
  await profile.update({ vehicles: [b,a] });
  const update = await Vehicles.updateMileage(db, uid, b.vehicle_id, '54000', '2026-12-02', '2026-12-03', b);
  assert.deepEqual(update.vehicles, [{ ...b, km:'54000', km_recorded_on:'2026-12-02' },a]);
  assert.deepEqual((await profile.get()).data().vehicles, update.vehicles);
  const history = await db.collection('service_history').where('client_uid','==',uid)
    .where('vehicle_id','==',b.vehicle_id).where('date','<','2026-12-03').orderBy('date','desc').get();
  assert.deepEqual(history.docs.map(row => row.id), [invoice.id]);
  assert.equal(history.docs[0].get('facture_url'), 'https://example.test/repair.pdf');
  await Vehicles.updateProfile(db, uid, b.vehicle_id, {}, { remove: true });
  assert.deepEqual((await profile.get()).data().vehicles, [a]);
  assert.equal((await invoice.get()).data().vehicle_id, b.vehicle_id);
  assert.equal((await appointment.get()).data().vehicle_id, a.vehicle_id);
  await assert.rejects(Vehicles.addRecord(db, 'service_history', { client_uid: uid, ...Vehicles.reference(b) }), /n’est plus/);
  const oldVehicle = { ...model, photo_url: 'historic.jpg' };
  await profile.update({ vehicles: [a,oldVehicle] });
  const historic = (await profile.get()).data();
  const [first, second] = await Promise.all([
    Vehicles.ensureProfileIds(db, uid, historic), Vehicles.ensureProfileIds(db, uid, historic)
  ]);
  assert.deepEqual(first.vehicles, second.vehicles);
  assert.equal(first.vehicles[1].photo_url, oldVehicle.photo_url);
  assert.ok(Vehicles.hasId(first.vehicles[1]));
});

test('migration plans no writes, flags ambiguous or stale rows and rolls back only applied fields', async () => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
  const { db } = createLocalStore();
  firestore = db;
  const uid = randomUUID();
  const same = { year: '2020', make: 'Toyota', model: 'Corolla' };
  const a = { ...same, vehicle_id: 'migration-a', vin: 'JTDEPRAE0LJ000001', plate: 'AAA 100' };
  const b = { ...same, vehicle_id: 'migration-b', vin: 'JTDEPRAE0LJ000002', plate: 'BBB 200' };
  const old = { client_uid: uid, vehicle_label: '2020 Toyota Corolla' };
  await db.collection('clients').doc(uid).set({ vehicles: [b,a] });
  const history = db.collection('service_history');
  const make = async record => { const ref = history.doc(); await ref.set({ ...old,...record }); return ref; };
  const precise = await make({ vehicle_vin: a.vin, note: 'à préserver' });
  const ambiguous = await make({});
  const reviewed = await make({ vehicle_id: null });
  const conflicted = await make({ vehicle_plate: 'bbb-200' });
  const structured = db.collection('requests_v1').doc();
  await structured.set({ ownership: { client_uid: uid }, vehicle: { ...same, vehicle_id: null } });
  const report = await buildPlan(db, FieldPath.documentId(), 'demo-greaz', {
    [reviewed.path]: b.vehicle_id, [structured.path]: a.vehicle_id
  });
  const own = report.changes.filter(change => change.uid === uid);
  assert.equal(own.length, 4);
  assert.deepEqual(report.review.find(row => row.path === ambiguous.path), {
    path: ambiguous.path, reason: 'ambiguous', candidates: [b.vehicle_id,a.vehicle_id]
  });
  assert.equal((await precise.get()).data().vehicle_id, undefined);
  assert.equal((await reviewed.get()).data().vehicle_id, null);

  await conflicted.update({ note: 'changé après la simulation' });
  for (const change of own) {
    const isConflict = change.path === conflicted.path;
    assert.equal(await changeLink(db, FieldValue, report.id, change, false), isConflict ? 'conflict' : 'applied');
    if (!isConflict) assert.equal(await changeLink(db, FieldValue, report.id, change, false), 'skipped');
  }
  assert.equal((await precise.get()).data().vehicle_id, a.vehicle_id);
  assert.equal((await structured.get()).data().vehicle.vehicle_id, a.vehicle_id);
  assert.equal((await reviewed.get()).data().vehicle_id, b.vehicle_id);
  await precise.update({ note: 'modifiée après association' });
  for (const change of own) {
    assert.equal(await changeLink(db, FieldValue, report.id, change, true), change.path === conflicted.path ? 'skipped' : 'rolled_back');
  }
  assert.deepEqual((await precise.get()).data(), { ...old, vehicle_vin: a.vin, note: 'modifiée après association' });
  assert.equal((await reviewed.get()).data().vehicle_id, null);
  assert.deepEqual((await structured.get()).data().vehicle, { ...same, vehicle_id: null });
  assert.equal((await conflicted.get()).data().vehicle_id, undefined);
});
