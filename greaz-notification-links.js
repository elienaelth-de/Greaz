(function (root) {
  'use strict';

  const destinations = Object.freeze({
    messages:'messages', garage_message:'messages',
    appointments:'mes-rendez-vous', 'mes-rendez-vous':'mes-rendez-vous', rdv_confirmed:'mes-rendez-vous',
    history:'historique', historique:'historique', facture_added:'historique',
    requests:'mes-demandes', 'mes-demandes':'mes-demandes'
  });
  const prefix = '#notification/';
  const workspace = 'mon-espace';
  const targetFor = value => typeof value === 'string' && Object.hasOwn(destinations,value)
    ? destinations[value] : workspace;

  async function audience(uid) {
    if (typeof uid !== 'string' || uid.length < 1 || uid.length > 128) return '';
    const input = new TextEncoder().encode('greaz-notification:v1:' + uid);
    const digest = await root.crypto.subtle.digest('SHA-256',input);
    return Array.from(new Uint8Array(digest),byte => byte.toString(16).padStart(2,'0')).join('');
  }

  async function fragment(payload = {}) {
    const route = targetFor(payload.target || payload.tab || payload.purpose);
    const tag = route === workspace ? '' : await audience(payload.recipient_uid).catch(() => '');
    return prefix + (tag ? route + '/' + tag : workspace);
  }

  function parse(hash) {
    if (typeof hash !== 'string' || !hash.startsWith(prefix)) return null;
    const match = /^#notification\/(messages|mes-rendez-vous|historique|mes-demandes)\/([a-f0-9]{64})$/.exec(hash);
    return match ? { route:match[1], tag:match[2] } : { route:workspace, tag:'' };
  }

  async function authorize(intent, uid) {
    if (!uid || !intent) return null;
    if (!intent.tag) return workspace;
    return await audience(uid) === intent.tag ? intent.route : workspace;
  }

  const api = { fragment,parse,authorize };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GreazNotificationLinks = api;
})(globalThis);
