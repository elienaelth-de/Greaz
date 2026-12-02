const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { keyboardInset } = require('../greaz-accessibility.js');

test('a mobile viewport offset does not inflate the keyboard inset', () => {
  assert.equal(keyboardInset(844, 844, 0), 0);
  assert.equal(keyboardInset(844, 540, 34), 270);
  assert.equal(keyboardInset(844, 844, 12), 0);
});

test('the prospect dialog waits while a visitor is writing or has a saved draft', () => {
  const source = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const popup = source.slice(source.indexOf('function lpTryShow()'), source.indexOf('function lpClose()'));
  for (const state of [
    { visibleForm: true },
    { editing: true },
    { draft: 'demande' },
    { draft: 'conciergerie' },
    {},
  ]) {
    let opened = false;
    vm.runInNewContext(popup + '\nlpTryShow();', {
      lpSeen: () => false,
      firebase: { auth: () => ({ currentUser: null }) },
      clientUser: null,
      document: {
        getElementById: () => ({ classList: { contains: () => false } }),
        querySelector: () => state.visibleForm,
        activeElement: { matches: () => state.editing },
      },
      GreazDrafts: { openDraft: kind => ({ load: () => state.draft === kind }) },
      GreazAccess: { open: () => { opened = true; } },
      lpClose() {},
      lpMarkSeen() {},
      lpRenderForm() {},
    });
    assert.equal(opened, Object.keys(state).length === 0, JSON.stringify(state));
  }
});
