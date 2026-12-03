'use strict';

const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const Vehicles = require('../greaz-vehicles.js');

const fields = {
  requests_v1: ['ownership.client_uid', 'vehicle.vehicle_id'],
  appointments: ['client_uid', 'vehicle_id'],
  leads: ['client_uid', 'vehicle_id'],
  rental_leads: ['client_uid', 'vehicle_id'],
  service_history: ['client_uid', 'vehicle_id'],
  expenses: ['client_uid', 'vehicle_id']
};
const get = (record, field) => field.split('.').reduce((value, key) => value?.[key], record);
const normalized = value => String(value ?? '').normalize('NFKC').trim().toUpperCase().replace(/\s+/g, ' ');
const plateKey = value => normalized(value).replace(/[^A-Z0-9]/g, '');
const validOwner = value => typeof value === 'string' && Boolean(value) && !value.includes('/');

function matchVehicle(record, vehicles, reviewedId) {
  const available = Array.isArray(vehicles) ? vehicles : [];
  const identified = Vehicles.selectable(available);
  if (reviewedId !== undefined) {
    return Vehicles.find(identified, reviewedId)
      ? { id: reviewedId, reason: 'reviewed' } : { reason: 'invalid_review' };
  }
  const vin = normalized(record.vehicle?.vin || record.vehicle_vin || record.vin);
  const validVin = /^[A-HJ-NPR-Z0-9]{17}$/.test(vin);
  const plate = plateKey(record.vehicle?.plate || record.vehicle_plate || record.plate);
  const description = normalized(record.vehicle_label || Vehicles.label({
    year: record.vehicle?.year || record.vehicle_year,
    make: record.vehicle?.make || record.vehicle_make,
    model: record.vehicle?.model || record.vehicle_model
  }));
  const sameDescription = vehicle => description && normalized(Vehicles.label(vehicle)) === description;
  const matches = validVin
    ? available.filter(vehicle => normalized(vehicle.vin) === vin)
    : plate && description
      ? available.filter(vehicle => plateKey(vehicle.plate) === plate && sameDescription(vehicle))
      : [];
  if (matches.length === 1 && identified.includes(matches[0])) {
    return { id: matches[0].vehicle_id, reason: validVin ? 'vin' : 'plate_and_description' };
  }
  const candidates = matches.length ? matches : available.filter(sameDescription);
  return {
    reason: candidates.length > 1 ? 'ambiguous' : candidates.length === 1 ? 'review_required' : 'no_match',
    candidates: candidates.filter(vehicle => identified.includes(vehicle)).map(vehicle => vehicle.vehicle_id)
  };
}

function recordPlan(collection, record, vehicles, reviewedId) {
  const [ownerField, linkField] = fields[collection];
  const uid = get(record, ownerField);
  const before = get(record, linkField);
  if (before !== undefined && before !== null && before !== '') {
    return { reason: Vehicles.hasId({ vehicle_id: before }) ? 'already_linked' : 'invalid_existing_link' };
  }
  if (!validOwner(uid)) return { reason: 'no_owner' };
  if (collection === 'requests_v1' && (!record.vehicle || typeof record.vehicle !== 'object')) {
    return { reason: 'no_vehicle_snapshot' };
  }
  return { uid, before: before === undefined ? { absent: true } : { value: before }, ...matchVehicle(record, vehicles, reviewedId) };
}

async function* documents(query, documentId) {
  const ordered = query.orderBy(documentId).limit(250);
  let cursor;
  do {
    const page = await (cursor ? ordered.startAfter(cursor) : ordered).get();
    yield* page.docs;
    cursor = page.size === 250 ? page.docs.at(-1) : null;
  } while (cursor);
}

async function buildPlan(db, documentId, project, reviews) {
  const profiles = new Map();
  for await (const profile of documents(db.collection('clients'), documentId)) profiles.set(profile.id, profile.data().vehicles);
  const report = { version: 1, project, id: randomUUID(), changes: [], review: [], counts: {} };
  const unused = new Set(Object.keys(reviews));
  for (const [collection, [ownerField]] of Object.entries(fields)) {
    for await (const snapshot of documents(db.collection(collection), documentId)) {
      const record = snapshot.data();
      const path = snapshot.ref.path;
      const result = recordPlan(collection, record, profiles.get(get(record, ownerField)), reviews[path]);
      report.counts[result.reason] = (report.counts[result.reason] || 0) + 1;
      if (result.id) {
        const { seconds, nanoseconds } = snapshot.updateTime;
        report.changes.push({ path, ...result, updated: { seconds, nanoseconds } });
        unused.delete(path);
      } else if (result.reason !== 'already_linked') {
        report.review.push({ path, reason: result.reason, candidates: result.candidates || [] });
      }
    }
  }
  if (unused.size) throw new Error('Révisions invalides ou dossiers absents : ' + [...unused].join(', '));
  return report;
}

