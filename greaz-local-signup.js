(function (root) {
  'use strict';

  async function initializeProfile(database, uid, profile) {
    const ref = database.collection('clients').doc(uid);
    return database.runTransaction(async transaction => {
      if ((await transaction.get(ref)).exists) return false;
      transaction.set(ref, profile);
      return true;
    });
  }

  if (typeof module === 'object' && module.exports) module.exports = { initializeProfile };
  if (!root?.GreazEnvironment) return;

  let submitting = false;
  const element = id => document.getElementById(id);
  const newSignup = GreazDrafts.openDraft('inscription');
  const newSignupFields = ['s-short-name', 's-short-surname', 's-short-email'];
  const draftKey = uid => `signup-name:${uid}`;
  const surnameKey = uid => `signup-surname:${uid}`;

  function saveName(uid, { firstName, lastName }) {
    GreazDrafts.openDraft('profil-a-terminer', uid).save({ firstName, lastName });
  }
  function pendingNames(uid) {
    const saved = GreazDrafts.openDraft('profil-a-terminer', uid).load();
    if (saved) return saved;
    let legacy;
    try {
      legacy = { firstName: localStorage.getItem(draftKey(uid)) || '', lastName: localStorage.getItem(surnameKey(uid)) || '' };
    } catch { return { firstName: '', lastName: '' }; }
    clearName(uid);
    if (legacy.firstName || legacy.lastName) saveName(uid, legacy);
    return legacy;
  }
  function clearName(uid) {
    GreazDrafts.openDraft('profil-a-terminer', uid).clear();
    try {
      localStorage.removeItem(draftKey(uid));
      localStorage.removeItem(surnameKey(uid));
    } catch {}
  }

  const nameFields = `<div class="ff2">
    <div class="ff"><label for="s-short-name">Prénom <span aria-hidden="true">*</span></label><input id="s-short-name" type="text" placeholder="Jean" maxlength="80" autocomplete="given-name" required></div>
    <div class="ff"><label for="s-short-surname">Nom</label><input id="s-short-surname" type="text" placeholder="Tremblay" maxlength="80" autocomplete="family-name"></div>
  </div>`;

  function bindSubmit(handler) {
    element('s-short-form').addEventListener('submit', async event => {
      event.preventDefault();
      if (submitting) return;
      const nameInput = element('s-short-name');
      const firstName = nameInput.value.trim();
      if (!firstName) {
        greazMeasure('signup', 'validation_failed', 'email', 'identity');
        showError('Indique ton prénom.');
        nameInput.focus();
        return;
      }
      const button = element('s-short-submit');
      const original = button.textContent;
      submitting = true;
      button.disabled = true;
      button.textContent = 'Un instant…';
      element('s-short-error').hidden = true;
      greazMeasure('signup', 'submit_attempted', 'email');
      const lastName = element('s-short-surname').value.trim();
      try { await handler({ firstName, lastName }); }
      finally {
        submitting = false;
        button.disabled = false;
        button.textContent = original;
      }
    });
  }

  function showError(message) {
    const error = element('s-short-error');
    if (!error) return;
    error.textContent = message;
    error.hidden = false;
  }

  async function finish(user, names) {
    saveName(user.uid, names);
    try {
      if (firebase.auth().currentUser?.uid !== user.uid) throw new Error('Auth session changed');
      const created = await initializeProfile(db, user.uid, {
        prenom: names.firstName, nom: names.lastName, email: user.email, vehicles: [], points: 0, vehicle_setup_prompt: true,
        referral_code: getReferralCode(), created_at: firebase.firestore.FieldValue.serverTimestamp()
      });
      clearName(user.uid);
      if (created) greazMeasure('signup', 'signup_completed', 'email');
      if (firebase.auth().currentUser?.uid === user.uid) {
        await loadClientProfile(user);
      }
    } catch {
      greazMeasure('signup', 'signup_failed', 'email', 'account');
      if (element('account-page').classList.contains('open') && firebase.auth().currentUser?.uid === user.uid) {
        resume(user);
        showError('Ton compte existe. Le profil n’a pas pu être enregistré. Réessaie pour terminer l’inscription.');
      }
    }
  }

  function open(prefill) {
    if (firebase.auth().currentUser) {
      profileLoading();
      loadClientProfile(firebase.auth().currentUser);
      return;
    }
    greazMeasure('signup', 'flow_started', 'email');
    element('account-title').textContent = 'Créer mon compte';
    element('account-body').innerHTML = `<form id="s-short-form">
      <div id="s-short-error" role="alert" hidden></div>
      ${nameFields}
      <div class="ff"><label for="s-short-email">Courriel</label><input id="s-short-email" type="email" maxlength="254" autocomplete="username" required></div>
      <div class="ff"><label for="s-short-password">Mot de passe</label><input id="s-short-password" type="password" minlength="6" autocomplete="new-password" aria-describedby="s-short-password-hint" required><small id="s-short-password-hint">Au moins 6 caractères.</small></div>
      <details class="signup-policy"><summary>Conditions d’utilisation</summary>${legalTermsHtml()}</details>
      <details class="signup-policy"><summary>Politique de confidentialité</summary>${legalPrivacyHtml()}</details>
      <button class="btn-submit blue" id="s-short-submit" type="submit">Créer mon compte</button>
      <div class="auth-switch">Déjà un compte ? <button type="button" class="signup-link" id="s-short-login">Me connecter</button></div>
      <div class="auth-switch" id="s-short-reset-row" hidden><button type="button" class="signup-link" id="s-short-reset">Mot de passe oublié ?</button></div>
    </form>`;
    element('s-short-name').value = prefill?.firstName || '';
    element('s-short-surname').value = prefill?.lastName || '';
    element('s-short-email').value = prefill?.email || '';
    const signupForm = element('s-short-form');
    if (!prefill) {
      const values = newSignup.load()?.values;
      if (values) GreazDrafts.restore(signupForm,values);
      else {
        const previous = GreazDrafts.openDraft('inscription-etapes');
        const step = previous.load()?.[1]?.values;
        GreazDrafts.restore(signupForm,{
          's-short-name':step?.['s-prenom'], 's-short-surname':step?.['s-nom'], 's-short-email':step?.['s-email']
        });
        previous.clear();
      }
    }
    signupForm.addEventListener('input', () => {
      newSignup.save({ values: GreazDrafts.capture(signupForm, newSignupFields) });
    });
    element('s-short-login').onclick = () => renderAuth('login', element('s-short-email').value.trim());
    element('s-short-reset').onclick = () => {
      renderAuth('login', element('s-short-email').value.trim());
      resetPass();
    };
    bindSubmit(async names => {
      const email = element('s-short-email').value.trim();
      const passwordInput = element('s-short-password');
      const password = passwordInput.value;
      try {
        const { user } = await firebase.auth().createUserWithEmailAndPassword(email, password);
        passwordInput.value = '';
        newSignup.clear();
        greazMeasure('signup', 'auth_created', 'email');
        await finish(user, names);
      } catch (error) {
        passwordInput.value = '';
        greazMeasure('signup', 'signup_failed', 'email', 'account');
        const messages = {
          'auth/email-already-in-use': 'Ce courriel est déjà associé à un compte. Connecte-toi ou réinitialise ton mot de passe.',
          'auth/invalid-email': 'Vérifie ton adresse courriel.',
          'auth/weak-password': 'Choisis un mot de passe d’au moins 6 caractères.',
          'auth/too-many-requests': 'Trop de tentatives. Réessaie dans quelques minutes.'
        };
        showError(messages[error.code] || 'Impossible de confirmer la création du compte. Réessaie ou connecte-toi pour reprendre.');
        const reset = element('s-short-reset-row');
        if (reset) reset.hidden = error.code !== 'auth/email-already-in-use';
      }
    });
  }

  function resume(user) {
    element('account-title').textContent = 'Terminer mon inscription';
    element('account-body').innerHTML = `<form id="s-short-form">
      <p>Ton compte existe déjà. Ajoute ton prénom pour accéder à Mon espace.</p>
      <div id="s-short-error" role="alert" hidden></div>
      ${nameFields}
      <button class="btn-submit blue" id="s-short-submit" type="submit">Terminer mon inscription</button>
      <div class="auth-switch"><button class="signup-link" type="button" onclick="clientLogout()">Me déconnecter</button></div>
    </form>`;
    const { firstName, lastName } = pendingNames(user.uid);
    element('s-short-name').value = firstName;
    element('s-short-surname').value = lastName;
    bindSubmit(names => finish(user, names));
  }

  function profileLoading() {
    element('account-title').textContent = 'Mon espace Greaz';
    element('account-body').innerHTML = '<p role="status">Chargement de ton profil…</p>';
  }

  function profileUnavailable(user) {
    element('account-title').textContent = 'Mon espace Greaz';
    element('account-body').innerHTML = '<p role="alert">Ton profil est temporairement indisponible.</p><button type="button" class="btn-submit blue" id="s-short-retry">Réessayer</button><div class="auth-switch"><button class="signup-link" type="button" onclick="clientLogout()">Me déconnecter</button></div>';
    element('s-short-retry').onclick = () => {
      profileLoading();
      loadClientProfile(user);
    };
  }

  root.GreazSignup = { busy: () => submitting, open, resume, profileLoading, profileUnavailable,
    clearDraft(uid) { newSignup.clear(); if (uid) clearName(uid); } };
})(typeof window === 'undefined' ? null : window);
