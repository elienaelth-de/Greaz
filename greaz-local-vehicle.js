(function (root) {
  'use strict';

  async function persistVehicle(database, uid, vehicleId, changes, editing, profileChanges = {}, mileageOptions = {}) {
    const vehicles = typeof module === 'object' && module.exports ? require('./greaz-vehicles.js') : root.GreazVehicles;
    return vehicles.updateProfile(database,uid,vehicleId,changes,{create:!editing,profileChanges, ...mileageOptions});
  }

  if (typeof module === 'object' && module.exports) module.exports = { persistVehicle };
  if (!root?.GreazEnvironment?.local) return;

  const element = id => document.getElementById(id);
  const currentVehicles = () => clientData?.vehicles || [];
  const settingsKey = (name, id = '') => `vehicle-invitation:${clientUser.uid}:${name}:${id}`;
  const persistedDismissals = new Set();
  function dismissed(name, id) {
    const key = settingsKey(name, id);
    try { return persistedDismissals.has(key) || localStorage.getItem(key) === '1'; }
    catch { return persistedDismissals.has(key); }
  }
  function dismiss(name, id) {
    const key = settingsKey(name, id);
    persistedDismissals.add(key);
    try { localStorage.setItem(key, '1'); } catch {}
  }

  function show(title, body) {
    element('account-title').textContent = title;
    element('account-body').innerHTML = body;
  }

  function resetSession() {
    persistedDismissals.clear();
  }

  const input = (id, label, attributes = '') => `<div class="ff"><label for="${id}">${label}</label><input id="${id}" ${attributes}></div>`;
  const select = (id, label, options, emptyLabel = '—') => `<div class="ff"><label for="${id}">${label}</label><select id="${id}"><option value="">${emptyLabel}</option>${options.map(option => `<option>${escHtml(option)}</option>`).join('')}</select></div>`;
  const form = (body, extraAction = '') => `<form id="local-vehicle-form"><p class="alert-err" id="local-vehicle-error" role="alert"></p>
    ${body}<div class="vehicle-form-actions">
      <button class="btn-submit blue" type="submit">Enregistrer</button>
      <button class="wiz-back" type="button" onclick="renderAccount()">Annuler</button>
      ${extraAction}
    </div></form>`;

  function bindSave(save) {
    element('local-vehicle-form').onsubmit = async event => {
      event.preventDefault();
      const button = event.currentTarget.querySelector('[type="submit"]');
      if (button.disabled) return;
      const session = captureClientSession();
      const error = element('local-vehicle-error');
      error.style.display = 'none';
      button.disabled = true;
      try { await save(); }
      catch (failure) {
        if (!isClientSession(session) || !error.isConnected) return;
        if (failure.code === 'MILEAGE_CHANGED') {
          const current = GreazVehicles.find(currentVehicles(), failure.current.vehicle_id);
          if (current) Object.assign(current, failure.current);
        }
        if (failure.code === 'VEHICLE_LIMIT') return element('space-limit').showModal();
        error.textContent = failure.code === 'MILEAGE_CHANGED'
          ? 'Le kilométrage a changé. Ferme puis rouvre le formulaire pour afficher le dernier relevé.'
          : 'L’enregistrement a échoué. Tes renseignements sont toujours là. Réessaie.';
        error.style.display = 'block';
      } finally { button.disabled = false; }
    };
  }

  function renderSaved(update, session) {
    if (!isClientSession(session) || !clientData) return;
    Object.assign(clientData, update);
    renderAccount();
    renderHomeDashboard();
    updateMaintenanceAlertBadge();
  }

  function open(id) {
    const session = captureClientSession();
    if (!session.user || !clientData) return;
    const editing = typeof id === 'string';
    const vehicle = editing ? GreazVehicles.find(currentVehicles(),id) : {};
    if (!vehicle) return renderAccount();
    const uid = session.user.uid;
    const vehicleId = vehicle.vehicle_id || GreazVehicles.newId();
    const fuels = ['Essence', 'Hybride', 'Hybride rechargeable', 'Diesel', 'Électrique'];
    if (vehicle.fuel && !fuels.includes(vehicle.fuel)) fuels.push(vehicle.fuel);
    const uses = ['Usage personnel', 'Livraison', 'Taxi / VTC (Uber...)', 'Autre usage commercial'];
    if (vehicle.usage && !uses.includes(vehicle.usage)) uses.push(vehicle.usage);
    const main = { make: 'v-make', model: 'v-model', year: 'v-year', km: 'v-km' };
    const advanced = { vin: 'v-vin', plate: 'v-plate', color: 'v-color', fuel: 'v-fuel', usage: 'v-usage' };
    show(editing ? 'Modifier le véhicule' : 'Ajouter un véhicule', form(`
      <p class="wiz-sub">La marque et le modèle suffisent. Le kilométrage sert au calendrier d’entretien.</p>
      <div class="ff2">${input('v-make', 'Marque', 'placeholder="Toyota" maxlength="80" required')}${input('v-model', 'Modèle', 'placeholder="Corolla" maxlength="80" required')}</div>
      <div class="ff2">${input('v-year', 'Année', 'type="number" min="1900" max="2100"')}${input('v-km', 'Kilométrage (km)', 'type="number" min="0" max="2000000"')}</div>
      <details class="vehicle-options" id="v-advanced">
        <summary><span>Détails du véhicule</span><span class="vehicle-options-tag">Facultatif</span></summary>
        <div class="vehicle-options-fields">
          ${select('v-fuel', 'Carburant', fuels, 'Choisir un carburant')}
          ${select('v-usage', 'Usage du véhicule', uses, 'Choisir un usage')}
          ${input('v-plate', 'Plaque d’immatriculation', 'placeholder="ABC 123" maxlength="20"')}
          ${input('v-color', 'Couleur', 'placeholder="Ex. bleu" maxlength="40"')}
          <div class="ff vehicle-vin">
            <label for="v-vin">Numéro d’identification du véhicule (NIV)</label>
            <input id="v-vin" placeholder="17 caractères" maxlength="17" spellcheck="false" autocapitalize="characters" aria-describedby="v-vin-hint">
            <p id="v-vin-hint">Tu le trouveras sur ton certificat d’immatriculation.</p>
          </div>
        </div>
      </details>
      ${editing ? '<button type="button" class="acc-add" id="v-maintenance">Renseignements d’entretien</button>' : ''}`));
    const fields = { ...main, ...advanced };
    const initial = {};
    for (const [field, id] of Object.entries(fields)) {
      element(id).value = vehicle[field] ?? '';
      initial[field] = element(id).value.trim();
    }
    if (editing) element('v-maintenance').onclick = () => openMaintenance(id);
    bindSave(async () => {
      if (!isClientSession(session)) return;
      const changes = {};
      for (const [field, id] of Object.entries(fields)) {
        const value = element(id).value.trim();
        if (value !== initial[field]) changes[field] = ['vin', 'plate'].includes(field) ? value.toUpperCase() : value;
      }
      if (!element('v-make').value.trim() || !element('v-model').value.trim()) throw new Error('Vehicle identity required');
      const profile = isChauffeurUsage(changes.usage) ? { is_chauffeur: true } : {};
      const mileage = Object.hasOwn(changes, 'km')
        ? { mileageDate: GreazCivilDate.today(), expectedMileage: editing ? vehicle : undefined } : {};
      renderSaved(await persistVehicle(db, uid, vehicleId, changes, editing, profile, mileage), session);
    });
  }

  function maintenanceInvite(vehicle, id, home) {
    if (!clientUser || !vehicle.vehicle_id || dismissed('maintenance', vehicle.vehicle_id)
      || vehicle.last_service_date || vehicle.last_service_unknown === true || vehicle.last_service_type?.length) return '';
    const key = "'" + id + "'";
    const open = home ? `homeOpenDrawerThen(function(){ GreazVehicle.openMaintenance(${key}); })` : `GreazVehicle.openMaintenance(${key})`;
    return `<div class="vehicle-invite"><p>Note ton dernier entretien pour le retrouver dans ta fiche.</p>
      <button type="button" class="acc-add" onclick="${open}">Ajouter mon dernier entretien</button>
      <button type="button" class="signup-link" onclick="GreazVehicle.skipMaintenance(${key})">Masquer</button></div>`;
  }

  function skipMaintenance(id) {
    if (id) dismiss('maintenance', id);
    renderAccount();
    renderHomeDashboard();
  }

  function openFuel(id) {
    open(id);
    const options = element('v-advanced');
    if (!options) return;
    options.open = true;
    element('v-fuel').focus();
  }

  function openMaintenance(id) {
    const session = captureClientSession();
    const vehicle = GreazVehicles.find(currentVehicles(),id);
    if (!vehicle?.vehicle_id) return renderAccount();
    const uid = session.user.uid;
    const vehId = vehicle.vehicle_id;
    const fields = {
      last_service_date: 'm-date', has_invoice: 'm-invoice', recent_inspection: 'm-inspection',
      mechanic_recommendation: 'm-recommendation', mechanic_recommendation_detail: 'm-recommendation-detail',
      noise_issue: 'm-noise', noise_issue_detail: 'm-noise-detail', last_visit_timeframe: 'm-period'
    };
    show('Renseignements d’entretien', form(`
      <p class="wiz-sub">Note les renseignements que tu connais pour ${escHtml([vehicle.make, vehicle.model].filter(Boolean).join(' '))}.</p>
      <div class="vehicle-date-fields">
        ${input('m-date', 'Date du dernier entretien', 'type="date"')}
        <label class="vehicle-check"><input type="checkbox" id="m-unknown"> Je ne connais pas la date</label>
        <div class="ff"><label for="m-period">Période du dernier rendez-vous</label><select id="m-period">${lastVisitOptions(vehicle.last_visit_timeframe)}</select></div>
      </div>
      <fieldset class="vehicle-service-types"><legend>Travaux effectués</legend>
        ${HIST_Q2_OPTIONS.map(option => `<label class="vehicle-check"><input type="checkbox" name="m-service" value="${escHtml(option)}"> ${escHtml(option)}</label>`).join('')}
      </fieldset>
      <details class="vehicle-options" id="m-advanced"><summary>Facture, inspection et observations</summary>
        <div class="vehicle-options-fields">
          ${select('m-invoice', 'As-tu la facture ?', ['Oui', 'Non', 'Partiellement'], 'Choisir une réponse')}
          ${select('m-inspection', 'Inspection récente ?', ['Oui', 'Non', 'Je ne sais pas'], 'Choisir une réponse')}
          ${select('m-recommendation', 'Travaux recommandés ?', ['Oui', 'Non', 'Je ne sais pas'], 'Choisir une réponse')}
          ${input('m-recommendation-detail', 'Précisions sur les travaux', 'maxlength="500"')}
          ${select('m-noise', 'Bruit ou voyant remarqué ?', ['Oui', 'Non'], 'Choisir une réponse')}
          ${input('m-noise-detail', 'Précisions sur le bruit ou le voyant', 'maxlength="500"')}
        </div>
      </details>
      ${select('m-reminders', 'Préférence de rappels d’entretien', ['Oui', 'Non'], 'Choisir une réponse')}`,
      '<button type="button" class="signup-link" id="m-skip">Passer pour l’instant</button>'));
    const initial = {};
    for (const [field, id] of Object.entries(fields)) {
      element(id).value = vehicle[field] ?? '';
      initial[field] = element(id).value.trim();
    }
    const knownReminders = clientData.wants_maintenance_reminders;
    if (typeof knownReminders === 'boolean') element('m-reminders').value = knownReminders ? 'Oui' : 'Non';
    const unknown = element('m-unknown');
    const date = element('m-date');
    unknown.checked = vehicle.last_service_unknown === true;
    const initiallyUnknown = unknown.checked;
    date.disabled = unknown.checked;
    unknown.onchange = () => { date.disabled = unknown.checked; };
    const types = [...element('local-vehicle-form').querySelectorAll('[name="m-service"]')];
    for (const type of types) {
      type.checked = (vehicle.last_service_type || []).includes(type.value);
      type.onchange = () => {
        if (!type.checked) return;
        for (const other of types) if (type !== other && (type.value === 'Inconnu' || other.value === 'Inconnu')) other.checked = false;
      };
    }
    const initialTypes = types.filter(type => type.checked).map(type => type.value);
    element('m-skip').onclick = () => skipMaintenance(id);
    bindSave(async () => {
      if (!isClientSession(session)) return;
      const changes = {};
      for (const [field, id] of Object.entries(fields)) {
        const value = element(id).value.trim();
        if (value !== initial[field]) changes[field] = value;
      }
      if (unknown.checked && !initiallyUnknown) {
        changes.last_service_unknown = true;
        changes.last_service_date = '';
      } else if (!unknown.checked && (initiallyUnknown || changes.last_service_date)) changes.last_service_unknown = false;
      const selected = types.filter(type => type.checked).map(type => type.value);
      if (JSON.stringify(selected) !== JSON.stringify(initialTypes)) changes.last_service_type = selected;
      if (changes.mechanic_recommendation && changes.mechanic_recommendation !== 'Oui') changes.mechanic_recommendation_detail = '';
      if (changes.noise_issue === 'Non') changes.noise_issue_detail = '';
      const reminders = element('m-reminders').value;
      const update = reminders && (reminders === 'Oui') !== knownReminders ? { wants_maintenance_reminders: reminders === 'Oui' } : {};
      const saved = await persistVehicle(db, uid, vehId, changes, true, update);
      if (isClientSession(session)) dismiss('maintenance', vehId);
      renderSaved(saved, session);
    });
  }

  root.GreazVehicle = { resetSession, open, maintenanceInvite, openMaintenance, skipMaintenance, openFuel };
})(typeof window === 'undefined' ? null : window);
