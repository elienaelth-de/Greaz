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

test('destructive confirmations default to cancel and require an explicit confirmation', async () => {
  let options, respond;
  const source = fs.readFileSync(path.join(__dirname, '../greaz-accessibility.js'), 'utf8');
  const context = vm.createContext({
    document: { body: {}, addEventListener() {} },
    MutationObserver: class { observe() {} },
    HTMLElement: class {},
    Swal: { fire(params) { options = params; return new Promise(resolve => { respond = resolve; }); } },
  });
  vm.runInContext(source, context);
  const action = { title: 'Supprimer cette demande ?', text: 'Réf. GZ-TEST' };
  const pending = context.GreazAccess.confirmAction(action);
  assert.equal(options.focusCancel, true);
  assert.equal(options.confirmButtonText, 'Supprimer');
  assert.equal(await context.GreazAccess.confirmAction(action), false);
  respond({ isDismissed: true });
  assert.equal(await pending, false);
  const confirmed = context.GreazAccess.confirmAction(action);
  respond({ isConfirmed: true });
  assert.equal(await confirmed, true);
});

test('the prospect dialog opens on demand and never interrupts another open form', () => {
  const source = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const setup = source.slice(source.indexOf('function initLeadPopup()'), source.indexOf('function lpTryShow()'));
  assert.doesNotMatch(setup, /setTimeout|mouseout|lpTryShow/);
  const popup = source.slice(source.indexOf('function lpTryShow()'), source.indexOf('function lpClose()'));
  for (const visibleForm of [true, false]) {
    let opened = false;
    vm.runInNewContext(popup + '\nlpTryShow();', {
      greazAuthReady: true,
      firebase: { auth: () => ({ currentUser: null }) },
      clientUser: null,
      document: {
        getElementById: () => ({ classList: { contains: () => false } }),
        querySelector: () => visibleForm,
      },
      GreazAccess: { open: () => { opened = true; } },
      lpClose() {},
      lpRenderForm() {},
    });
    assert.equal(opened, !visibleForm);
  }
});
