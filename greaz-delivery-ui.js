(function (root) {
  'use strict';

  function bindComposer({ input, button, feedback, scope, send, active = () => true }) {
    const draft = root.GreazDrafts.openDraft('messages',scope);
    let saved = draft.load() || {};
    let busy = false;
    const idleLabel = button.textContent;
    const show = text => { feedback.textContent = text; };
    const update = () => {
      input.readOnly = busy || Boolean(saved.message_id);
      button.disabled = busy;
      button.textContent = busy ? 'Envoi…' : saved.message_id ? 'Réessayer' : idleLabel;
    };
    input.value = saved.text || '';
    update();
    if (saved.message_id) show('Envoi à confirmer. Réessaie pour vérifier la réception.');
    input.addEventListener('input', () => {
      if (saved.message_id) return;
      saved = { text:input.value };
      if (saved.text) draft.save(saved);
      else draft.clear();
      show('');
    });

    return async function submit() {
      const text = input.value.trim();
      if (busy || !active() || !text) return;
      if (!saved.message_id) saved = { text, message_id:root.crypto.randomUUID() };
      const attempt = saved;
      draft.save(attempt);
      busy = true;
      update();
      show('');
      try {
        await send(attempt);
        if (draft.load()?.message_id === attempt.message_id) draft.clear();
        saved = {};
        input.value = '';
        show('Message enregistré.');
      } catch (error) {
        if ([409,422].includes(error.status)) {
          saved = { text:attempt.text };
          if (draft.load()?.message_id === attempt.message_id) draft.save(saved);
          show('Message refusé. Vérifie ton texte et réessaie.');
        } else {
          show('Envoi à confirmer. Ton message est conservé pour réessayer.');
        }
      } finally {
        busy = false;
        update();
      }
    };
  }

  function attachmentFeedback(prefix) {
    return '<p id="' + prefix + '-status" role="status" style="margin:.4rem 0"></p>'
      + '<div id="' + prefix + '-actions" hidden style="margin:.5rem 0">'
      + '<button type="button" id="' + prefix + '-retry">Réessayer le téléversement</button> '
      + '<button type="button" id="' + prefix + '-omit">Continuer sans fichier</button></div>';
  }

  function bindAttachment({ container, prefix, input, button, file = null, upload }) {
    const status = container.querySelector('#' + prefix + '-status');
    const actions = container.querySelector('#' + prefix + '-actions');
    let state = 'empty';
    let locked = false;
    let version = 0;
    let value = null;
    let uploadId = file ? root.crypto.randomUUID() : null;
    const canSave = () => !locked && state !== 'uploading' && state !== 'failed';
    function render() {
      button.disabled = !canSave();
      input.disabled = locked;
      actions.hidden = state !== 'failed' || locked;
      status.textContent = {
        empty:'', uploading:'Téléversement en cours…',
        failed:'Le téléversement a échoué. Réessaie ou continue sans fichier.',
        omitted:'Cette fiche sera enregistrée sans pièce jointe.',
        attached:value ? 'Pièce jointe prête · ' + value.name : ''
      }[state];
    }
    async function start() {
      const current = ++version;
      value = null;
      state = file ? 'uploading' : 'empty';
      render();
      if (!file) return;
      try {
        const result = await upload(file,uploadId);
        if (current !== version) return;
        if (!result?.url || !['https:','http:'].includes(new URL(result.url).protocol)) throw new Error('ATTACHMENT_UNAVAILABLE');
        value = { url:result.url, name:result.name || file.name };
        state = 'attached';
      } catch {
        if (current !== version) return;
        state = 'failed';
      }
      render();
    }
    input.addEventListener('change', () => {
      file = input.files[0] || null;
      uploadId = file ? root.crypto.randomUUID() : null;
      void start();
    });
    container.querySelector('#' + prefix + '-retry').onclick = start;
    container.querySelector('#' + prefix + '-omit').onclick = () => {
      ++version;
      input.value = '';
      file = value = uploadId = null;
      state = 'omitted';
      render();
    };
    void start();
    return {
      canSave,
      get value() { return value; },
      lock(next) { locked = next; render(); },
      reset() {
        ++version;
        input.value = '';
        file = value = uploadId = null;
        locked = false;
        state = 'empty';
        render();
      }
    };
  }

  function receiptRecords(database, uid, id, expense, history) {
    const identity = { client_uid:uid, receipt_id:id, submission_id:id };
    return [
      expense && {
        ref:database.collection('expenses').doc(id),
        data:{ ...expense, ...identity, ...(history ? { history_id:id } : {}) }
      },
      history && {
        ref:database.collection('service_history').doc(id),
        data:{ ...history, ...identity, ...(expense ? { expense_id:id } : {}) }
      }
    ].filter(Boolean);
  }

  async function saveReceipt(database, { uid, id, expense, history, vehicles, active = () => true }) {
    if (!uid || !id || (!expense && !history) || (history && expense && expense.category !== 'entretien')) {
      throw new Error('La facture et sa destination doivent être valides.');
    }
    const vehicleId = (expense || history).vehicle_id;
    if (expense && history && expense.vehicle_id !== history.vehicle_id) throw new Error('Le véhicule doit être identique.');
    const records = receiptRecords(database, uid, id, expense, history);
    try {
      await database.runTransaction(async transaction => {
        if (vehicleId) {
          const profile = await transaction.get(database.collection('clients').doc(uid));
          if (!vehicles.find(profile.data()?.vehicles, vehicleId)) throw new Error('Le véhicule a été retiré du profil.');
        }
        if (!active()) throw new Error('La session a changé.');
        for (const { ref, data } of records) transaction.set(ref, data);
      });
    } catch (error) {
      if (!active()) throw error;
      const confirmed = await Promise.all(records.map(async ({ ref, data }) => {
        try {
          const saved = (await ref.get({ source:'server' })).data();
          return saved && Object.keys(data).every(key => key === 'created_at' || saved[key] === data[key]);
        } catch { return false; }
      }));
      if (!confirmed.every(Boolean)) throw error;
    }
  }

  async function deleteReceiptExpense(database, uid, id, linked, active = () => true) {
    const expense = database.collection('expenses').doc(id);
    if (!linked) return expense.delete();
    const history = database.collection('service_history').doc(id);
    return database.runTransaction(async transaction => {
      const saved = (await transaction.get(expense)).data();
      if (saved?.client_uid !== uid || saved.history_id !== id || saved.receipt_id !== id || !active()) {
        throw new Error('La facture liée a changé. Actualise la liste avant de réessayer.');
      }
      transaction.delete(history);
      transaction.delete(expense);
    });
  }

  const api = { bindComposer, attachmentFeedback, bindAttachment, saveReceipt, deleteReceiptExpense };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GreazDelivery = api;
})(globalThis);