async function changeLink(db, fieldValue, planId, change, rollback) {
  const [collection, docId, ...extra] = change.path.split('/');
  if (!Object.hasOwn(fields, collection) || !docId || extra.length || !Vehicles.hasId({ vehicle_id: change.id }) ||
      !validOwner(change.uid) ||
      !(change.before?.absent === true || change.before?.value === null || change.before?.value === '')) {
    throw new Error('Entrée de migration invalide');
  }
  const [ownerField, linkField] = fields[collection];
  const reference = db.collection(collection).doc(docId);
  const journal = db.collection('vehicle_link_migrations').doc(planId).collection(collection).doc(docId);
  return db.runTransaction(async transaction => {
    const [snapshot, entry] = await transaction.getAll(reference, journal);
    const record = snapshot.data();
    if (!record || get(record, ownerField) !== change.uid) return 'conflict';
    const current = get(record, linkField);
    const saved = entry.data();
    if (rollback) {
      if (saved?.state !== 'applied') return 'skipped';
      if (current !== saved.id || saved.uid !== change.uid || saved.id !== change.id ||
          JSON.stringify(saved.before) !== JSON.stringify(change.before)) return 'conflict';
      transaction.update(reference, linkField, saved.before.absent ? fieldValue.delete() : saved.before.value);
      transaction.update(journal, { state: 'rolled_back', rolled_back_at: fieldValue.serverTimestamp() });
      return 'rolled_back';
    }
    if (entry.exists) return 'skipped';
    const { seconds, nanoseconds } = snapshot.updateTime;
    if (seconds !== change.updated?.seconds || nanoseconds !== change.updated?.nanoseconds ||
        current !== change.before.value) return 'conflict';
    const profile = await transaction.get(db.collection('clients').doc(change.uid));
    const result = recordPlan(collection, record, profile.data()?.vehicles, change.reason === 'reviewed' ? change.id : undefined);
    if (result.id !== change.id || result.reason !== change.reason) return 'conflict';
    transaction.update(reference, linkField, change.id);
    transaction.set(journal, { id: change.id, uid: change.uid, before: change.before, state: 'applied', applied_at: fieldValue.serverTimestamp() });
    return 'applied';
  });
}

async function main() {
  const { parseArgs } = require('node:util');
  const { initializeApp, deleteApp } = require('firebase-admin/app');
  const { FieldPath, FieldValue, getFirestore } = require('firebase-admin/firestore');
  const { positionals, values } = parseArgs({
    allowPositionals: true, options: { project: { type: 'string' }, report: { type: 'string' }, reviews: { type: 'string' } }
  });
  const [command = 'plan'] = positionals;
  if (positionals.length > 1 || !['plan', 'apply', 'rollback'].includes(command) ||
      !values.project || !values.report || (command !== 'plan' && values.reviews)) {
    throw new Error('Usage: node scripts/migrate-vehicle-links.cjs plan|apply|rollback --project ID --report FICHIER [--reviews FICHIER]');
  }
  const app = initializeApp({ projectId: values.project });
  try {
    const db = getFirestore(app);
    if (command === 'plan') {
      const reviews = values.reviews ? JSON.parse(fs.readFileSync(values.reviews, 'utf8')) : {};
      const report = await buildPlan(db, FieldPath.documentId(), values.project, reviews);
      fs.writeFileSync(values.report, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      console.log(JSON.stringify({ changes: report.changes.length, review: report.review.length, counts: report.counts }));
      return;
    }
    const report = JSON.parse(fs.readFileSync(values.report, 'utf8'));
    if (report.version !== 1 || report.project !== values.project || !/^[a-f0-9-]{36}$/.test(report.id) || !Array.isArray(report.changes)) {
      throw new Error('Rapport de migration incompatible avec ce projet.');
    }
    const counts = {};
    for (const change of report.changes) {
      const result = await changeLink(db, FieldValue, report.id, change, command === 'rollback');
      counts[result] = (counts[result] || 0) + 1;
      if (result === 'conflict') console.error('Conflit : ' + change.path);
    }
    console.log(JSON.stringify(counts));
    if (counts.conflict) process.exitCode = 2;
  } finally {
    await deleteApp(app);
  }
}

module.exports = { recordPlan, buildPlan, changeLink };
if (require.main === module) main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
