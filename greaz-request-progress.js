(function (root) {
  'use strict';

  const requests = {
    received: { label: 'Demande reçue', next: 'Greaz va examiner ta demande.' },
    needs_information: { label: 'En attente de renseignements', next: 'Prépare les précisions sur ta demande pour les transmettre à Greaz.' },
    awaiting_membership: { label: 'En attente d’adhésion', next: 'Une adhésion active est nécessaire pour que Greaz traite cette demande.' },
    eligibility_check: { label: 'Admissibilité à vérifier', next: 'Greaz doit vérifier si la demande peut être prise en charge.' },
    ready_for_quote: { label: 'Prête à chiffrer', next: 'La prochaine étape est la préparation des options.' },
    processing: { label: 'En traitement', next: 'Consulte le suivi pour voir les options quand elles seront prêtes.' },
    proposal_available: { label: 'Options prêtes', next: 'Examine les options communiquées par Greaz avant de choisir la suite.' },
    failed: { label: 'Traitement interrompu', next: 'Communique ta référence à Greaz pour voir comment reprendre la demande.' },
    closed: { label: 'Demande fermée', next: 'Si tu as encore besoin d’aide, ouvre une nouvelle demande.' },
    unknown: { label: 'État à vérifier', next: 'Actualise le suivi. Si l’état reste incertain, communique ta référence à Greaz.' }
  };
  const pendingAppointment = { label: 'En attente de confirmation', next: 'Attends la confirmation avant de te rendre au garage.' };
  const appointments = {
    none: null,
    requested: pendingAppointment,
    pending: pendingAppointment,
    confirmed: { label: 'Confirmé', next: 'Consulte les détails dans tes rendez-vous ou dans la confirmation reçue.' },
    completed: { label: 'Terminé', next: 'Retrouve les détails dans tes rendez-vous.' },
    cancelled: { label: 'Annulé', next: 'Communique avec Greaz si tu veux reprendre rendez-vous.' },
    failed: { label: 'Échec de la réservation', next: 'Communique avec Greaz pour convenir de la suite.' },
    unknown: { label: 'État à vérifier', next: 'Vérifie le statut avec Greaz avant de te rendre au garage.' }
  };
  const legacyStages = {
    nouveau: 'received', attente_informations: 'needs_information', attente_abonnement: 'awaiting_membership',
    admissibilite_a_verifier: 'eligibility_check', en_traitement: 'processing', traite: 'proposal_available', echec: 'failed', ferme: 'closed'
  };
  const legacyAppointments = { en_attente: 'pending', confirme: 'confirmed', termine: 'completed', annule: 'cancelled', echec: 'failed' };

  function describeAppointment(state, serviceType) {
    const status = Object.hasOwn(appointments, state) ? appointments[state] : appointments.unknown;
    if (status === pendingAppointment && ['mobile', 'mecanicien'].includes(serviceType)) {
      return { ...status, next: 'Attends la confirmation avant de prévoir la visite du prestataire.' };
    }
    return status;
  }

  function describeRequest(summary) {
    const state = Object.hasOwn(requests, summary.state) ? summary.state : 'unknown';
    const status = requests[state];
    const contact = summary.contact;
    const channel = { phone: 'Téléphone', email: 'Courriel' }[contact?.channel];
    return {
      state, label: status.label,
      next: state === 'needs_information' && Array.isArray(summary.missing) && summary.missing.includes('vehicle')
        ? 'Prépare les renseignements sur ton véhicule pour les transmettre à Greaz.' : status.next,
      contact: typeof channel === 'string' ? `Contact choisi · ${channel}${contact.masked_value ? ' ' + contact.masked_value : ''}` : 'Moyen de contact à vérifier',
      appointment: describeAppointment(summary.appointment_state, summary.appointment_preference?.service_type)
    };
  }

  function fromLegacyRequest(record) {
    const digits = typeof record.client_phone === 'string' && record.client_phone.trim().replace(/[\s().-]/g, '').replace(/^\+1/, '').replace(/^1(?=\d{10}$)/, '');
    const phone = /^[2-9]\d{2}[2-9]\d{6}$/.test(digits) && digits.slice(-2);
    const email = typeof record.client_email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(record.client_email.trim()) && record.client_email.trim();
    const preferred = ['phone', 'sms'].includes(record.contact_pref) ? 'phone' : record.contact_pref === 'email' ? 'email' : null;
    const channel = preferred || (Boolean(phone) !== Boolean(email) ? (phone ? 'phone' : 'email') : null);
    return {
      state: Object.hasOwn(legacyStages, record.status) ? legacyStages[record.status] : 'unknown',
      contact: channel === 'phone' && phone ? { channel, masked_value: '***' + phone }
        : channel === 'email' && email ? { channel, masked_value: email[0] + '***@***' } : null,
      appointment_state: 'none'
    };
  }

  function fromLegacyAppointment(state, serviceType) {
    return describeAppointment(Object.hasOwn(legacyAppointments, state) ? legacyAppointments[state] : 'unknown', serviceType);
  }

  const appointmentFields = ['date', 'time_slot', 'vehicle_make', 'vehicle_model', 'vehicle_year', 'client_address', 'description'];
  function canManageAppointment(record, uid) {
    return Boolean(uid && record?.client_uid === uid && record.status === 'en_attente' &&
      record.confirmation_sent !== true && record.confirmation_sent_at == null && record.job_created !== true);
  }

  async function changeAppointment(db, reference, previous, uid, changes, sessionActive) {
    return db.runTransaction(async transaction => {
      if (!sessionActive()) throw new Error('session');
      const snapshot = await transaction.get(reference);
      if (!sessionActive()) throw new Error('session');
      const current = snapshot.data();
      if (!current || current.client_uid !== uid) return { unavailable: true };
      if (!canManageAppointment(current, uid)) return { current, locked: true };
      const compared = [...appointmentFields, 'vehicle_id', 'vehicle_label', 'mechanic_id', 'mechanic_type'];
      if (compared.some(field => (current[field] ?? '') !== (previous[field] ?? ''))) return { current, changed: true };
      if (changes === null) {
        transaction.delete(reference);
        return { deleted: true };
      }
      transaction.update(reference, changes);
      return { current: { ...current, ...changes } };
    });
  }

  function line(tag, className, value) {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = value;
    return element;
  }

  function render(container, summary, statusContainer, appointmentOnly = false, detail = false) {
    const progress = describeRequest(summary);
    const status = appointmentOnly ? progress.appointment || appointments.unknown : progress;
    const badge = line('span', 'cdem-status' + (appointmentOnly ? '' : ' cdem-status-' + progress.state), status.label);
    const nodes = [line('p', 'request-next', status.next)];
    if (!appointmentOnly) nodes.push(line('p', 'request-contact', progress.contact));
    if (statusContainer) statusContainer.replaceChildren(badge);
    else nodes.unshift(badge);
    const message = progress.state === 'needs_information' ? summary.information_request
      : progress.state === 'proposal_available' ? summary.proposal : null;
    if (!appointmentOnly && typeof message === 'string' && message.trim()) {
      if (detail) nodes.push(line('strong', 'cdem-description-title', progress.state === 'proposal_available' ? 'Proposition de Greaz' : 'Renseignements demandés'));
      nodes.push(line('p', 'request-operator-note', message));
    }
    if (detail) {
      const missingLabels = { vehicle: 'Véhicule', contact: 'Coordonnée de contact', location: 'Lieu du service' };
      const missing = (Array.isArray(summary.missing) ? summary.missing : [])
        .filter(key => Object.hasOwn(missingLabels, key)).map(key => missingLabels[key]);
      if (missing.length && progress.state === 'needs_information') nodes.push(line('p', 'request-contact', 'À compléter · ' + missing.join(', ')));
      const date = summary.updated_at && new Date(summary.updated_at);
      if (date && Number.isFinite(+date)) {
        const formatted = new Intl.DateTimeFormat('fr-CA', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Toronto' }).format(date);
        nodes.push(line('p', 'request-contact', 'Mis à jour le ' + formatted));
      }
      if (!progress.appointment) nodes.push(line('p', 'request-contact', 'Aucun rendez-vous lié pour le moment.'));
    }
    if (progress.appointment) {
      const appointment = line('div', 'request-appointment', '');
      if (!appointmentOnly) appointment.append(line('strong', '', 'Rendez-vous · ' + progress.appointment.label), line('p', '', progress.appointment.next));
      if (summary.appointment_details) {
        const { date, time, garage } = summary.appointment_details;
        const day = new Date(`${date}T00:00:00Z`);
        const formatted = Number.isFinite(+day) ? new Intl.DateTimeFormat('fr-CA', { dateStyle: 'long', timeZone: 'UTC' }).format(day) : null;
        appointment.append(line('p', '', [garage, formatted, time].filter(Boolean).join(' · ')));
      } else if (summary.appointment_preference) {
        const { date, slot, professional_name } = summary.appointment_preference;
        const day = new Date(`${date}T00:00:00Z`);
        const formatted = Number.isFinite(+day) ? new Intl.DateTimeFormat('fr-CA', { dateStyle: 'long', timeZone: 'UTC' }).format(day) : null;
        const slots = { morning: 'Matin', afternoon: 'Après-midi', evening: 'Soir' };
        appointment.append(line('p', '', 'Préférence · ' + [professional_name, formatted, slots[slot]].filter(Boolean).join(' · ')));
      }
      if (appointment.childNodes.length) nodes.push(appointment);
    }
    container.replaceChildren(...nodes);
    return progress;
  }

  async function fetchStatus(id, user) {
    const response = await sendClientRequest({ path:`/status/${encodeURIComponent(id)}`, user:user ?? null });
    if (!response.ok) throw new Error('Request status unavailable');
    return (await response.json()).request;
  }

  async function requestAction(action, id, user, method = 'GET', body) {
    const response = await sendClientRequest({
      path:`/${action}/${encodeURIComponent(id)}`, user:user ?? null, method, body:body ? JSON.stringify(body) : undefined
    });
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error(result.error?.code), { code: result.error?.code, field: result.error?.field });
    return result;
  }
  const manage = (...args) => requestAction('manage', ...args);
  const booking = (...args) => requestAction('booking', ...args);

  function manageMessage(error) {
    if (error.code === 'REQUEST_LOCKED') return 'Cette demande est déjà en traitement. Elle ne peut plus être modifiée ou supprimée.';
    if (error.code === 'REQUEST_CHANGED') return 'La demande a changé. Actualise son statut avant de réessayer.';
    if (error.code === 'REQUEST_UNAVAILABLE' || error.code === 'SESSION_REQUIRED') return 'Cette demande n’est plus accessible depuis cette session.';
    return 'L’action n’a pas pu être confirmée. Vérifie le statut avant de réessayer.';
  }

  function bindManage(container, summary, user, callbacks) {
    container.hidden = summary.editable !== true;
    if (container.hidden) return;
    if (!container.firstElementChild) container.append(document.getElementById('request-manage-controls').content.cloneNode(true));
    const [edit, remove] = container.querySelectorAll('button');
    const feedback = container.querySelector('[role="status"]');
    feedback.textContent = '';
    const run = async operation => {
      edit.disabled = remove.disabled = true;
      feedback.textContent = '';
      try { await operation(); }
      catch (error) {
        feedback.textContent = manageMessage(error);
        if (error.code === 'REQUEST_LOCKED') edit.hidden = remove.hidden = true;
      } finally { edit.disabled = remove.disabled = false; }
    };
    edit.hidden = remove.hidden = false;
    edit.onclick = () => run(async () => callbacks.open(await manage(summary.request_id, user)));
    remove.onclick = async () => {
      if (!await GreazAccess.confirmAction({ title: 'Supprimer cette demande ?', text: `Réf. ${summary.public_reference}` }) ||
        !container.isConnected || remove.disabled || remove.hidden || container.hidden) return;
      return run(async () => {
        await manage(summary.request_id, user, 'DELETE', { revision: summary.revision });
        callbacks.deleted();
      });
    };
  }

  function bindRefresh(button, feedback, load) {
    feedback.textContent = '';
    button.disabled = false;
    button.onclick = async function refresh() {
      button.disabled = true;
      feedback.textContent = 'Actualisation…';
      try {
        if (await load() !== false && button.onclick === refresh) feedback.textContent = 'Statut actualisé.';
      } catch {
        if (button.onclick === refresh) feedback.textContent = 'Actualisation impossible. Le dernier état affiché est conservé.';
      } finally {
        if (button.onclick === refresh) button.disabled = false;
      }
    };
  }

  const progress = { describeRequest, describeAppointment, fromLegacyRequest, fromLegacyAppointment, canManageAppointment, changeAppointment, render, fetchStatus, bindRefresh, manage, booking, manageMessage, bindManage };
  if (typeof module === 'object' && module.exports) module.exports = progress;
  if (root) root.GreazRequestProgress = progress;
})(typeof window === 'undefined' ? null : window);
