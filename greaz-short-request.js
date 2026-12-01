(function () {
  'use strict';
  if (!GreazEnvironment.local) return;

  const panel = document.getElementById('short-request');
  const form = document.getElementById('short-request-form');
  const fields = document.getElementById('short-request-fields');
  const title = document.getElementById('short-request-title');
  const feedback = document.getElementById('short-request-error');
  const submit = document.getElementById('short-request-submit');
  const submitLabel = document.getElementById('short-submit-label');
  const contactPreference = document.getElementById('short-contact-preference');
  const mic = document.getElementById('short-mic');
  const receipt = document.getElementById('short-request-receipt');
  const receiptTitle = document.getElementById('short-receipt-title');
  const priceContext = document.getElementById('short-price-context');
  const priceSummary = document.getElementById('short-price-summary');
  const currency = new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD' });
  document.getElementById('nav-request').hidden = false;
  document.getElementById('nav-legacy-request').hidden = true;
  document.getElementById('pc-local-vehicle').hidden = false;
  form.elements.mileageBand.replaceChildren(...Array.from(document.getElementById('pc-km').options, option => option.cloneNode(true)));
  const auth = firebase.auth();
  const authReady = new Promise((resolve, reject) => {
    const unsubscribe = auth.onAuthStateChanged(() => {
      unsubscribe();
      resolve();
    }, reject);
  });
  let pending = null;
  let sending = false;
  let referralLoaded = false;
  let entryPoint = 'home';
  let comparison = null;

  function resetDraft(point, context) {
    form.reset();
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
    updateContactPreference();
  }

  function updateContactPreference() {
    contactPreference.hidden = !(form.elements.phone.value.trim() && form.elements.email.value.trim());
  }

  function chosenChannel() {
    const phone = form.elements.phone.value.trim();
    const email = form.elements.email.value.trim();
    if (phone && email) return form.elements.channel.value;
    if (phone) return 'phone';
    return email ? 'email' : null;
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
      kind: 'quotation',
      entry,
      customer: {
        first_name: value('firstName'),
        contact: { channel, value: value(channel) },
        secondary_contact: secondary ? { channel: other, value: secondary } : null
      },
      need: { category: value('category'), description: value('description') },
      location: {
        sector: { kind: /\d/.test(sector) ? 'postal_code' : 'city', value: sector },
        service_address: value('address')
      },
      vehicle: { make: value('make'), model: value('model'), year: number('year'), odometer_km: number('odometer') }
    };
  }

  function showReceipt(request) {
    form.hidden = true;
    receipt.hidden = false;
    receiptTitle.textContent = request.label;
    document.getElementById('short-receipt-reference').textContent = `Référence ${request.public_reference}`;
    const next = document.getElementById('short-receipt-next');
    if (request.state === 'awaiting_membership') {
      next.textContent = 'Ta demande est enregistrée. Une adhésion active est nécessaire pour qu’elle soit traitée.';
    } else if (request.state === 'eligibility_check') {
      next.textContent = 'Ta demande est enregistrée. La prochaine étape est de vérifier son admissibilité.';
    } else {
      const contact = request.contact.channel === 'phone' ? 'par téléphone' : 'par courriel';
      next.textContent = request.missing.includes('vehicle')
        ? `Prochaine étape : préciser ton véhicule ${contact} pour préparer la soumission.`
        : `Prochaine étape : examiner ta demande et te recontacter ${contact}.`;
    }
    receiptTitle.focus({ preventScroll: true });
  }

  function showValidationError(field, channel) {
    const inputs = {
      need: 'short-description', 'need.description': 'short-description',
      'location.sector.value': 'short-sector', 'customer.first_name': 'short-name',
      'location.service_address': 'short-address', 'entry.referral_code': 'short-referral',
      'entry.price_check.amount': 'short-price-amount', 'entry.price_check.mileage_band': 'short-price-band',
      'customer.contact.value': `short-${channel}`,
      'customer.secondary_contact.value': channel === 'phone' ? 'short-email' : 'short-phone',
      'vehicle.make': 'short-make', 'vehicle.model': 'short-model',
      'vehicle.year': 'short-year', 'vehicle.odometer_km': 'short-odometer'
    };
    feedback.textContent = 'Vérifie le champ indiqué, puis réessaie.';
    return document.getElementById(inputs[field]);
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (sending) return;
    const channel = pending?.channel ?? chosenChannel();
    greazMeasure('concierge', 'submit_attempted', channel);
    if (!pending && !form.elements.category.value && !form.elements.description.value.trim()) {
      greazMeasure('concierge', 'validation_failed', channel, 'problem');
      feedback.textContent = 'Choisis une catégorie ou décris le problème.';
      document.getElementById('short-category').focus();
      return;
    }
    if (!channel) {
      greazMeasure('concierge', 'validation_failed', 'unknown', 'contact');
      feedback.textContent = 'Indique ton numéro de téléphone ou ton courriel.';
      form.elements.phone.focus();
      return;
    }
    ccStopMic();
    sending = true;
    submit.disabled = true;
    submitLabel.textContent = 'Envoi en cours…';
    feedback.textContent = '';
    let invalidInput = null;

    try {
      const body = pending?.body ?? JSON.stringify(makeSubmission(channel));
      fields.disabled = true;
      await authReady;
      const user = auth.currentUser;
      const uid = user?.uid ?? null;
      if (!pending) pending = { uid, channel, body, attempted: false };
      if (pending.uid !== uid) {
        feedback.textContent = 'Rétablis la session utilisée au premier envoi pour reprendre cette demande.';
        return;
      }
      const headers = { 'Content-Type': 'application/json' };
      if (user) {
        headers.Authorization = `Bearer ${await user.getIdToken()}`;
      } else if (!pending.attempted) {
        const session = await fetch('/__test/request-session', { signal: AbortSignal.timeout(10000) });
        if (!session.ok) throw new Error('Session indisponible');
      }
      pending.attempted = true;
      const response = await fetch('/__test/requests', {
        method: 'POST', headers, body: pending.body, signal: AbortSignal.timeout(15000)
      });
      const result = await response.json();
      if (response.ok && result.request?.public_reference) {
        showReceipt(result.request);
        const status = { received: 'nouveau', awaiting_membership: 'attente_abonnement' }[result.request.state];
        greazMeasure('concierge', 'record_saved', channel, 'unknown', status);
        pending = null;
      } else if (response.status === 422) {
        greazMeasure('concierge', 'validation_failed', channel);
        pending = null;
        invalidInput = showValidationError(result.error?.field, channel);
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
      greazMeasure('concierge', 'record_failed', channel);
      if (pending && !pending.attempted) pending = null;
      feedback.textContent = 'La réception n’a pas pu être confirmée. Réessaie avec les mêmes renseignements.';
    } finally {
      sending = false;
      fields.disabled = Boolean(pending);
      submit.disabled = false;
      submitLabel.textContent = pending ? 'Réessayer l’envoi' : 'Envoyer ma demande';
      invalidInput?.focus();
    }
  });

  form.elements.phone.addEventListener('input', updateContactPreference);
  form.elements.email.addEventListener('input', updateContactPreference);
  mic.addEventListener('click', () => {
    feedback.textContent = '';
    ccToggleMic(mic.id, 'short-mic-label', 'short-description', message => { feedback.textContent = message; });
  });
  document.getElementById('short-request-new').addEventListener('click', () => {
    resetDraft(entryPoint === 'price_checker' ? 'home' : entryPoint, null);
    prefillReferral();
    title.focus();
  });

  function prefillReferral() {
    if (referralLoaded) return;
    const code = getReferralCode();
    if (/^[A-Za-z0-9_-]{1,32}$/.test(code)) form.elements.referral.value = code;
    referralLoaded = true;
  }

  window.openShortRequest = function (point = 'home', context = null) {
    if (!pending && !sending && (entryPoint !== point || comparison !== context)) resetDraft(point, context);
    prefillReferral();
    updateContactPreference();
    panel.classList.remove('cc-form-hidden');
    panel.classList.add('cc-reveal');
    if (receipt.hidden) greazMeasure('concierge', 'flow_started');
    (receipt.hidden ? title : receiptTitle).focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'center' });
  };
  window.closeShortRequest = function () {
    panel.classList.add('cc-form-hidden');
    panel.classList.remove('cc-reveal');
    if (!pending && !sending) resetDraft('home', null);
  };
})();
