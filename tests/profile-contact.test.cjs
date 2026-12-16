const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const contact = require('../greaz-contact.js');

test('service contact can use the current login email, a custom email or a phone alone', () => {
  const profile = { prenom: 'Camille', email: 'historical@example.test', phone: '514-555-0123' };
  const loginEmail = 'login@example.test';
  assert.deepEqual(contact.profileContact(profile, loginEmail), { email: loginEmail, phone: '+15145550123', channel: 'email' });
  const alternate = { ...profile, contact_email: 'service@EXAMPLE.TEST', contact_preference: 'phone' };
  assert.deepEqual(contact.profileContact(alternate, loginEmail), { email: 'service@example.test', phone: '+15145550123', channel: 'phone' });
  assert.deepEqual(contact.profileContact({ ...profile, contact_email: '' }, loginEmail), { email: null, phone: '+15145550123', channel: 'phone' });
  assert.equal(contact.profileReady({ prenom: 'Camille', contact_email: 'service@example.test' }), true);
  assert.equal(contact.profileReady({ ...profile, phone: '', contact_email: '' }, loginEmail), false);
});

test('changing the login email uses verification and prompts for recent password authentication when required', async () => {
  const html = readFileSync(require.resolve('../index.html'), 'utf8');
  const nodes = new Map();
  function node(id) {
    if (!nodes.has(id)) nodes.set(id, { value:'', hidden:false, isConnected:true, focus() { this.focused = true; } });
    return nodes.get(id);
  }
  const calls = [];
  const user = {
    email: 'login@example.test', providerData:[{ providerId:'password' }],
    async verifyBeforeUpdateEmail(email) {
      calls.push(['verify',email]);
      if (calls.length === 1) throw Object.assign(new Error(), { code:'auth/requires-recent-login' });
    },
    async reauthenticateWithCredential(credential) { calls.push(['reauthenticate',credential]); },
    async reload() { this.email = 'new@example.test'; }
  };
  node('profile-login-email-form').querySelector = () => node('submit');
  node('profile-email-reauth').hidden = true;
  const context = {
    document: { getElementById:node },
    firebase: { auth:{ EmailAuthProvider:{ credential(email) { return email; } } } },
    GreazContact:contact, GreazEnvironment:{ local:true }, window:{},
    captureClientSession:() => ({ user }), isClientSession:() => true, updateNavAccount() {}
  };
  runInNewContext(html.slice(html.indexOf('function bindProfileLoginEmail()'), html.indexOf('function renderProfileEdit()')), context);
  context.bindProfileLoginEmail();
  node('profile-new-email').value = 'new@example.test';
  const submit = () => node('profile-login-email-form').onsubmit({ preventDefault() {} });
  await submit();
  assert.equal(node('profile-email-reauth').hidden, false);
  assert.equal(user.email, 'login@example.test');
  node('profile-email-password').value = 'test-only';
  await submit();
  assert.deepEqual(calls, [['verify','new@example.test'],['reauthenticate','login@example.test'],['verify','new@example.test']]);
  assert.equal(node('profile-email-password').value, '');
  assert.equal(node('profile-email-reauth').hidden, true);
  assert.equal(user.email, 'login@example.test');
  await node('profile-email-refresh').onclick();
  assert.equal(node('profile-login-email').textContent, 'new@example.test');
});
