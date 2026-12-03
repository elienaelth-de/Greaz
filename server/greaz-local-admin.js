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

  window.localDossierVehicle = () => GreazVehicles.find(_dossierVehicles, document.getElementById('d-vehicle')?.value);

  window.loadLocalDossierVehicles = async function () {
    const uid = _dossierUid;
    const select = document.getElementById('d-vehicle');
    _dossierVehicles = [];
    try {
      const snapshot = await db.collection('clients').doc(uid).get();
      const profile = await GreazVehicles.ensureProfileIds(db, uid, snapshot.data());
      if (uid !== _dossierUid || select !== document.getElementById('d-vehicle')) return;
      const vehicles = GreazVehicles.selectable(profile?.vehicles);
      _dossierVehicles = vehicles;
      select.replaceChildren(new Option('Choisir un véhicule', ''), new Option('Sans véhicule associé', '__none__'),
        ...vehicles.map(vehicle => new Option(GreazVehicles.optionLabel(vehicle, vehicles), vehicle.vehicle_id)));
      select.disabled = false;
      select.onchange = () => { renderDossierVehiclePhoto(); renderDossierSuggestions(); };
      select.onchange();
    } catch (error) {
      if (select.isConnected) select.replaceChildren(new Option('Impossible de charger les véhicules', ''));
    }
  };

  async function updateDossierPhoto(getPhoto) {
    const uid = _dossierUid;
    const select = document.getElementById('d-vehicle');
    const vehicle = localDossierVehicle();
    const operator = firebase.auth().currentUser?.uid;
    if (!uid || !vehicle || !operator || _dossierPhotoBusy) return;
    const stillOpen = () => _dossierUid === uid && select === document.getElementById('d-vehicle')
      && firebase.auth().currentUser?.uid === operator;
    _dossierPhotoBusy = true;
    renderDossierVehiclePhoto();
    try {
      const photo_url = await getPhoto();
      if (!stillOpen()) return;
      const { vehicles } = await GreazVehicles.updateProfile(db, uid, vehicle.vehicle_id, { photo_url });
      if (stillOpen()) _dossierVehicles = vehicles;
    } catch (error) {
      if (stillOpen()) alert('Impossible de modifier la photo : ' + error.message);
    } finally {
      _dossierPhotoBusy = false;
      renderDossierVehiclePhoto();
    }
  }

  window.saveLocalVehiclePhoto = function (input) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) {
      alert('Choisis une image de 10 Mo ou moins.');
      return;
    }
    return updateDossierPhoto(async () => readVehiclePhoto(await resizeImageFile(file, 800, 0.75)));
  };

  window.removeLocalVehiclePhoto = function () {
    if (confirm('Retirer la photo de ce véhicule ?')) return updateDossierPhoto(() => '');
  };

  const labels = {
    assign: 'M’affecter le dossier', save_details: 'Corriger le contact, le secteur ou le véhicule',
    request_info: 'Demander des précisions', start: 'Passer en traitement', publish_quote: 'Publier les options',
    plan_appointment: 'Préparer un rendez-vous', confirm_appointment: 'Confirmer le rendez-vous', cancel_appointment: 'Annuler le rendez-vous'
  };
  let loadVersion = 0;

  async function adminRequest(user, options = {}) {
    const headers = { Authorization: `Bearer ${await user.getIdToken()}`, ...options.headers };
    const response = await fetch('/__test/admin/quotes', { ...options, headers, signal: AbortSignal.timeout(15000) });
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error(result.error), { code: result.error, field: result.field });
    return result;
  }

  async function membershipRequest(user, body) {
    const response = await fetch('/__test/admin/membership', {
      method:'POST', headers:{ Authorization:'Bearer '+await user.getIdToken(), 'Content-Type':'application/json' },
      body:JSON.stringify(body), signal:AbortSignal.timeout(15000)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
  }

  window.loadLocalMemberAccounts = async function () {
    const user = firebase.auth().currentUser;
    const profiles = await db.collection('clients').get();
    const labels = { open:'Paiement ouvert', pending:'Paiement à vérifier', cancelled:'Adhésion annulée', expired:'Adhésion expirée',
      abandoned:'Paiement abandonné', unverified:'Adhésion à vérifier' };
    const results = [];
    for (let offset = 0; offset < profiles.docs.length; offset += 50) {
      const page = profiles.docs.slice(offset,offset + 50);
      const { memberships } = await membershipRequest(user,{ action:'inspect', uids:page.map(doc => doc.id) });
      results.push(...page.map(doc => ({
        ...doc.data(), _id:doc.id, membre:memberships[doc.id].active,
        membershipLabel:labels[memberships[doc.id].state]
      })));
    }
    if (firebase.auth().currentUser?.uid !== user.uid) throw new Error('SESSION_CHANGED');
    return results;
  };

  window.reviewLocalMembership = async function (uid, currentlyMember) {
    const user = firebase.auth().currentUser;
    const action = currentlyMember ? 'cancel' : 'activate';
    const reference = prompt(currentlyMember ? 'Référence fictive d’annulation' : 'Référence du paiement fictif vérifié');
    if (!reference?.trim()) return;
    let active_until;
    if (!currentlyMember) {
      const date = prompt('Dernier jour d’adhésion (AAAA-MM-JJ)');
      if (!date) return;
      const end = new Date(date + 'T23:59:59.999');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(end.getTime()) ||
          [end.getFullYear(),String(end.getMonth()+1).padStart(2,'0'),String(end.getDate()).padStart(2,'0')].join('-') !== date) {
        alert('Date invalide.'); return;
      }
      active_until = end.toISOString();
    }
    if (!confirm(currentlyMember ? 'Annuler cette adhésion de test ?' : 'Valider ce paiement fictif et activer l’adhésion ?')
        || firebase.auth().currentUser?.uid !== user?.uid) return;
    try {
      await membershipRequest(user,{ action, uid, reference:reference.trim(), active_until });
      if (firebase.auth().currentUser?.uid === user.uid) await loadMembres();
    } catch (error) {
      const labels = { PAYMENT_REFERENCE_USED:'Cette référence est déjà utilisée.', MEMBERSHIP_INVALID:'Vérifie la référence et la date de fin.' };
      if (firebase.auth().currentUser?.uid === user.uid) alert(labels[error.message] || 'Impossible d’enregistrer la décision.');
    }
  };

  async function communicationRequest(user, route, body) {
    const headers = { Authorization:'Bearer ' + await user.getIdToken() };
    if (firebase.auth().currentUser?.uid !== user.uid) throw new Error('SESSION_CHANGED');
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch('/__test/admin/' + route,{
      method:body ? 'POST' : 'GET', headers, body:body ? JSON.stringify(body) : undefined,
      signal:AbortSignal.timeout(15000)
    });
    if (!response.ok) throw Object.assign(new Error((await response.json().catch(() => null))?.error || 'COMMUNICATION_UNAVAILABLE'),{ status:response.status });
    return response.json();
  }

  const managementTabs = new Set(['clients','rdv','chat','crm','workflow','local-requests']);
  window.canOpenLocalAdminTab = name => currentRole === 'founder' ||
    (currentRole === 'gestionnaire' ? name !== 'team' : managementTabs.has(name));
  window.syncLocalAdminTabs = function () {
    for (const tab of document.querySelectorAll('#tabsScroll .tab[id^="tab-"]')) {
      tab.hidden = !window.canOpenLocalAdminTab(tab.id.slice(4));
    }
    const operations = document.getElementById('local-operations-panel');
    operations.hidden = !['founder','gestionnaire'].includes(currentRole);
    const notifications = document.getElementById('local-delivery-status').closest('details');
    notifications.hidden = operations.hidden;
  };

  const operationsRequest = body => communicationRequest(firebase.auth().currentUser,'operations',body);
  const operationErrors = {
    ROLE_REQUIRED:'Ce rôle ne permet pas cette opération.',
    ACCOUNT_ALREADY_EXISTS:'Ce courriel est déjà utilisé. Le compte existant reste inchangé.',
    ACCOUNT_ALREADY_LINKED:'Un compte est déjà lié à cette fiche.',
    INVITATION_CONFLICT:'Une autre invitation utilise déjà ce courriel.',
    INVITATION_INVALID:'Vérifie le nom, le courriel et le niveau d’accès.',
    INVITATION_TARGET_MISSING:'La fiche professionnelle ou le véhicule est introuvable.',
    TEAM_CHANGE_INVALID:'Ton propre accès ne peut pas être modifié ici.',
    ASSIGNMENT_REVIEW:'Vérifie la mission existante dans Reprise des opérations avant de continuer.',
    ASSIGNMENT_PRO_MISSING:'Ce professionnel est absent du répertoire local.',
    ASSIGNMENT_UNAVAILABLE:'Cette demande ne peut plus être traitée.',
    APPOINTMENT_INVALID:'Vérifie les renseignements et la date du rendez-vous.'
  };
  const operationMessage = error => operationErrors[error.message] || 'Impossible de confirmer cette opération. Réessaie.';
  const inviteText = state => ({
    invited:'Invitation prête dans l’émulateur Auth. Le destinataire choisit son mot de passe.',
    sending:'L’invitation est en cours de préparation.',
    failed:'Invitation à relancer dans Soumissions locales → Reprise des opérations.'
  })[state];

  window.inviteLocalTeam = async function () {
    const button = document.getElementById('team-save-btn');
    const errorEl = document.getElementById('team-err');
    errorEl.style.display = 'none';
    button.disabled = true;
    try {
      const result = await operationsRequest({
        action:'invite',kind:'team',name:document.getElementById('team-name').value,
        email:document.getElementById('team-email').value,role:document.getElementById('team-role').value
      });
      alert(inviteText(result.state));
      if (result.state === 'invited') {
        document.getElementById('team-modal')?.remove();
        loadTeam();
      }
    } catch (error) {
      errorEl.textContent = operationMessage(error);
      errorEl.style.display = 'block';
    } finally {
      button.disabled = false;
    }
  };

  window.updateLocalTeam = async function (target,action) {
    const member = _team.find(item => item.uid === target);
    if (!member) return;
    let role;
    if (action === 'role') {
      const selected = prompt('Nouveau rôle : 1 Support, 2 Gestionnaire, 3 Fondateur', { support:'1',gestionnaire:'2',founder:'3' }[member.role] || '1');
      if (selected === null) return;
      role = { '1':'support','2':'gestionnaire','3':'founder' }[selected.trim()];
      if (!role) { alert('Choisis un rôle de 1 à 3.'); return; }
    } else if (!confirm('Retirer l’accès administratif de cette personne ?')) return;
    try {
      await operationsRequest({ action,target,...(role ? { role } : {}) });
      loadTeam();
    } catch (error) { alert(operationMessage(error)); }
  };

  window.inviteLocalProfessional = async function (kind,target) {
    const fromFleet = kind === 'fleet_owner' || kind === 'fleet_driver';
    const row = (kind === 'affiliate' ? _affiliates : fromFleet ? _fleets : _directory).find(item => item.id === target);
    if (!row) return;
    const email = kind === 'affiliate' ? row.owner_email : prompt('Courriel du destinataire de l’invitation', row.contact_email || row.email || '');
    if (!email) {
      if (kind === 'affiliate') alert('Ajoute d’abord le courriel de connexion à cette fiche.');
      return;
    }
    const name = ['garage_staff','fleet_driver'].includes(kind) ? prompt('Nom de la personne invitée') : row.name;
    if (!name) return;
    let vehicle;
    if (kind === 'fleet_driver') {
      const vehicles = _fleetVehicles.filter(item => item.fleet_id === target);
      if (!vehicles.length) { alert('Ajoute d’abord un camion à cette flotte.'); return; }
      const selection = prompt('Numéro du camion à assigner\n' + vehicles.map((item,index) => (index+1) + '. ' + item.label).join('\n'));
      if (selection === null) return;
      vehicle = vehicles[Number(selection) - 1]?.id;
      if (!vehicle) { alert('Choisis un camion dans la liste.'); return; }
    }
    try {
      const result = await operationsRequest({ action:'invite',kind,target,email,name,...(vehicle ? { vehicle } : {}) });
      alert(inviteText(result.state));
      if (result.state === 'invited') {
        if (fromFleet) loadFlottesAdmin();
        else if (kind === 'affiliate') loadAffiliates();
        else loadAnnuaireData();
      }
    } catch (error) { alert(operationMessage(error)); }
  };

  window.saveLocalAssignment = async function (id,collection,chosen = false) {
    const button = chosen ? null : document.getElementById('as-btn');
    const get = name => document.getElementById(name)?.value.trim() || '';
    if (chosen && !confirm('Créer la mission pour le professionnel que le client a choisi ?')) return;
    if (button) button.disabled = true;
    const errorEl = chosen ? null : document.getElementById('as-err');
    if (errorEl) errorEl.style.display = 'none';
    try {
      const result = await operationsRequest({
        action:'assign',id,collection,chosen, ...(chosen ? {} : {
          mechanic_id:get('as-mec'),date:get('as-date'),time_slot:get('as-slot'),note:get('as-note')
        })
      });
      document.getElementById('assign-modal')?.remove();
      alert(result.has_account ? 'Mission enregistrée.' : 'Mission enregistrée. Le professionnel doit être contacté manuellement.');
      loadAppointments();
      loadLeads();
      loadJobsAdmin();
    } catch (failure) {
      if (errorEl) {
        errorEl.textContent = operationMessage(failure);
        errorEl.style.display = 'block';
      } else alert(operationMessage(failure));
    } finally {
      if (button) button.disabled = false;
    }
  };

  window.confirmLocalAppointment = async function (id,fromModal = false) {
    const button = fromModal ? document.getElementById('cf-send-btn') : null;
    const fields = { garage_address:'cf-adresse',price:'cf-prix',confirmation_note:'cf-note' };
    const details = fromModal ? Object.fromEntries(Object.entries(fields)
      .map(([key,input]) => [key,document.getElementById(input)?.value.trim() || ''])) : undefined;
    if (button) button.disabled = true;
    try {
      await operationsRequest({ action:'confirm_appointment',id,details });
      if (fromModal) closeConfirmModal();
      loadAppointments();
      alert('Rendez-vous confirmé. La livraison de la notification est simulée en local.');
    } catch (error) { alert(operationMessage(error)); }
    finally { if (button) button.disabled = false; }
  };

  window.loadLocalOperations = async function () {
    const status = document.getElementById('local-operations-status');
    const list = document.getElementById('local-operations-list');
    const user = firebase.auth().currentUser;
    status.textContent = 'Chargement…';
    list.replaceChildren();
    try {
      const { invitations,incidents } = await operationsRequest();
      if (firebase.auth().currentUser?.uid !== user?.uid) return;
      const kinds = { team:'Équipe',affiliate:'Affilié',garage_owner:'Compte Pro',garage_staff:'Employé',fleet_owner:'Gestionnaire de flotte',fleet_driver:'Chauffeur' };
      for (const invite of invitations) {
        const row = document.createElement('div');
        row.className = 'quote-card';
        const summary = document.createElement('p');
        const states = { failed:'Échec',sending:'En cours',conflict:'Conflit à vérifier' };
        summary.textContent = [kinds[invite.kind],invite.id.slice(-10),states[invite.state],invite.attempts + ' tentative(s)'].join(' · ');
        row.append(summary);
        if (invite.can_retry) {
          const retry = document.createElement('button');
          retry.type = 'button';
          retry.className = 'tool-btn';
          retry.textContent = 'Relancer l’invitation';
          retry.onclick = async () => {
            retry.disabled = true;
            try {
              const result = await operationsRequest({ action:'retry_invite',id:invite.id });
              await window.loadLocalOperations();
              if (firebase.auth().currentUser?.uid === user?.uid) status.textContent = inviteText(result.state);
            } catch (error) {
              status.textContent = operationMessage(error);
              retry.disabled = false;
            }
          };
          row.append(retry);
        }
        list.append(row);
      }
      for (const issue of incidents) {
        const row = document.createElement('p');
        row.textContent = 'Assignation à vérifier · ' + issue.id.slice(-10) + ' · ' + new Date(issue.updated_at).toLocaleString('fr-CA');
        list.append(row);
      }
      status.textContent = invitations.length || incidents.length ? '' : 'Aucune opération à reprendre.';
    } catch (error) {
      status.textContent = operationMessage(error);
    }
  };

  window.bindLocalAdminChat = function (modal, uid) {
    const user = firebase.auth().currentUser;
    const input = modal.querySelector('#chat-thread-input');
    input.maxLength = 2000;
    input.setAttribute('aria-label','Réponse à envoyer');
    const button = input.nextElementSibling;
    button.style.width = 'auto';
    button.style.padding = '0 12px';
    button.textContent = 'Envoyer';
    const status = document.createElement('p');
    status.setAttribute('role','status');
    status.style.cssText = 'padding:0 1rem;color:#475569;font-size:13px';
    input.parentElement.before(status);
    modal.greazSend = GreazDelivery.bindComposer({
      input, button, feedback:status, scope:'local-admin:' + user.uid + ':' + uid,
      active:() => modal.isConnected && firebase.auth().currentUser?.uid === user.uid,
      send:async attempt => {
        const result = await communicationRequest(user,'chat',{ ...attempt, uid });
        if (!result.saved) throw new Error('CHAT_SEND_UNCONFIRMED');
      }
    });
  };

  window.bindLocalDossierAttachment = function (modal) {
    const input = modal.querySelector('#d-facture');
    input.onchange = null;
    input.insertAdjacentHTML('afterend',GreazDelivery.attachmentFeedback('d-attachment'));
    const uid = _dossierUid;
    modal.greazUpload = {
      id:crypto.randomUUID(),
      attachment:GreazDelivery.bindAttachment({
        container:modal, prefix:'d-attachment', input, button:modal.querySelector('#d-save-btn'),
        upload:(file,key) => uploadViaFunction(file,'admin_facture',uid,{ idempotency_key:key })
      })
    };
  };

  window.localDossierAttachment = () => document.getElementById('dossier-modal')?.greazUpload;

  let deliveryLoad = 0;
  window.loadLocalDeliveries = async function (after) {
    const status = document.getElementById('local-delivery-status');
    const list = document.getElementById('local-delivery-list');
    const user = firebase.auth().currentUser;
    const version = ++deliveryLoad;
    const current = () => version === deliveryLoad && firebase.auth().currentUser?.uid === user?.uid;
    status.textContent = 'Chargement des livraisons…';
    if (!after) list.replaceChildren();
    try {
      const { deliveries,next } = await communicationRequest(user,'deliveries' + (after ? '?after=' + encodeURIComponent(after) : ''));
      if (!current()) return;
      list.querySelector('[data-delivery-next]')?.remove();
      const types = { request:'Soumission', chat_message:'Message client', chat_reply:'Réponse Greaz', appointment_confirmation:'Confirmation de rendez-vous' };
      const states = { pending:'En attente', failed:'Échec', sending:'En cours' };
      for (const job of deliveries) {
        const card = document.createElement('article');
        card.className = 'quote-card';
        const title = document.createElement('p');
        title.textContent = [types[job.kind] || 'Notification',job.reference || job.id.slice(-10),states[job.state],
          job.attempts + (job.attempts === 1 ? ' tentative' : ' tentatives')].filter(Boolean).join(' · ');
        card.append(title);
        if (job.last_attempt_at) {
          const time = document.createElement('p');
          time.textContent = 'Dernière tentative · ' + new Date(job.last_attempt_at).toLocaleString('fr-CA');
          card.append(time);
        }
        if (job.can_retry) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'tool-btn';
          button.textContent = 'Relancer';
          button.onclick = async () => {
            const visible = () => card.isConnected && firebase.auth().currentUser?.uid === user.uid;
            button.disabled = true;
            try {
              const result = await communicationRequest(user,'deliveries',{ id:job.id });
              if (!visible()) return;
              if (result.state === 'sent') {
                card.remove();
                status.textContent = 'Livraison simulée confirmée.';
              } else {
                await window.loadLocalDeliveries();
                if (firebase.auth().currentUser?.uid === user.uid) {
                  status.textContent = result.state === 'failed' ? 'La relance a échoué. La livraison reste dans la liste.' : 'Statut de livraison actualisé.';
                }
              }
            } catch {
              if (!visible()) return;
              status.textContent = 'Impossible de confirmer la relance. Actualise la liste ou réessaie.';
              button.disabled = false;
            }
          };
          card.append(button);
        }
        list.append(card);
      }
      if (next) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'tool-btn';
        more.dataset.deliveryNext = '';
        more.textContent = 'Voir les livraisons suivantes';
        more.onclick = () => { more.disabled = true; void window.loadLocalDeliveries(next); };
        list.append(more);
      }
      status.textContent = list.childElementCount ? '' : 'Aucune livraison à traiter.';
    } catch {
      if (!current()) return;
      status.textContent = 'Impossible de charger les livraisons. Réessaie.';
      const more = list.querySelector('[data-delivery-next]');
      if (more) more.disabled = false;
    }
  };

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
    const notification = { pending:'En attente', sending:'En cours', sent:'Simulée', failed:'Échec', cancelled:'Annulée' }[quote.notification];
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
