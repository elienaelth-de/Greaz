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

  window.loadLocalQuotes = async function () {
    const list = document.getElementById('local-quotes-list');
    const status = document.getElementById('local-quotes-status');
    list.replaceChildren();
    status.textContent = 'Chargement des soumissions…';
    try {
      const user = firebase.auth().currentUser;
      if (!user) throw new Error('Login required');
      const response = await fetch('/__test/admin/quotes', {
        headers: { Authorization: `Bearer ${await user.getIdToken()}` }
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { requests } = await response.json();
      list.replaceChildren(...requests.map(renderQuote));
      status.textContent = requests.length ? `${requests.length} soumission(s) récente(s) · lecture seule` : 'Aucune soumission locale pour le moment.';
    } catch {
      status.textContent = 'Impossible de charger les soumissions. Vérifie la connexion au compte administrateur local.';
    }
  };

  function renderQuote(quote) {
    const card = document.createElement('article');
    card.style.cssText = 'background:#fff;border:1px solid #e0e5ed;border-radius:14px;padding:16px';
    const heading = document.createElement('h3');
    heading.textContent = `${quote.reference} · ${quote.status}`;
    card.append(heading);
    const notification = { pending: 'En attente', sent: 'Envoyée', failed: 'Échec' }[quote.notification];
    const entry = { home: 'Accueil', client_drawer: 'Panneau de demande', price_checker: 'Vérificateur de prix', account: 'Mon espace' }[quote.entry];
    const check = quote.price_check;
    const currency = new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD' });
    const comparison = check && [check.repair_label, check.amount == null ? null : currency.format(check.amount),
      `${currency.format(check.range_min)} à ${currency.format(check.range_max)} (indicatif)`].filter(Boolean).join(' · ');
    const fields = [
      ['Client', quote.customer], [quote.contact.channel === 'phone' ? 'Téléphone choisi' : 'Courriel choisi', quote.contact.value],
      ['Secteur', quote.location], ['Adresse', quote.address], ['Besoin', quote.need], ['Code partenaire', quote.referral],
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
    return card;
  }
})();
