const assert = require('node:assert/strict');
const { test } = require('node:test');
const contact = require('../greaz-contact.js');
const { send } = require('../greaz-requests.js');
const { create } = require('../greaz-session.js');
const { validateSubmission } = require('../contracts/requests-v1.cjs');
const { submission } = require('../test-support/request-examples.json')[0];

test('client and server agree on the supported contact formats', () => {
  const email = 'Alex+greaz@EXAMPLE.TEST';
  const phone = '1 (514) 555-1234';
  const customer = validateSubmission({
    ...submission,
    customer: {
      first_name: 'Alex', contact: { channel: 'email', value: email },
      secondary_contact: { channel: 'phone', value: phone }
    }
  }).customer;
  assert.equal(customer.contact.value, contact.email(email));
  assert.equal(customer.secondary_contact.value, contact.phone(phone));
  assert.equal(customer.contact.value, 'Alex+greaz@example.test');
  assert.equal(customer.secondary_contact.value, '+15145551234');
  assert.equal(contact.preferredChannel({ email, phone, preference:'phone' }), 'phone');
  assert.equal(contact.preferredChannel({ email, phone:'', preference:'phone' }), 'email');
  assert.equal(contact.email('alex@example'), null);
  assert.equal(contact.phone('514555'), null);
});

test('the request module preserves the guest cookie flow and sends a bearer only for a signed-in request', async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ url, ...options });
    return new Response();
  };
  const context = { isCurrent: () => true, fetcher };
  const signal = new AbortController().signal;
  await send({ ...context, guestSession:true, session:{ user:null, signal } });
  const user = { uid:'client', getIdToken:async () => 'fixture-token' };
  await send({ ...context, session:{ user, signal }, method:'POST', body:'{"fixture":true}' });
  assert.equal(calls[0].url, '/__test/request-session');
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.equal(calls[1].url, '/__test/requests');
  assert.equal(calls[1].headers.Authorization, 'Bearer fixture-token');
  assert.equal(calls[1].headers['Content-Type'], 'application/json');
  assert.equal(calls[1].body, '{"fixture":true}');
});

test('switching accounts while a token is requested cancels the pending send', async () => {
  let issueToken;
  const first = { uid:'first', getIdToken:() => new Promise(resolve => { issueToken = resolve; }) };
  let user = first;
  const state = create(() => user, () => false);
  state.change(user.uid);
  const session = state.capture(first);
  const response = send({
    session, isCurrent:state.isCurrent,
    fetcher:() => assert.fail('The old account must not send'),
    beforeSend:() => assert.fail('The old draft must not be marked as attempted')
  });
  user = { uid:'second' };
  state.change(user.uid);
  issueToken('old-token');
  await assert.rejects(response, /Session terminée/);
  assert.equal(session.signal.aborted, true);
});
