const assert = require('node:assert/strict');
const { test } = require('node:test');
const { openDraft, openOutbox, capture, restore } = require('../greaz-drafts.js');
const { newAttempt, createLead } = require('../greaz-requests.js');

test('drafts persist across openings, expire and stay scoped to their account', () => {
  const entries = new Map();
  let time = 10;
  const options = {
    now: () => time,
    storage: {
      getItem: key => entries.get(key) ?? null,
      setItem: (key, value) => entries.set(key, value),
      removeItem: key => entries.delete(key)
    }
  };
  assert.equal(openDraft('demande', 'owner', options).save({ values: { sector: 'Laval' } }), true);
  assert.deepEqual(openDraft('demande', 'owner', options).load(), { values: { sector: 'Laval' } });
  assert.equal(openDraft('demande', 'other', options).load(), null);
  time += 24 * 60 * 60 * 1000;
  assert.equal(openDraft('demande', 'owner', options).load(), null);
  assert.equal(entries.size, 0);
  assert.equal(openDraft('demande', 'owner', { storage: {} }).save({ a: 1 }), false);
});

test('field capture and restore exclude passwords even if explicitly included', () => {
  const inputs = { '#name': { type: 'text', value: 'Camille' }, '#login': { type: 'password', value: 'secret' } };
  const container = { querySelector: selector => inputs[selector] };
  assert.deepEqual(capture(container, ['name', 'login']), { name: 'Camille' });
  restore(container, { name: 'Alex', login: 'replacement' });
  assert.equal(inputs['#name'].value, 'Alex');
  assert.equal(inputs['#login'].value, 'secret');
});

test('pending calculator attempts survive a new tab and completing one leaves the other intact', () => {
  const entries = new Map();
  const storage = {
    get length() { return entries.size; }, key: index => Array.from(entries.keys())[index],
    getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key)
  };
  const first = { ...newAttempt({}), createdAt: '2026-12-01T15:00:00.000Z' };
  const second = { ...newAttempt({}), createdAt: '2026-12-01T15:05:00.000Z' };
  assert.equal(openOutbox('entretien', { storage }).save(first.id, { attempt: first }), true);
  assert.equal(openOutbox('entretien', { storage }).save(second.id, { attempt: second }), true);
  const reopened = openOutbox('entretien', { storage });
  assert.equal(reopened.oldest().attempt.id, first.id);
  reopened.settle(first.id);
  assert.equal(reopened.save(first.id, { attempt: first }), false);
  assert.equal(reopened.oldest().attempt.id, second.id);
});

test('a lost receipt stays pending and retry sends the same create-only identifier', async () => {
  const attempt = newAttempt({ status: 'nouveau', client_email: 'fixture@example.test' });
  const requests = [];
  const fetcher = async (url, options) => {
    requests.push({ url, body: options.body });
    if (requests.length === 1) throw new TypeError('Network error');
    if (requests.length === 2) return Response.json({ error: { status: 'ALREADY_EXISTS' } }, { status: 409 });
    return Response.json({}, { status: 403 });
  };
  const args = { local: true, attempt, fetcher };
  assert.equal(await createLead(args), 'pending');
  assert.equal(await createLead(args), 'saved');
  assert.equal(await createLead(args), 'failed');
  assert.deepEqual(requests[0], requests[1]);
  assert.equal(new URL(requests[0].url).searchParams.get('documentId'), attempt.id);
});
