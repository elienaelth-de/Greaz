(function (root) {
  'use strict';

  const labels = {
    pending: 'En attente d’un acheteur',
    claimed: 'En attente de la confirmation du vendeur',
    transferring: 'Transfert de l’historique en cours',
    completed: 'Transfert terminé',
    cancelled: 'Transfert annulé',
    expired: 'Code expiré'
  };
  const errors = {
    VEHICLE_LIMIT: 'La limite de véhicules du compte acheteur est atteinte.',
    TRANSFER_UNAVAILABLE: 'Ce code ou ce transfert est indisponible. Vérifie le code auprès du vendeur.',
    TRANSFER_RATE_LIMIT: 'Trop de tentatives. Réessaie dans quelques minutes.',
    TRANSFER_CLOSED: 'Ce transfert a expiré ou n’est plus à cette étape. Actualise la liste.',
    TRANSFER_OWNERSHIP_CHANGED: 'Le véhicule ou le compte acheteur a changé. Le transfert ne peut pas être confirmé.'
  };
  const message = error => errors[error.code] || 'La connexion a été interrompue. Actualise la liste pour reprendre le transfert.';
  async function request(action, data, query = '') {
    const result = await sendClientRequest({
      path: '/vehicle-transfers' + query,
      ...(action ? { method: 'POST', body: JSON.stringify({ action, ...data }) } : {})
    });
    const json = await result.json();
    if (!result.ok) throw Object.assign(new Error(json.error), { code: json.error });
    return json;
  }

  function screen(title, body) {
    document.getElementById('account-title').textContent = title;
    const parent = document.getElementById('account-body');
    parent.innerHTML = '<section class="dashboard-panel transfer-panel">' + body +
      '<p class="field-feedback" role="status" aria-live="polite"></p>' +
      '<button type="button" class="signup-link" data-transfer-back>Retour aux véhicules</button></section>';
    const panel = parent.firstElementChild;
    panel.querySelector('[data-transfer-back]').onclick = () => navigateGreaz('mes-vehicules');
    return panel;
  }

  function button(panel, caption, callback) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'btn-submit blue';
    control.textContent = caption;
    control.onclick = callback;
    panel.insertBefore(control, panel.querySelector('[role=status]'));
    return control;
  }

  async function run(panel, control, operation) {
    const session = captureClientSession();
    if (!panel.isConnected || !session.user || !isClientSession(session) || panel.dataset.busy) return;
    panel.dataset.busy = 'true';
    control.disabled = true;
    const feedback = panel.querySelector('[role=status]');
    const active = () => panel.isConnected && isClientSession(session);
    feedback.textContent = 'Chargement…';
    try {
      await operation(active, session);
      if (active()) feedback.textContent = '';
    } catch (error) {
      if (active()) feedback.textContent = message(error);
    } finally {
      delete panel.dataset.busy;
      control.disabled = false;
    }
  }

  function openSeller(vehicle) {
    const panel = screen('Transférer ' + (GreazVehicles.label(vehicle) || 'un véhicule'),
      '<p>Envoie le code au nouveau propriétaire. Quand il l’aura saisi, tu pourras consulter les données qui suivront le véhicule avant de confirmer.</p>');
    const control = button(panel, 'Générer ou retrouver le code', () => run(panel, control, async active => {
      const record = await request('create', { vehicle_id: vehicle.vehicle_id });
      if (active()) showTransfer(record);
    }));
  }

  function openBuyer() {
    const panel = screen('🔑 Réclamer un véhicule',
      `<div class="transfer-claim-intro">
        <span class="transfer-claim-icon" aria-hidden="true">🚗</span>
        <div>
          <p>Tu viens d'acheter une auto d'un membre Greaz ? Entre le code qu'il t'a donné pour recevoir tout l'historique d'entretien du véhicule.</p>
          <p class="transfer-claim-note">Le véhicule et les entretiens associés apparaîtront après la confirmation du vendeur.</p>
        </div>
      </div>
      <form class="transfer-claim-form">
        <div class="ff">
          <label for="vehicle-transfer-code">Code de transfert</label>
          <input id="vehicle-transfer-code" name="code" placeholder="Ex. AB3X-K9P2-M7RC-4TQH" maxlength="19"
            autocapitalize="characters" autocomplete="off" spellcheck="false" required>
        </div>
        <button type="submit" class="btn-submit blue"><span aria-hidden="true">✓</span> Réclamer ce véhicule</button>
      </form>`);
    panel.classList.add('transfer-claim-panel');
    const cancel = panel.querySelector('[data-transfer-back]');
    cancel.className = 'btn-book transfer-claim-cancel';
    cancel.textContent = 'Annuler';
    const form = panel.querySelector('form');
    form.onsubmit = event => {
      event.preventDefault();
      run(panel, form.querySelector('button'), async active => {
        const record = await request('claim', { code: form.elements.code.value });
        if (active()) showTransfer(record);
      });
    };
    form.elements.code.focus();
  }

  function showTransfer(record) {
    const state = labels[record.state] || 'Transfert';
    const panel = screen(record.vehicle || 'Transfert du véhicule',
      '<p><strong>' + escHtml(state) + '</strong></p>');
    const seller = record.role === 'seller';
    if (record.code) {
      const code = record.code.match(/.{4}/g)?.join('-') || record.code;
      panel.firstElementChild.insertAdjacentHTML('afterend',
        '<p>Communique ce code au nouveau propriétaire.</p><p class="transfer-code">' + escHtml(code) + '</p>');
    }
    if (['pending', 'claimed'].includes(record.state)) {
      const date = new Date(record.expires_at).toLocaleString('fr-CA');
      panel.querySelector('[role=status]').insertAdjacentHTML('beforebegin', '<p>Expire le ' + escHtml(date) + '.</p>');
    }
    if (seller && record.state === 'claimed') {
      const preview = button(panel, 'Vérifier avant de confirmer', () => run(panel, preview, async active => {
        const page = await request(null, null, '?preview=' + encodeURIComponent(record.id));
        if (active()) showPreview(record, page);
      }));
    }
    if (seller && ['pending', 'claimed'].includes(record.state)) {
      const cancel = button(panel, 'Annuler le transfert', async () => {
        const session = captureClientSession();
        if (!await GreazAccess.confirmAction({ title: 'Annuler ce transfert ?', confirmLabel: 'Annuler le transfert',
          text: 'Le code deviendra inutilisable et le véhicule restera dans ton compte.' }) || !isClientSession(session)) return;
        run(panel, cancel, async active => {
          const cancelled = await request('cancel', { id: record.id });
          if (active()) showTransfer(cancelled);
        });
      });
      cancel.className = 'signup-link';
    }
    if (record.state === 'transferring') {
      const resume = button(panel, 'Reprendre le transfert de l’historique', () => run(panel, resume, async active => {
        await finish(record, active);
      }));
    } else if (record.state === 'completed') {
      panel.firstElementChild.insertAdjacentHTML('afterend', '<p>Entretiens transmis · ' + Number(record.count) + '</p>');
    }
    if (['pending', 'claimed', 'transferring'].includes(record.state)) {
      const refresh = button(panel, 'Actualiser le statut', () => run(panel, refresh, async active => {
        const { transfers } = await request();
        if (!active()) return;
        const latest = transfers.find(item => item.id === record.id);
        if (latest) showTransfer(latest);
      }));
      refresh.className = 'signup-link';
    }
    if (record.state === 'completed' || record.state === 'transferring') {
      panel.querySelector('[data-transfer-back]').onclick = () => loadClientProfile(clientUser);
    }
  }

  async function finish(current, active) {
    for (let batch = 0; batch < 4 && current.state === 'transferring' && active(); batch++) {
      current = await request('resume', { id: current.id });
    }
    if (active()) showTransfer(current);
  }

  function showPreview(record, page) {
    const buyer = [page.buyer.name, page.buyer.contact].filter(Boolean).join(' · ');
    const panel = screen('Vérifier le transfert', '<p><strong>Acheteur</strong> · ' + escHtml(buyer || 'Membre Greaz') +
      '</p><p>Le nouveau propriétaire recevra les caractéristiques ci-dessous et les dates et types d’entretien. Les factures originales, les montants, les notes et les coordonnées restent dans ton dossier.</p><dl></dl><h3>Entretiens transmis</h3><ul></ul>');
    const fields = { make:'Marque', model:'Modèle', year:'Année', km:'Kilométrage', fuel:'Carburant', color:'Couleur', vin:'NIV' };
    const vehicle = panel.querySelector('dl');
    vehicle.innerHTML = Object.entries(page.vehicle).map(([key, value]) =>
      '<div><dt>' + escHtml(fields[key]) + '</dt><dd>' + escHtml(value) + '</dd></div>').join('');
    const entries = panel.querySelector('ul');
    function append(next) {
      for (const row of next.history) {
        const item = document.createElement('li');
        item.textContent = row.date + ' · ' + row.title;
        entries.append(item);
      }
      return next.next;
    }
    let cursor = append(page);
    if (!cursor && !entries.children.length) entries.innerHTML = '<li>Aucun entretien associé à transmettre.</li>';
    if (cursor) {
      const more = button(panel, 'Afficher plus d’entretiens', () => run(panel, more, async active => {
        const next = await request(null, null, '?preview=' + encodeURIComponent(record.id) + '&after=' + encodeURIComponent(cursor));
        if (!active()) return;
        cursor = append(next);
        if (!cursor) more.remove();
      }));
      more.className = 'signup-link';
    }
    const confirm = button(panel, 'Confirmer le transfert', async () => {
      const session = captureClientSession();
      if (!await GreazAccess.confirmAction({ title: 'Confirmer ce transfert ?', confirmLabel: 'Transférer le véhicule',
        text: 'Le véhicule sera déplacé dans le compte de l’acheteur.' }) || !isClientSession(session)) return;
      run(panel, confirm, async active => {
        const current = await request('confirm', { id: record.id });
        await finish(current, active);
      });
    });
    panel.querySelector('[data-transfer-back]').onclick = () => showTransfer(record);
  }

  async function loadList(container) {
    const session = captureClientSession();
    const active = () => container.isConnected && isClientSession(session);
    if (!active() || container.dataset.busy) return;
    container.dataset.busy = 'true';
    container.innerHTML = '<p role="status">Chargement des transferts…</p>';
    try {
      const { transfers } = await request();
      if (!active()) return;
      const current = transfers.filter(record => ['pending', 'claimed', 'transferring'].includes(record.state));
      const recent = transfers.filter(record => record.state === 'completed').slice(0, 3);
      const results = [...current, ...recent];
      container.replaceChildren();
      for (const record of results) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'acc-claim-link';
        item.textContent = (record.vehicle || 'Véhicule') + ' · ' + labels[record.state];
        item.onclick = () => showTransfer(record);
        container.append(item);
      }
      if (!results.length) container.textContent = 'Aucun transfert récent.';
    } catch (error) {
      if (active()) container.textContent = message(error);
    } finally {
      delete container.dataset.busy;
    }
  }

  root.GreazLocalTransfer = { openSeller, openBuyer, loadList };
})(globalThis);
