(function () {
  'use strict';
  if (!['localhost', '127.0.0.1'].includes(location.hostname)) throw new Error('Local admin requires loopback');

  const initializeApp = firebase.initializeApp.bind(firebase);
  firebase.initializeApp = (_configuration, name) => {
    const app = initializeApp({
      projectId: 'demo-greaz', authDomain: 'localhost',
      apiKey: 'demo-greaz-admin-key', appId: 'demo-greaz-admin'
    }, name);
    app.firestore().useEmulator('127.0.0.1', 8080);
    app.auth().useEmulator('http://127.0.0.1:9099');
    return app;
  };
  emailjs.send = (_service, _template, data) => fetch('/__test/services/email', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
  });

  function readVehiclePhoto(image) {
    if (image.type !== 'image/jpeg' || image.size > 140 * 1024) {
      return Promise.reject(new Error('Choisis une photo JPEG plus légère pour le test local.'));
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Impossible de lire la photo.'));
      reader.readAsDataURL(image);
    });
  }

  window.saveLocalVehiclePhoto = async function (input) {
    const file = input.files?.[0];
    input.value = '';
    const uid = _dossierUid;
    const vehicle = _dossierVehicles[0];
    const operator = firebase.auth().currentUser?.uid;
    if (!file || !uid || !vehicle || !operator || _dossierPhotoBusy) return;
    if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) {
      alert('Choisis une image de 10 Mo ou moins.');
      return;
    }
    const stillOpen = () => _dossierUid === uid && firebase.auth().currentUser?.uid === operator;
    _dossierPhotoBusy = true;
    renderDossierVehiclePhoto();
    try {
      const photo = await readVehiclePhoto(await resizeImageFile(file, 800, 0.75));
      const reference = db.collection('clients').doc(uid);
      const vehicles = await db.runTransaction(async transaction => {
        const snapshot = await transaction.get(reference);
        if (!stillOpen()) return null;
        const current = snapshot.data()?.vehicles || [];
        const index = current.findIndex((item, position) => vehicle.vehicle_id ? item.vehicle_id === vehicle.vehicle_id :
          position === 0 && item.make === vehicle.make && item.model === vehicle.model && item.year === vehicle.year);
        if (index < 0) throw new Error('Ce véhicule ne figure plus dans le dossier.');
        const updated = current.map((item, position) => position === index ? { ...item, photo_url: photo } : item);
        transaction.update(reference, { vehicles: updated });
        return updated;
      });
      if (vehicles && stillOpen()) _dossierVehicles = vehicles;
    } catch (error) {
      if (stillOpen()) alert('Erreur d’envoi de la photo : ' + error.message);
    } finally {
      _dossierPhotoBusy = false;
      renderDossierVehiclePhoto();
    }
  };

  const labels = {
    assign: 'M’affecter le dossier', save_details: 'Corriger le contact, le secteur ou le véhicule',
    request_info: 'Demander des précisions', start: 'Passer en traitement', publish_quote: 'Publier les options',
    plan_appointment: 'Préparer un rendez-vous', confirm_appointment: 'Confirmer le rendez-vous'
  };
  let loadVersion = 0;

  async function adminRequest(user, options = {}) {
    const headers = { Authorization: `Bearer ${await user.getIdToken()}`, ...options.headers };
    const response = await fetch('/__test/admin/quotes', { ...options, headers, signal: AbortSignal.timeout(15000) });
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error(result.error), { code: result.error, field: result.field });
    return result;
  }

  window.loadLocalQuotes = async function (savedId) {
    const list = document.getElementById('local-quotes-list');
    const status = document.getElementById('local-quotes-status');
    const version = ++loadVersion;
    status.textContent = 'Chargement des soumissions…';
    try {
      const user = firebase.auth().currentUser;
      if (!user) throw new Error('Login required');
      const { requests } = await adminRequest(user);
      if (version !== loadVersion || firebase.auth().currentUser?.uid !== user.uid) return;
      const groups = [
        ['À traiter', quote => !quote.blocked && !['closed', 'failed'].includes(quote.state)],
        ['Demandes bloquées', quote => quote.blocked],
        ['Dossiers fermés ou interrompus', quote => ['closed', 'failed'].includes(quote.state)]
      ];
      list.replaceChildren(...groups.map(([label, filter]) => {
        const group = document.createElement('section');
        group.className = 'quote-group';
        const items = requests.filter(filter);
        const heading = document.createElement('h3');
        heading.textContent = `${label} (${items.length})`;
        group.append(heading, ...items.map(quote => renderQuote(quote, user, quote.id === savedId)));
        return group;
      }));
      status.textContent = savedId ? 'Dossier mis à jour.' : (requests.length
        ? `${requests.length} demande(s) récente(s)` : 'Aucune soumission locale pour le moment.');
      if (savedId) list.querySelector('details[open] select[name="action"]')?.focus({ preventScroll: true });
    } catch {
      if (version !== loadVersion) return;
      status.textContent = 'Impossible de charger les soumissions. Vérifie la connexion au compte administrateur local.';
    }
  };

  function renderQuote(quote, user, reopen) {
    const card = document.createElement('article');
    card.className = 'quote-card';
    const heading = document.createElement('h4');
    heading.textContent = `${quote.reference} · ${quote.status}`;
    card.append(heading);
    const notification = { pending: 'En attente', sent: 'Envoyée', failed: 'Échec' }[quote.notification];
    const entry = { home: 'Accueil', client_drawer: 'Panneau de demande', price_checker: 'Vérificateur de prix', account: 'Mon espace' }[quote.entry];
    const check = quote.price_check;
    const currency = new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD' });
    const comparison = check && [check.repair_label, check.amount == null ? null : currency.format(check.amount),
      `${currency.format(check.range_min)} à ${currency.format(check.range_max)} (indicatif)`].filter(Boolean).join(' · ');
    const vehicle = quote.vehicle || {};
    const vehicleName = [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(' ');
    const vehicleLabel = vehicle.make && vehicle.model ? vehicleName
      : [vehicleName, 'À préciser'].filter(Boolean).join(' · ');
    const appointment = quote.appointment?.details;
    const preference = quote.appointment_preference;
    const slots = { morning:'Matin', afternoon:'Après-midi', evening:'Soir' };
    const fields = [
      ['Responsable', quote.assignee || 'Non affecté'], ['Client', quote.customer],
      ['Service', { consultation:'Consultation', purchase_support:'Évaluation du véhicule', insurance_support:'Accompagnement assurance' }[quote.service_kind]],
      [quote.contact?.channel === 'phone' ? 'Téléphone choisi' : 'Courriel choisi', quote.contact?.value || 'À vérifier'],
      ['Secteur', quote.sector?.value], ['Adresse', quote.address], ['Besoin', quote.need], ['Code partenaire', quote.referral],
      ['Véhicule', vehicleLabel],
      ['Kilométrage', vehicle.odometer_km != null ? `${vehicle.odometer_km} km` : null],
      ['Précisions demandées', quote.information_request], ['Options publiées', quote.proposal],
      ['Préférence de rendez-vous', preference && [preference.professional_name, preference.date, slots[preference.slot],
        preference.service_address || (preference.service_type === 'garage' ? 'Au garage' : null)].filter(Boolean).join(' · ')],
      ['Rendez-vous', appointment && [quote.appointment.state === 'confirmed' ? 'Confirmé' : 'En attente de confirmation', appointment.garage, appointment.date, appointment.time].join(' · ')],
      ['Point d’entrée', entry], ['Comparatif de prix', comparison],
      ['Notification administrative', notification || 'Aucun statut']
    ];
    for (const [label, value] of fields) {
      if (!value) continue;
      const line = document.createElement('p');
      const name = document.createElement('strong');
      name.textContent = `${label} : `;
      line.append(name, value);
      card.append(line);
    }
    if (quote.actions.length) {
      const form = renderActionForm(quote, user);
      form.open = reopen;
      card.append(form);
    }
    return card;
  }

  function renderActionForm(quote, user) {
    const panel = document.createElement('details');
    panel.innerHTML = `<summary>Traiter la demande</summary><form>
      <label>Action<select name="action"></select></label>
      <fieldset data-actions="save_details" hidden disabled>
        <label>Moyen de contact choisi<select name="channel"><option value="phone">Téléphone</option><option value="email">Courriel</option></select></label>
        <label>Coordonnée choisie<input name="contact" required maxlength="254"></label>
        <label>Type de secteur<select name="sector_kind"><option value="city">Ville</option><option value="postal_code">Code postal</option></select></label>
        <label>Secteur<input name="sector" required maxlength="120"></label>
        <label class="quote-message-field">Adresse complète (facultatif)<input name="address" maxlength="500"></label>
        <label>Marque<input name="make" maxlength="80"></label><label>Modèle<input name="model" maxlength="80"></label>
        <label>Année<input name="year" type="number" min="1900" max="2100"></label>
        <label>Kilométrage<input name="odometer" type="number" min="0" max="2000000"></label>
      </fieldset>
      <fieldset data-actions="request_info publish_quote" hidden disabled>
        <label class="quote-message-field">Message visible par le client<textarea name="message" required maxlength="2000" rows="3"></textarea></label>
      </fieldset>
      <fieldset data-actions="plan_appointment" hidden disabled>
        <label class="quote-message-field">Prestataire ou lieu<input name="garage" required maxlength="120"></label>
        <label>Date<input name="date" type="date" required></label><label>Heure locale<input name="time" type="time" required></label>
      </fieldset>
      <button class="tool-btn" type="submit">Enregistrer</button><p role="status"></p>
    </form>`;
    const form = panel.querySelector('form');
    const fields = form.elements;
    fields.action.replaceChildren(...quote.actions.map(action => new Option(
      action === 'assign' && quote.assignee ? 'Me réaffecter le dossier' : labels[action], action)));
    const initial = { channel: quote.contact?.channel === 'phone' ? 'phone' : 'email', contact: quote.contact?.value,
      sector_kind: quote.sector?.kind, sector: quote.sector?.value, address: quote.address, make: quote.vehicle?.make,
      model: quote.vehicle?.model, year: quote.vehicle?.year, odometer: quote.vehicle?.odometer_km,
      garage: quote.appointment_preference?.professional_name, date: quote.appointment_preference?.date };
    for (const [key, value] of Object.entries(initial)) if (value != null) fields[key].value = value;
    const button = panel.querySelector('button');
    const feedback = panel.querySelector('[role="status"]');
    function showFields() {
      for (const group of form.querySelectorAll('fieldset')) group.hidden = group.disabled = !group.dataset.actions.split(' ').includes(fields.action.value);
      fields.contact.type = fields.channel.value === 'phone' ? 'tel' : 'email';
      button.textContent = labels[fields.action.value];
    }
    fields.action.onchange = fields.channel.onchange = showFields;
    showFields();
    form.onsubmit = async event => {
      event.preventDefault();
      if (button.disabled || firebase.auth().currentUser?.uid !== user.uid) return;
      const data = new FormData(form);
      const value = key => data.get(key)?.trim() || null;
      const action = value('action');
      const body = { id: quote.id, revision: quote.revision, action };
      if (action === 'save_details') {
        body.contact = { channel: value('channel'), value: value('contact') };
        body.location = { sector: { kind: value('sector_kind'), value: value('sector') }, service_address: value('address') };
        body.vehicle = { make: value('make'), model: value('model'), year: value('year') && Number(value('year')),
          odometer_km: value('odometer') && Number(value('odometer')) };
      }
      if (action === 'request_info' || action === 'publish_quote') body.message = value('message');
      if (action === 'plan_appointment') Object.assign(body, { garage: value('garage'), date: value('date'), time: value('time') });
      button.disabled = true;
      feedback.textContent = 'Enregistrement…';
      try {
        await adminRequest(user, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        await window.loadLocalQuotes(quote.id);
      } catch (error) {
        feedback.textContent = error.code === 'VALIDATION_FAILED'
          ? (error.field?.startsWith('customer.contact') ? 'Vérifie la coordonnée choisie. Tu peux la corriger dans les renseignements.' : 'Vérifie les renseignements saisis.')
          : ['REQUEST_CHANGED', 'ACTION_UNAVAILABLE'].includes(error.code) ? 'Le dossier a changé. Rafraîchis la liste avant de réessayer.'
          : 'Enregistrement impossible. Réessaie.';
        button.disabled = false;
      }
    };
    return panel;
  }
})();
