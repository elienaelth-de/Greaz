(function () {
  'use strict';
  if (!GreazEnvironment.local) return;

  const panel = document.getElementById('short-request');
  const form = document.getElementById('short-request-form');
  const fields = document.getElementById('short-request-fields');
  const title = document.getElementById('short-request-title');
  const descriptionLabel = document.querySelector('label[for="short-description"]');
  const vehicleHeading = document.getElementById('short-vehicle-heading');
  const vehicleHint = document.getElementById('short-vehicle-hint');
  const cancelEdit = document.getElementById('short-edit-cancel');
  const partnerCode = form.querySelector('.cc-partner-code');
  const feedback = document.getElementById('short-request-error');
  const submit = document.getElementById('short-request-submit');
  const submitLabel = document.getElementById('short-submit-label');
  const forgetAttempt = document.getElementById('short-forget-attempt');
  const draftFields = ['short-description', 'short-name', 'short-surname', 'short-phone', 'short-email',
    'short-channel', 'short-address', 'short-sector', 'short-make', 'short-model', 'short-year',
    'short-odometer', 'short-referral', 'short-price-amount', 'short-price-band'];
  const contactPreference = document.getElementById('short-contact-preference');
  const contactSummary = document.getElementById('short-contact-summary');
  const contactFields = document.getElementById('short-contact-fields');
  const nameInputs = ['firstName', 'lastName'].map(name => form.elements[name].closest('.cc-field'));
  const channelInputs = ['phone', 'email'].map(name => form.elements[name].closest('.cc-field'));
  const locationSummary = document.getElementById('short-location-summary');
  const locationFields = document.getElementById('short-location-fields');
  const locationHeading = document.getElementById('short-location-heading');
  const addressField = form.elements.address.closest('.cc-field');
  const vehiclePicker = document.getElementById('short-vehicle-picker');
  const vehicleChoice = document.getElementById('short-vehicle-choice');
  const vehicleSummary = document.getElementById('short-vehicle-summary');
  const vehicleFields = document.getElementById('short-vehicle-fields');
  const vehicleInputs = ['make', 'model', 'year', 'odometer'];
  const manual = ':manual';
  const mic = document.getElementById('short-mic');
  const receipt = document.getElementById('short-request-receipt');
  const receiptTitle = document.getElementById('short-receipt-title');
  const receiptProgress = document.getElementById('short-receipt-progress');
  const receiptReward = document.getElementById('short-receipt-reward');
  const receiptRefresh = document.getElementById('short-receipt-refresh');
  const receiptRefreshStatus = document.getElementById('short-receipt-refresh-status');
  const receiptManage = document.getElementById('short-receipt-manage');
  const priceContext = document.getElementById('short-price-context');
  const priceSummary = document.getElementById('short-price-summary');
  const currency = new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD' });
  document.getElementById('nav-request').hidden = false;
  document.getElementById('nav-legacy-request').hidden = true;
  document.getElementById('pc-local-vehicle').hidden = false;
  form.elements.mileageBand.replaceChildren(...Array.from(document.getElementById('pc-km').options, option => option.cloneNode(true)));
  const auth = firebase.auth();
  let pending = null;
  let sending = false;
  let referralLoaded = false;
  let entryPoint = 'home';
  let serviceRoute = null;
  let comparison = null;
  let profileApplied = false;
  let contactEdited = false;
  let locationEdited = false;
  let vehicles = new Map();
  let choice = manual;
  let manualVehicle = [];
  let draftVersion = 0;
  let editing = null;
  let formTrigger = null;
  let draftStore = null;
  let hasDraft = false;
  let restoredVehicle = null;
  let visitorDraftDeferred = false;
  const validationIssues = new Map();

  function clearReceipt() {
    receiptProgress.replaceChildren();
    receiptManage.replaceChildren();
    receiptManage.hidden = true;
    document.getElementById('short-receipt-reference').textContent = '';
    receiptReward.hidden = true;
    receiptReward.querySelector('strong').textContent = '';
    receiptRefresh.onclick = null;
    receiptRefresh.disabled = false;
    receiptRefreshStatus.textContent = '';
    GreazClaim.showReceipt(null);
  }

  function resetShortRequestSession(uid) {
    for (const service of [null, ...Object.keys(GreazDashboard.services)]) requestDraft(uid, service).clear();
    hasDraft = false;
    pending = null;
    formTrigger = null;
    resetDraft('home', null);
    clearReceipt();
    for (const block of [contactSummary, locationSummary, vehicleSummary]) block.querySelector('span').textContent = '';
    vehicleChoice.replaceChildren();
    panel.classList.remove('cc-reveal');
    panel.classList.add('cc-form-hidden');
    document.getElementById('cc-open-wrap').classList.remove('cc-gone');
    markRequestOpen(false);
    syncAttempt();
  }

  function persistDraft(open = !panel.classList.contains('cc-form-hidden')) {
    if (!draftStore || !hasDraft || !receipt.hidden || editing) return false;
    return draftStore.save({ values: GreazDrafts.capture(form, draftFields), category: form.elements.category.value,
      entryPoint, comparison, serviceRoute, vehicle: choice, pending, open });
  }

  function clearDraft() {
    draftStore?.clear();
    hasDraft = false;
  }

  function requestDraft(uid, service) {
    return GreazDrafts.openDraft(service ? 'demande-' + service : 'demande', uid || 'visitor');
  }

  function selectServiceDraft(point, context, service) {
    persistDraft(false);
    pending = null;
    hasDraft = false;
    resetDraft(point, context, service);
    draftStore = requestDraft(observedUid, serviceRoute);
    restoreDraft(false);
    syncAttempt();
  }

  function syncAttempt() {
    fields.disabled = Boolean(pending) || sending;
    updateDraftButton();
    submitLabel.textContent = pending ? 'Réessayer l’envoi' : 'Envoyer ma demande';
  }

  function updateDraftButton() {
    forgetAttempt.hidden = (!pending && !hasDraft) || sending || Boolean(editing);
    forgetAttempt.textContent = pending ? 'Oublier cet envoi sur cet appareil' : 'Effacer le brouillon';
  }

  function restoreDraft(restoreOpen = true) {
    const data = draftStore?.load();
    if (!data || (data.serviceRoute || null) !== serviceRoute) return;
    resetDraft(data.entryPoint || 'home', data.comparison || null, data.serviceRoute);
    GreazDrafts.restore(form, data.values);
    partnerCode.open = Boolean(form.elements.referral.value);
    form.elements.category.value = data.category || '';
    restoredVehicle = data.vehicle;
    contactEdited = locationEdited = referralLoaded = true;
    hasDraft = true;
    pending = data.pending?.uid === observedUid ? data.pending : null;
    updateContactPreference();
    syncAttempt();
    if (pending) feedback.textContent = 'En attente de confirmation. Réessaie le même envoi.';
    if (restoreOpen && data.open && panel.classList.contains('cc-form-hidden')) {
      document.getElementById('cc-open-wrap').classList.add('cc-gone');
      panel.classList.remove('cc-form-hidden');
      markRequestOpen(true);
    }
  }

  function recap(block, lines) {
    block.querySelector('span').textContent = lines.filter(Boolean).join(' · ');
    block.hidden = false;
  }

  function editContact(input = form.elements.firstName, focus = true) {
    contactEdited = true;
    contactSummary.hidden = true;
    contactFields.hidden = false;
    [...nameInputs, ...channelInputs].forEach(field => { field.hidden = false; });
    updateContactPreference();
    if (focus) input.focus();
  }

  function valuationSectorOnly() {
    return serviceRoute === 'evaluation' && Boolean(auth.currentUser);
  }

  function editLocation(input = valuationSectorOnly() ? form.elements.sector : form.elements.address, focus = true) {
    locationEdited = true;
    locationSummary.hidden = true;
    locationFields.hidden = false;
    addressField.hidden = valuationSectorOnly();
    if (focus) input.focus();
  }

  function readVehicle() {
    return vehicleInputs.map(name => form.elements[name].value);
  }

  function vehicleLabel(vehicle) {
    const identity = GreazVehicles.label(vehicle);
    return [identity || 'Véhicule enregistré', vehicle.plate && `plaque ${vehicle.plate}`, vehicle.km && `${vehicle.km} km`].filter(Boolean).join(' · ');
  }

  function showVehicle(value, { summarizeManual = false } = {}) {
    if (choice === manual) manualVehicle = readVehicle();
    choice = value;
    const selected = vehicles.get(value);
    const values = selected ? [selected.make, selected.model, selected.year, selected.km] : value === manual ? manualVehicle : [];
    vehicleInputs.forEach((name, index) => { form.elements[name].value = values[index] ?? ''; });
    const [make, model, year, km] = readVehicle();
    const hasSummary = Boolean(selected || (summarizeManual && (make || model || year || km)));
    vehicleFields.hidden = hasSummary || (!vehiclePicker.hidden && value === '');
    if (hasSummary) recap(vehicleSummary, [vehicleLabel({ make, model, year, km, plate: selected?.plate })]);
    else vehicleSummary.hidden = true;
  }

  function populateVehicleChoices() {
    const selectable = GreazVehicles.selectable(clientData.vehicles);
    vehicles = new Map(selectable.map(vehicle => [vehicle.vehicle_id, vehicle]));
    vehicleChoice.replaceChildren(new Option(serviceRoute === 'evaluation' ? 'Choisir un véhicule' : 'Aucun véhicule précisé', ''),
      ...selectable.map(vehicle => new Option(GreazVehicles.optionLabel(vehicle, selectable), vehicle.vehicle_id)),
      new Option(vehicles.size ? 'Saisir un autre véhicule' : 'Saisir un véhicule', manual));
    vehiclePicker.hidden = false;
  }

  function applyProfile() {
    if (pending || sending || !receipt.hidden || panel.classList.contains('cc-form-hidden')
      || !clientData || !auth.currentUser || clientUser?.uid !== auth.currentUser.uid) return;
    if (!contactEdited) {
      const contact = GreazContact.profileContact(clientData, auth.currentUser.email);
      form.elements.firstName.value = clientData.prenom || '';
      form.elements.lastName.value = clientData.nom || '';
      form.elements.phone.value = contact.phone || '';
      form.elements.email.value = contact.email || '';
      form.elements.channel.value = contact.channel || 'email';
      const name = form.elements.firstName.value.trim();
      if (name || contact.channel) {
        recap(contactSummary, [name && [name, form.elements.lastName.value.trim()].filter(Boolean).join(' '),
          contact.channel && form.elements[contact.channel].value]);
      } else contactSummary.hidden = true;
      contactFields.hidden = Boolean(name && contact.channel);
      nameInputs.forEach(field => { field.hidden = Boolean(name); });
      channelInputs.forEach(field => { field.hidden = Boolean(contact.channel); });
      updateContactPreference();
    }
    if (profileApplied) return;
    profileApplied = true;
    const defaultAddress = GreazDashboard.requestDefaultAddress(clientData);
    if (valuationSectorOnly()) {
      const sector = form.elements.sector;
      if (!sector.value.trim()) {
        const savedSector = GreazDashboard.profileSector(clientData);
        if (savedSector) {
          sector.value = savedSector;
          locationEdited = false;
        }
      }
      if (!locationEdited && sector.value) recap(locationSummary, [sector.value]);
      addressField.hidden = true;
      locationFields.hidden = !locationSummary.hidden;
    } else if (!locationEdited && defaultAddress) {
      form.elements.address.value = defaultAddress;
      recap(locationSummary, [defaultAddress, form.elements.sector.value]);
      addressField.hidden = true;
      locationFields.hidden = Boolean(form.elements.sector.value);
    }
    populateVehicleChoices();
    vehicleChoice.value = vehicles.has(restoredVehicle) ? restoredVehicle
      : restoredVehicle === manual || readVehicle().some(Boolean) || (serviceRoute === 'evaluation' && !vehicles.size)
        ? manual : '';
    showVehicle(vehicleChoice.value, { summarizeManual: Boolean(comparison) });
    restoredVehicle = null;
  }

  function resetDraft(point, context, service = null) {
    draftVersion++;
    editing = null;
    restoredVehicle = null;
    serviceRoute = Object.hasOwn(GreazDashboard.services, service) ? service : null;
    const support = GreazDashboard.services[serviceRoute];
    const valuation = serviceRoute === 'evaluation';
    title.textContent = support?.title || 'Demande de soumission';
    document.getElementById('short-need-group').hidden = Boolean(support);
    descriptionLabel.textContent = valuation ? 'Que veux-tu savoir sur la valeur de ton véhicule ?' : 'Décris en tes mots';
    vehicleHeading.textContent = valuation ? 'Véhicule à évaluer' : 'Ton véhicule';
    vehicleHint.textContent = valuation ? 'Marque, modèle et année requis' : 'Facultatif';
    for (const field of ['make', 'model', 'year']) form.elements[field].required = valuation;
    form.elements.description.placeholder = support?.prompt || 'Ex. quand je freine, ça fait un bruit de grincement…';
    clearValidation();
    cancelEdit.hidden = true;
    partnerCode.hidden = false;
    partnerCode.open = false;
    submitLabel.textContent = 'Envoyer ma demande';
    form.reset();
    profileApplied = contactEdited = locationEdited = false;
    vehicles = new Map();
    choice = manual;
    contactSummary.hidden = locationSummary.hidden = vehicleSummary.hidden = vehiclePicker.hidden = true;
    contactFields.hidden = locationFields.hidden = addressField.hidden = vehicleFields.hidden = false;
    if (valuationSectorOnly()) {
      addressField.hidden = true;
      locationHeading.textContent = 'Secteur de l’évaluation';
    } else {
      locationHeading.textContent = 'Ton Adresse';
    }
    [...nameInputs, ...channelInputs].forEach(field => { field.hidden = false; });
    entryPoint = point;
    comparison = context;
    priceContext.hidden = !context;
    priceSummary.textContent = '';
    if (context) {
      priceSummary.textContent = `${context.repairLabel} · Fourchette indicative : ${currency.format(context.min)} à ${currency.format(context.max)}`;
      form.elements.category.value = context.category;
      form.elements.description.value = context.repairLabel;
      form.elements.sector.value = context.city;
      form.elements.make.value = context.make;
      form.elements.model.value = context.model;
      form.elements.year.value = context.year;
      form.elements.odometer.value = context.odometer ?? '';
      form.elements.checkedPrice.value = context.price;
      form.elements.mileageBand.value = context.mileageBand;
    }
    referralLoaded = false;
    feedback.textContent = '';
    receipt.hidden = true;
    form.hidden = false;
    manualVehicle = readVehicle();
    if (context) showVehicle(manual, { summarizeManual: true });
    updateContactPreference();
  }

  let observedUid;
  const authReady = new Promise((resolve, reject) => auth.onAuthStateChanged(user => {
    const uid = user?.uid ?? null;
    if (observedUid !== uid) {
      visitorDraftDeferred = Boolean(observedUid && !uid);
      if (observedUid) resetShortRequestSession(observedUid);
      else if (observedUid === null && pending) clearDraft();
      // A guest receipt can stay visible during the account-claim flow.
      if (observedUid === null && receipt.hidden) {
        hasDraft = false;
        pending = null;
        resetDraft(entryPoint === 'price_checker' ? 'home' : entryPoint, null, serviceRoute);
      }
      observedUid = uid;
      const route = greazRoute();
      const service = Object.hasOwn(GreazDashboard.services, route) ? route : null;
      const oldStore = requestDraft(uid, null);
      const oldDraft = oldStore.load();
      if (Object.hasOwn(GreazDashboard.services, oldDraft?.serviceRoute)) {
        const target = requestDraft(uid, oldDraft.serviceRoute);
        if (target.load() || target.save(oldDraft)) oldStore.clear();
      }
      if (receipt.hidden && service !== serviceRoute) resetDraft(clientUser ? 'account' : 'home', null, service);
      draftStore = requestDraft(uid, service);
      if (receipt.hidden && !hasDraft && !visitorDraftDeferred) restoreDraft(greazQuoteRoute(greazRoute()));
      syncAttempt();
      if (hasDraft && !pending) persistDraft();
    }
    applyProfile();
    resolve();
  }, reject));

  function updateContactPreference() {
    contactPreference.hidden = channelInputs[0].hidden || !(form.elements.phone.value.trim() && form.elements.email.value.trim());
  }

  function chosenChannel() {
    return GreazContact.preferredChannel({
      phone: form.elements.phone.value, email: form.elements.email.value, preference: form.elements.channel.value
    });
  }

  function makeSubmission(channel) {
    const values = new FormData(form);
    const value = name => values.get(name)?.trim() || null;
    const number = name => value(name) === null ? null : Number(value(name));
    const sector = value('sector');
    const other = channel === 'email' ? 'phone' : 'email';
    const secondary = value(other);
    const entry = { point: entryPoint, referral_code: value('referral') };
    if (comparison) {
      entry.price_check = {
        repair: comparison.repair, repair_label: comparison.repairLabel,
        amount: number('checkedPrice'), range_min: comparison.min, range_max: comparison.max,
        source: comparison.source, mileage_band: value('mileageBand')
      };
    }
    return {
      schema_version: 1,
      submission_id: crypto.randomUUID(),
      kind: GreazDashboard.services[serviceRoute]?.kind || 'quotation',
      entry,
      customer: {
        first_name: value('firstName'),
        last_name: value('lastName'),
        contact: { channel, value: value(channel) },
        secondary_contact: secondary ? { channel: other, value: secondary } : null
      },
      need: { category: value('category'), description: value('description') },
      location: {
        sector: { kind: /\d/.test(sector) ? 'postal_code' : 'city', value: sector },
        service_address: valuationSectorOnly() ? null : value('address')
      },
      vehicle: { vehicle_id: vehicles.has(choice) ? choice : editing?.vehicleId ?? null,
        make: value('make'), model: value('model'), year: number('year'), odometer_km: number('odometer') }
    };
  }

  function renderReceiptProgress(request) {
    GreazRequestProgress.render(receiptProgress, request);
    const points = request.reward?.points;
    receiptReward.hidden = !(Number.isSafeInteger(points) && points > 0);
    receiptReward.querySelector('strong').textContent = receiptReward.hidden ? '' : `+${points} points Greaz`;
  }

  function showReceipt(request, claim, submitted, user, modified = false) {
    form.hidden = true;
    receipt.hidden = false;
    receiptTitle.textContent = modified ? 'Demande modifiée !' : 'Demande envoyée !';
    document.getElementById('short-receipt-reference').textContent = request.public_reference;
    GreazClaim.showReceipt(claim, submitted);
    const version = draftVersion;
    const isCurrent = () => version === draftVersion && !receipt.hidden && (!user || auth.currentUser?.uid === user.uid);
    function render(current) {
      renderReceiptProgress(current);
      GreazRequestProgress.bindManage(receiptManage, current, user, {
        open: data => { if (isCurrent()) window.editShortRequest(data, user, claim, submitted); },
        deleted: () => {
          if (!isCurrent()) return;
          ccCloseForm();
          toast('Demande supprimée.', 'ok');
          if (document.getElementById('acc-demandes')) loadClientDemandes();
        }
      });
    }
    render(request);
    GreazRequestProgress.bindRefresh(receiptRefresh, receiptRefreshStatus, async () => {
      const current = await GreazRequestProgress.fetchStatus(request.request_id, user);
      if (!isCurrent()) return false;
      render(current);
    });
    receiptTitle.focus({ preventScroll: true });
  }

  window.editShortRequest = function ({ request, details }, user, claim, submitted) {
    if (sending || pending || (user && auth.currentUser?.uid !== user.uid)) {
      toast('Termine l’envoi en cours avant de modifier une demande.', 'err');
      return false;
    }
    rememberFormTrigger();
    const service = request.entry_point === 'maintenance_simulator' ? null :
      Object.keys(GreazDashboard.services).find(route => GreazDashboard.services[route].kind === request.service_kind);
    navigateGreaz(service || 'soumission', { display:false });
    draftStore = requestDraft(observedUid, service);
    resetDraft('home', null, service);
    const { customer, need, location, vehicle } = details;
    editing = { request, user, claim, submitted, vehicleId: vehicle?.vehicle_id };
    updateDraftButton();
    profileApplied = true;
    title.textContent = 'Modifier ma demande';
    cancelEdit.hidden = false;
    partnerCode.hidden = true;
    submitLabel.textContent = 'Enregistrer les modifications';
    const changes = {
      firstName: customer.first_name, lastName: customer.last_name, channel: customer.contact.channel,
      [customer.contact.channel]: customer.contact.value,
      ...(customer.secondary_contact ? { [customer.secondary_contact.channel]: customer.secondary_contact.value } : {}),
      category: need.category, description: need.description, address: location.service_address, sector: location.sector.value,
      make: vehicle?.make, model: vehicle?.model, year: vehicle?.year, odometer: vehicle?.odometer_km
    };
    for (const [name, value] of Object.entries(changes)) form.elements[name].value = value ?? '';
    if (user && clientData && clientUser?.uid === user.uid) {
      populateVehicleChoices();
      choice = vehicles.has(vehicle?.vehicle_id) ? vehicle.vehicle_id : vehicle ? manual : '';
      vehicleChoice.value = choice;
      manualVehicle = choice === manual ? readVehicle() : [];
      vehicleFields.hidden = choice === '';
    }
    updateContactPreference();
    document.getElementById('cc-open-wrap').classList.add('cc-gone');
    panel.classList.remove('cc-form-hidden');
    panel.classList.add('cc-reveal');
    markRequestOpen(true);
    panel.scrollIntoView({ block: 'center' });
    title.focus({ preventScroll: true });
    return true;
  };

  async function saveEdit(channel) {
    const attempt = editing;
    const { customer, need, location, vehicle } = makeSubmission(channel);
    sending = true;
    fields.disabled = submit.disabled = cancelEdit.disabled = true;
    feedback.textContent = '';
    submitLabel.textContent = 'Enregistrement…';
    try {
      const { request } = await GreazRequestProgress.manage(attempt.request.request_id, attempt.user, 'PATCH',
        { revision: attempt.request.revision, customer, need, location, vehicle });
      if (editing !== attempt) return;
      editing = null;
      showReceipt(request, attempt.claim, { customer }, attempt.user, true);
      if (document.getElementById('acc-demandes')) loadClientDemandes();
    } catch (error) {
      if (editing !== attempt) return;
      fields.disabled = false;
      if (error.code === 'VALIDATION_FAILED') {
        const input = showValidationError(error.field, channel);
        if (input) GreazAccess.revealField(input);
      }
      else if (error.code === 'VEHICLE_NOT_AUTHORIZED') feedback.textContent = 'Choisis un véhicule encore accessible dans ton profil.';
      else feedback.textContent = GreazRequestProgress.manageMessage(error);
    } finally {
      sending = fields.disabled = submit.disabled = cancelEdit.disabled = false;
      if (editing) submitLabel.textContent = 'Enregistrer les modifications';
      else syncAttempt();
    }
  }

  function showValidationError(field, channel) {
    const contactMessage = name => name === 'phone' ? 'Entre un numéro canadien valide à 10 chiffres.' : 'Entre une adresse courriel valide.';
    const secondary = channel === 'phone' ? 'email' : 'phone';
    const inputs = {
      need: ['short-description', 'Décris le problème ou choisis une catégorie.'],
      'need.description': ['short-description', 'Limite la description à 2 000 caractères.'],
      'location.sector.value': ['short-sector', 'Entre une ville ou un code postal canadien valide.'],
      'customer.first_name': ['short-name', 'Entre ton prénom.'],
      'customer.last_name': ['short-surname', 'Limite le nom à 80 caractères.'],
      'location.service_address': ['short-address', 'Limite l’adresse à 500 caractères.'],
      'entry.referral_code': ['short-referral', 'Utilise seulement des lettres, des chiffres, un tiret ou un trait de soulignement.'],
      'entry.price_check.amount': ['short-price-amount', 'Entre un prix admissible en dollars.'],
      'entry.price_check.mileage_band': ['short-price-band', 'Choisis une tranche de kilométrage.'],
      'customer.contact.value': ['short-' + channel, contactMessage(channel)],
      'customer.secondary_contact.value': ['short-' + secondary, contactMessage(secondary)],
      'vehicle.make': ['short-make', 'Limite la marque à 80 caractères.'],
      'vehicle.model': ['short-model', 'Limite le modèle à 80 caractères.'],
      'vehicle.year': ['short-year', 'Entre une année comprise entre 1900 et 2100.'],
      'vehicle.odometer_km': ['short-odometer', 'Entre un kilométrage entier entre 0 et 2 000 000 km.']
    };
    const issue = inputs[field];
    if (!issue) {
      feedback.textContent = 'Vérifie les renseignements saisis, puis réessaie.';
      return null;
    }
    const [id, message] = issue;
    const input = document.getElementById(id);
    if(id === 'short-referral') partnerCode.open = true;
    reportValidation([input], message);
    return input;
  }

  function reportValidation(inputs, message, anchor = inputs[0]) {
    revealInput(inputs[0]);
    validationIssues.set(anchor, inputs);
    GreazAccess.setError(inputs, message, anchor);
  }

  function clearValidation(changed) {
    for (const [anchor, fields] of validationIssues) {
      if (changed && !fields.includes(changed) && !anchor.contains(changed)) continue;
      GreazAccess.setError(fields, '', anchor);
      validationIssues.delete(anchor);
    }
  }

  function revealInput(input) {
    if (contactFields.contains(input)) editContact(input, false);
    if (locationFields.contains(input)) editLocation(input, false);
    if (vehicleFields.contains(input)) {
      vehicleSummary.hidden = true;
      vehicleFields.hidden = false;
    }
  }

  function checkForm(channel) {
    const { category, description, firstName, phone, email, sector } = form.elements;
    if (serviceRoute && !description.value.trim()) {
      reportValidation([description], 'Décris brièvement ce que tu cherches.');
      return [description, 'problem'];
    }
    if (!category.value && !description.value.trim()) {
      const group = document.getElementById('short-need-group');
      reportValidation([group, ...category, description], 'Choisis une catégorie ou décris le problème.', group);
      return [category[0], 'problem'];
    }
    if (!firstName.value.trim()) return [showValidationError('customer.first_name', channel), 'identity'];
    if (!channel) {
      reportValidation([phone, email], 'Indique ton numéro de téléphone ou ton courriel.', contactFields);
      return [phone, 'contact'];
    }
    const issue = phone.value.trim() && !GreazContact.phone(phone.value) ? 'phone'
      : email.value.trim() && (email.validity.typeMismatch || !GreazContact.email(email.value)) ? 'email' : null;
    if (issue) return [showValidationError(issue === channel ? 'customer.contact.value' : 'customer.secondary_contact.value', channel), 'contact'];
    if (!sector.value.trim()) {
      reportValidation([sector], 'Entre ta ville ou ton code postal.');
      return [sector, 'location'];
    }
    if (serviceRoute === 'evaluation') {
      if (!vehiclePicker.hidden && choice === '') {
        reportValidation([vehicleChoice], 'Choisis le véhicule à évaluer ou sélectionne la saisie manuelle.');
        return [vehicleChoice, 'vehicle'];
      }
      const missing = ['make', 'model', 'year'].find(field => !form.elements[field].value.trim());
      if (missing) {
        const input = form.elements[missing];
        reportValidation([input], 'Indique la marque, le modèle et l’année du véhicule à évaluer.');
        return [input, 'vehicle'];
      }
    }
    const invalidNumber = [...form.querySelectorAll('input[type="number"]')].find(input => !input.validity.valid);
    if (invalidNumber) {
      reportValidation([invalidNumber], invalidNumber.validationMessage);
      return [invalidNumber, 'vehicle'];
    }
    return null;
  }

  const requestMetricEntries = new Map([
    ['home','request_home'], ['account','request_account'], ['price_checker','request_price_checker'],
    ['client_drawer','request_client_drawer']
  ]);
  const requestMetricEntry = () => requestMetricEntries.get(entryPoint) || 'concierge';

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (sending) return;
    const channel = pending?.channel ?? chosenChannel();
    const metricEntry = requestMetricEntry();
    if (!editing) greazMeasure(metricEntry, 'submit_attempted', channel);
    clearValidation();
    feedback.textContent = '';
    const issue = pending ? null : checkForm(channel);
    if (issue) {
      if (!editing) greazMeasure(metricEntry, 'validation_failed', channel || 'unknown', issue[1]);
      GreazAccess.revealField(issue[0]);
      return;
    }
    if (editing) { ccStopMic(); await saveEdit(channel); return; }
    ccStopMic();
    if (!navigator.onLine && !pending) {
      hasDraft = true;
      feedback.textContent = persistDraft() ? 'Hors connexion. Ton brouillon est conservé dans cet onglet.'
        : 'Hors connexion. Garde cet onglet ouvert pour conserver ta saisie.';
      updateDraftButton();
      return;
    }
    sending = true;
    submit.disabled = true;
    submitLabel.textContent = 'Envoi en cours…';
    feedback.textContent = '';
    let invalidInput = null;
    let acknowledged = false;
    const version = draftVersion;

    try {
      const body = pending?.body ?? JSON.stringify(makeSubmission(channel));
      fields.disabled = true;
      await authReady;
      if (version !== draftVersion) return;
      const user = auth.currentUser;
      const session = captureClientSession();
      if (!isClientSession(session)) return;
      const uid = user?.uid ?? null;
      if (!pending) pending = { uid, channel, body, attempted: false };
      if (pending.uid !== uid) {
        feedback.textContent = 'Rétablis la session utilisée au premier envoi pour reprendre cette demande.';
        return;
      }
      if (!user && !pending.attempted) {
        const response = await sendClientRequest({ session, guestSession:true, timeout:10000 });
        if (!response.ok) throw new Error('Session indisponible');
      }
      const response = await sendClientRequest({
        session, user, method:'POST', body,
        beforeSend: () => {
          if (version !== draftVersion) return false;
          pending.attempted = true;
          hasDraft = true;
          persistDraft();
          return true;
        }
      });
      const result = await response.json();
      if (version !== draftVersion) return;
      if (response.ok && result.request?.public_reference) {
        acknowledged = true;
        const status = { received: 'nouveau', awaiting_membership: 'attente_abonnement' }[result.request.state];
        greazMeasure(metricEntry, 'record_saved', channel, 'unknown', status);
        showReceipt(result.request, result.claim, JSON.parse(pending.body), user);
        if (user && document.getElementById('acc-demandes')) loadClientDemandes();
        pending = null;
        clearDraft();
      } else if (response.status === 422) {
        greazMeasure(metricEntry, 'validation_failed', channel);
        pending = null;
        invalidInput = showValidationError(result.error?.field, channel);
      } else if (result.error?.code === 'VEHICLE_NOT_AUTHORIZED') {
        pending = null;
        vehicleChoice.selectedOptions[0]?.remove();
        vehicles.delete(choice);
        manualVehicle = readVehicle();
        vehicleChoice.value = manual;
        showVehicle(manual);
        feedback.textContent = 'Ce véhicule n’est plus accessible dans ton profil. Choisis-en un autre ou conserve la saisie manuelle.';
        invalidInput = vehicleChoice;
      } else if (response.status === 429) {
        feedback.textContent = 'Trop de demandes pour le moment. Attends une minute, puis réessaie.';
      } else if (response.status === 428) {
        feedback.textContent = 'La session de cet envoi a expiré. La réception ne peut pas être vérifiée.';
      } else if (response.status === 409) {
        feedback.textContent = 'Cette référence d’envoi est associée à une autre demande. Sa réception ne peut pas être vérifiée ici.';
      } else {
        throw new Error('Accusé indisponible');
      }
    } catch {
      if (version !== draftVersion) return;
      if (!acknowledged) greazMeasure(metricEntry, 'record_failed', channel);
      if (pending && !pending.attempted) pending = null;
      feedback.textContent = pending && !persistDraft()
        ? 'En attente de confirmation. Garde cet onglet ouvert pour réessayer le même envoi.'
        : 'La réception n’a pas pu être confirmée. Réessaie depuis ce formulaire.';
    } finally {
      sending = false;
      submit.disabled = false;
      syncAttempt();
      persistDraft();
      if (invalidInput) GreazAccess.revealField(invalidInput);
      if (version !== draftVersion) applyProfile();
    }
  });

  form.addEventListener('input', event => clearValidation(event.target));
  function rememberInput() {
    if (sending || pending || editing) return;
    hasDraft = true;
    persistDraft();
    updateDraftButton();
  }
  form.addEventListener('input', rememberInput);
  form.addEventListener('change', rememberInput);
  window.addEventListener('pagehide', () => persistDraft());
  window.addEventListener('greaz:before-reload', () => persistDraft());
  forgetAttempt.onclick = () => {
    pending = null;
    clearDraft();
    resetDraft(clientUser ? 'account' : 'home', null, greazRoute());
    syncAttempt();
    applyProfile();
    title.focus();
  };
  contactFields.addEventListener('input', () => { contactEdited = true; });
  locationFields.addEventListener('input', () => { locationEdited = true; });
  document.getElementById('short-edit-contact').onclick = () => editContact();
  document.getElementById('short-edit-location').onclick = () => editLocation();
  document.getElementById('short-edit-vehicle').onclick = () => {
    vehicleSummary.hidden = true;
    vehicleFields.hidden = false;
    form.elements.make.focus();
  };
  vehicleChoice.addEventListener('change', () => {
    if (editing) editing.vehicleId = null;
    showVehicle(vehicleChoice.value);
  });
  cancelEdit.onclick = () => {
    const previous = editing;
    if (!previous) return;
    if (previous.submitted) {
      resetDraft('home', null, serviceRoute);
      showReceipt(previous.request, previous.claim, previous.submitted, previous.user);
    } else {
      ccCloseForm();
      openAccount();
    }
  };
  form.elements.phone.addEventListener('input', updateContactPreference);
  form.elements.email.addEventListener('input', updateContactPreference);
  mic.addEventListener('click', () => {
    feedback.textContent = '';
    ccToggleMic(mic.id, 'short-mic-label', 'short-description', message => { feedback.textContent = message; });
  });
  document.getElementById('short-request-new').addEventListener('click', () => {
    resetDraft(entryPoint === 'price_checker' ? 'home' : entryPoint, null, serviceRoute);
    prefillReferral();
    applyProfile();
    title.focus();
  });

  function prefillReferral() {
    if (referralLoaded) return;
    const code = getReferralCode();
    if (/^[A-Za-z0-9_-]{1,32}$/.test(code)) {
      form.elements.referral.value = code;
      partnerCode.open = true;
    }
    referralLoaded = true;
  }

  function rememberFormTrigger(trigger = document.activeElement) {
    if (panel.classList.contains('cc-form-hidden') && !panel.contains(document.activeElement)) {
      formTrigger = trigger;
    }
  }

  window.openShortRequest = function (point = 'home', context = null, vehicleId = null, trigger, service = null) {
    rememberFormTrigger(trigger);
    if (visitorDraftDeferred || serviceRoute !== service) {
      visitorDraftDeferred = false;
      selectServiceDraft(point, context, service);
    }
    if (!pending && !sending && !hasDraft) {
      if (vehicleId && receipt.hidden && !comparison && serviceRoute === service) entryPoint = point;
      else if (vehicleId || entryPoint !== point || comparison !== context || serviceRoute !== service) resetDraft(point, context, service);
    }
    prefillReferral();
    updateContactPreference();
    panel.classList.remove('cc-form-hidden');
    panel.classList.add('cc-reveal');
    applyProfile();
    if (hasDraft && !pending && !sending && context && comparison !== context) {
      feedback.textContent = 'Un brouillon est ouvert. Termine-le ou efface-le pour partir de ce comparatif.';
    }
    if (vehicleId && (pending || sending)) {
      if (choice !== vehicleId) feedback.textContent = 'Termine l’envoi en cours avant de choisir un autre véhicule.';
    } else if (vehicleId && profileApplied && clientUser?.uid === auth.currentUser?.uid) {
      populateVehicleChoices();
      if (vehicles.has(vehicleId)) {
        vehicleChoice.value = vehicleId;
        if (choice !== vehicleId) showVehicle(vehicleId);
      } else {
        vehicleChoice.value = vehicles.has(choice) || choice === manual ? choice : '';
        if (vehicleChoice.value !== choice) showVehicle(vehicleChoice.value);
        feedback.textContent = 'Ce véhicule n’est plus dans ton profil. Tu peux en choisir un autre.';
      }
    }
    if (receipt.hidden && !editing) greazMeasure(requestMetricEntry(), 'flow_started');
    (receipt.hidden ? title : receiptTitle).focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'center' });
  };
  window.closeShortRequest = function () {
    const restoreFocus = panel.contains(document.activeElement);
    panel.classList.add('cc-form-hidden');
    panel.classList.remove('cc-reveal');
    if (editing) {
      resetDraft('home', null, serviceRoute);
      restoreDraft();
      panel.classList.add('cc-form-hidden');
    } else if (hasDraft) persistDraft(false);
    else if (!pending && !sending) resetDraft('home', null, serviceRoute);
    if (restoreFocus) {
      const trigger = formTrigger?.tabIndex >= 0 && formTrigger.getClientRects().length
        ? formTrigger : document.querySelector('.cc-open-btn');
      trigger?.focus();
    }
    formTrigger = null;
  };
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    ccCloseForm();
  });
  window.refreshShortRequestProfile = applyProfile;
  window.resetShortRequestSession = resetShortRequestSession;
})();
