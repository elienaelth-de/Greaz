(function () {
  'use strict';
  if (!GreazEnvironment.local) return;

  const proofPattern = /^[a-f0-9]{64}$/;
  const fragmentKey = 'reprendre-demande';
  const element = id => document.getElementById(id);
  let active = null;
  let claimRequest = null;
  let receiptVersion = 0;

  function proofFrom(value) {
    const text = value.trim();
    if (proofPattern.test(text)) return text;
    const separator = text.indexOf('#');
    const proof = separator < 0 ? null : new URLSearchParams(text.slice(separator + 1)).get(fragmentKey);
    return proofPattern.test(proof || '') ? proof : null;
  }

  function openFlow(proof, prefill = null) {
    if (!greazAuthReady) {
      window.addEventListener('greaz:auth-ready', () => openFlow(proof, prefill), { once: true });
      return;
    }
    active = { proof, prefill };
    openAccount();
    if (!firebase.auth().currentUser) renderAuth('signup');
  }

  function showReceipt(claim, submitted) {
    const version = ++receiptVersion;
    const offer = element('short-claim-offer');
    offer.hidden = !proofPattern.test(claim?.proof || '');
    element('short-claim-link').hidden = true;
    element('short-claim-link').value = '';
    element('short-claim-status').textContent = '';
    if (offer.hidden) {
      element('short-claim-start').onclick = null;
      element('short-claim-copy').onclick = null;
      return;
    }
    const customer = submitted.customer;
    const email = [customer.contact, customer.secondary_contact].find(contact => contact?.channel === 'email')?.value || '';
    element('short-claim-start').onclick = () => openFlow(claim.proof, { firstName: customer.first_name, lastName: customer.last_name, email });
    element('short-claim-copy').onclick = async () => {
      const link = `${location.origin}/#${fragmentKey}=${claim.proof}`;
      try {
        await navigator.clipboard.writeText(link);
        if (version !== receiptVersion) return;
        element('short-claim-status').textContent = 'Lien privé copié.';
      } catch {
        if (version !== receiptVersion) return;
        const input = element('short-claim-link');
        input.value = link;
        input.hidden = false;
        input.focus();
        input.select();
      }
    };
  }

  function showAccountClaim() {
    if (!active || !clientUser || !element('account-page').classList.contains('open')) return false;
    if (element('claim-confirm')) return true;
    element('account-title').textContent = 'Rattacher ma demande';
    element('account-body').innerHTML = `<p>La demande sera ajoutée au compte <strong id="claim-account"></strong>.</p>
      <p id="claim-result" role="status"></p>
      <button type="button" class="btn-submit blue" id="claim-confirm">Rattacher à ce compte</button>
      <button type="button" class="signup-link" id="claim-later">Plus tard</button>`;
    element('claim-account').textContent = clientUser.email;
    element('claim-confirm').onclick = confirmClaim;
    element('claim-later').onclick = () => { active = null; showClaimDestination(); };
    return true;
  }

  function showClaimDestination(){
    if(greazRoute() === 'mes-demandes') showAccountRoute('mes-demandes',true,true);
    else renderAccount();
  }

  async function confirmClaim() {
    if (claimRequest || !active || !clientUser) return;
    const attempt = active;
    const session = captureClientSession();
    if (!isClientSession(session)) return;
    const controller = new AbortController();
    claimRequest = controller;
    const button = element('claim-confirm');
    const later = element('claim-later');
    const feedback = element('claim-result');
    button.disabled = later.disabled = true;
    feedback.textContent = 'Rattachement en cours…';
    greazMeasure('claim', 'submit_attempted');
    try {
      const response = await sendClientRequest({
        path:'/claim', session, method:'POST', signal:controller.signal, beforeSend: () => active === attempt,
        body: JSON.stringify({ proof: attempt.proof })
      });
      const result = await response.json();
      if (!isClientSession(session) || active !== attempt) return;
      if (response.ok && result.request?.public_reference) {
        greazMeasure('claim', 'claim_confirmed');
        active = null;
        if (element('account-page').classList.contains('open')) {
          showClaimDestination();
          toast('Ta demande est rattachée à ton compte.', 'ok');
        }
        return;
      }
      const messages = {
        CLAIM_INVALID: 'Ce lien est invalide. Vérifie que tu as copié le lien privé au complet.',
        CLAIM_EXPIRED: 'Ce lien a expiré.',
        CLAIM_USED: 'Ce lien a déjà été utilisé avec un autre compte.'
      };
      greazMeasure('claim', 'claim_failed');
      feedback.textContent = messages[result.error?.code] || 'Le rattachement n’a pas pu être confirmé. Réessaie.';
    } catch {
      if (isClientSession(session) && active === attempt) {
        greazMeasure('claim', 'claim_failed');
        feedback.textContent = 'Le rattachement n’a pas pu être confirmé. Réessaie.';
      }
    } finally {
      if (claimRequest === controller) claimRequest = null;
      button.disabled = later.disabled = false;
    }
  }

  function enterProof() {
    element('account-title').textContent = 'Retrouver une demande';
    element('account-body').innerHTML = `<form id="claim-form"><div class="ff"><label for="claim-proof">Lien privé de ta demande</label>
      <input id="claim-proof" type="text" autocomplete="off" required></div><p id="claim-entry-error" role="status"></p>
      <button type="submit" class="btn-submit blue">Continuer</button><button type="button" class="signup-link" id="claim-back">Retour</button></form>`;
    element('claim-back').onclick = () => { active = null; showClaimDestination(); };
    element('claim-form').onsubmit = event => {
      event.preventDefault();
      const proof = proofFrom(element('claim-proof').value);
      if (!proof) {
        element('claim-entry-error').textContent = 'Colle le lien privé obtenu après l’envoi de ta demande.';
        return;
      }
      active = { proof, prefill: null };
      showClaimDestination();
    };
  }

  async function requestPage(user, { after, appointments, size } = {}) {
    const params = new URLSearchParams();
    if(after) params.set('after',after);
    if(appointments) params.set('kind','appointments');
    if(size) params.set('size',String(size));
    const response = await sendClientRequest({ path:'/mine'+(params.size ? '?'+params : ''), user });
    if (!response.ok) {
      const code = response.status === 403 ? 'permission-denied' : response.status === 401 ? 'unauthenticated' : 'unavailable';
      throw Object.assign(new Error('Requests unavailable'), { code });
    }
    return response.json();
  }

  window.GreazClaim = { showReceipt, showAccountClaim, enterProof, requestPage, prefill: () => active?.prefill,
    close: () => { active = null; claimRequest?.abort(); claimRequest = null; } };
  const params = new URLSearchParams(location.hash.slice(1));
  if (params.has(fragmentKey)) {
    const proof = params.get(fragmentKey);
    history.replaceState(history.state, '', location.pathname + location.search);
    if (proofPattern.test(proof)) {
      window.addEventListener('DOMContentLoaded', () => openFlow(proof), { once: true });
    }
  }
})();
