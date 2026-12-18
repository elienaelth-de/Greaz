(function (root) {
  'use strict';

  function label(vehicle) {
    return [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(' ');
  }

  function newId() {
    return root.crypto?.randomUUID ? root.crypto.randomUUID() : 'v_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
  }

  function hasId(vehicle) {
    return typeof vehicle?.vehicle_id === 'string' && vehicle.vehicle_id !== '__none__' && /^[A-Za-z0-9_-]{1,128}$/.test(vehicle.vehicle_id);
  }

  function find(vehicles, id) {
    if (!hasId({ vehicle_id:id })) return null;
    const matches = (Array.isArray(vehicles) ? vehicles : []).filter(vehicle => vehicle?.vehicle_id === id);
    return matches.length === 1 ? matches[0] : null;
  }

  function selectable(vehicles) {
    return (Array.isArray(vehicles) ? vehicles : []).filter(vehicle => hasId(vehicle) && find(vehicles, vehicle.vehicle_id) === vehicle);
  }

  function optionLabel(vehicle, vehicles) {
    const describe = item => [label(item) || 'Véhicule', item.plate || item.color].filter(Boolean).join(' · ');
    const text = describe(vehicle);
    return vehicles.some(other => other.vehicle_id !== vehicle.vehicle_id && describe(other) === text)
      ? text + ' · réf. ' + vehicle.vehicle_id.slice(-8) : text;
  }

  function reference(vehicle) {
    return vehicle ? { vehicle_id:vehicle.vehicle_id, vehicle_label:label(vehicle) } : { vehicle_id:null };
  }

  async function ensureProfileIds(database, uid, profile) {
    const missingId = vehicle => vehicle && !vehicle.vehicle_id;
    if (!Array.isArray(profile?.vehicles) || !profile.vehicles.some(missingId)) return profile;
    const reference = database.collection('clients').doc(uid);
    return database.runTransaction(async transaction => {
      const current = (await transaction.get(reference)).data();
      if (!Array.isArray(current?.vehicles) || !current.vehicles.some(missingId)) return current;
      const vehicles = current.vehicles.map(vehicle => missingId(vehicle) ? { ...vehicle, vehicle_id: newId() } : vehicle);
      transaction.update(reference, { vehicles });
      return { ...current, vehicles };
    });
  }

  function vehicleLimit(profile, now = Date.now()) {
    const plan = profile?.vehicle_plan;
    return plan?.expires_ms > now && Number.isSafeInteger(plan.limit) && plan.limit > 0 ? plan.limit : 1;
  }

  // The legacy claim and the buyer's fleet must commit together, even on a retry.
  async function claimTransfer(database, uid, code, timestamp) {
    const transfer = database.collection('vehicle_transfers').doc(code);
    const buyer = database.collection('clients').doc(uid);
    return database.runTransaction(async tx => {
      const [offer, account] = await Promise.all([tx.get(transfer), tx.get(buyer)]);
      if (!offer.exists) throw new Error('Code introuvable — vérifie le code et réessaie.');
      if (!account.exists) throw new Error('Profil introuvable.');
      const t = offer.data(), profile = account.data();
      if (t.status !== 'pending') throw new Error('Ce code a déjà été utilisé ou annulé.');
      if (t.from_uid === uid) throw new Error('Tu ne peux pas réclamer ton propre véhicule.');
      if (!hasId(t.vehicle) || (t.vehicle_id && t.vehicle_id !== t.vehicle.vehicle_id)) {
        throw new Error('Demande à l’ancien propriétaire de générer un nouveau code pour ce véhicule.');
      }
      const vehicles = profile.vehicles || [];
      if (vehicles.some(v => v.vehicle_id === t.vehicle.vehicle_id)) throw new Error('Ce véhicule figure déjà dans ton espace.');
      if (vehicles.length >= vehicleLimit(profile)) throw fleetLimitError();
      const name = [profile.prenom, profile.nom].filter(Boolean).join(' ').trim();
      const next = [...vehicles, { ...t.vehicle, photo_url:'' }];
      tx.update(transfer, { status:'claimed', claimed_by_uid:uid, claimed_by_name:name || 'Un membre Greaz', claimed_at:timestamp });
      tx.update(buyer, { vehicles:next });
      return { vehicles:next, vehicle_label:t.vehicle_label, from_name:t.from_name };
    });
  }

  function fleetLimitError() {
    return Object.assign(new Error('Tu as atteint la limite de véhicules de ton abonnement.'), { code:'VEHICLE_LIMIT' });
  }

  const maxMileage = 2000000;

  function mileageValue(value) {
    const text = String(value ?? '').trim();
    if (!/^\d{1,7}$/.test(text)) return null;
    const km = Number(text);
    return km <= maxMileage ? km : null;
  }

  function mileageDateIsValid(date, today) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < '0001-01-01' || (today && date > today)) return false;
    const parsed = new Date(date + 'T00:00:00Z');
    return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === date;
  }

  function sameMileage(first, second) {
    return String(first.km ?? '') === String(second.km ?? '') &&
      (first.km_recorded_on || null) === (second.km_recorded_on || null);
  }

  function updateMileage(database, uid, id, value, date, today, expectedMileage) {
    const km = mileageValue(value);
    if (km === null || !mileageDateIsValid(date, today)) throw new Error('Relevé de kilométrage invalide.');
    return updateProfile(database, uid, id, { km:String(km), km_recorded_on:date }, { expectedMileage });
  }

  async function updateProfile(database, uid, id, changes, { create = false, remove = false, profileChanges = {}, mileageDate, expectedMileage } = {}) {
    const profile = database.collection('clients').doc(uid);
    return database.runTransaction(async transaction => {
      const snapshot = await transaction.get(profile);
      if (!snapshot.exists) throw new Error('Profil introuvable.');
      const vehicles = [...(snapshot.data().vehicles || [])];
      if (!hasId({vehicle_id:id}) || (create ? vehicles.some(item => item.vehicle_id === id) : !find(vehicles,id))) {
        throw new Error('Ce véhicule ne figure plus dans le profil.');
      }
      if (create && vehicles.length >= vehicleLimit(snapshot.data())) {
        throw fleetLimitError();
      }
      const index = vehicles.findIndex(vehicle => vehicle.vehicle_id === id);
      const current = create ? {} : vehicles[index];
      const fields = { ...changes };
      if (Object.hasOwn(fields, 'km') && mileageDate) {
        if (fields.km === '') fields.km_recorded_on = null;
        else {
          const km = mileageValue(fields.km);
          if (km === null || !mileageDateIsValid(mileageDate)) throw new Error('Relevé de kilométrage invalide.');
          fields.km = String(km);
          if (mileageValue(current.km) !== km) fields.km_recorded_on = mileageDate;
        }
      }
      if (expectedMileage && !sameMileage(current, expectedMileage) && !sameMileage(current, { ...current, ...fields })) {
        throw Object.assign(new Error('Le kilométrage a changé depuis l’ouverture du formulaire.'), { code:'MILEAGE_CHANGED', current });
      }
      if (create) vehicles.push({ ...fields, vehicle_id:id });
      else if (remove) vehicles.splice(index,1);
      else vehicles[index] = { ...current, ...fields, vehicle_id:id };
      const update = { ...profileChanges, vehicles };
      if (remove) {
        const archive = profile.collection('archived_vehicles').doc(id);
        transaction.set(archive, { ...current, archived_ms:Date.now() });
      }
      transaction.update(profile,update);
      return update;
    });
  }

  async function addRecord(database, collection, record, { id } = {}) {
    const target = database.collection(collection);
    if (!id && !record.vehicle_id) return target.add(record);
    const doc = id ? target.doc(id) : target.doc();
    const payload = id ? { ...record, submission_id:id } : record;
    if (id && await alreadySaved(doc,record.client_uid,id)) return doc;
    try {
      if (!record.vehicle_id) await doc.set(payload);
      else await database.runTransaction(async transaction => {
        const owner = database.collection('clients').doc(record.client_uid);
        const profile = await transaction.get(owner);
        if (!find(profile.data()?.vehicles,record.vehicle_id)) throw new Error('Le véhicule sélectionné n’est plus dans ce profil.');
        transaction.set(doc,payload);
      });
    } catch (error) {
      if (!id || !(await alreadySaved(doc,record.client_uid,id))) throw error;
    }
    return doc;
  }

  async function alreadySaved(doc, uid, id) {
    try {
      const saved = (await doc.get({ source:'server' })).data();
      return saved?.client_uid === uid && saved.submission_id === id;
    } catch {
      return false;
    }
  }

  const api = { vehicleLimit, claimTransfer, label, newId, hasId, find, selectable, optionLabel, reference, ensureProfileIds, updateProfile, updateMileage, mileageValue, mileageDateIsValid, maxMileage, addRecord };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GreazVehicles = api;
})(globalThis);
