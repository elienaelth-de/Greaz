(function (root) {
  'use strict';

  function keyboardInset(layoutHeight, viewportHeight, offsetTop) {
    return Math.max(0, Math.round(layoutHeight - viewportHeight - offsetTop));
  }

  if (typeof module === 'object' && module.exports) module.exports = { keyboardInset };
  if (!root.document) return;

  const { document } = root;
  const stack = [];
  const blocked = new Set();
  let recentTrigger = null;
  let confirming = false;
  const top = () => stack.at(-1);
  const focused = () => document.activeElement;
  const canFocus = element => element instanceof HTMLElement && element.isConnected &&
    !element.closest('[inert], [hidden]') && Boolean(element.getClientRects().length) &&
    root.getComputedStyle(element).visibility === 'visible';
  const tabStops = node => [...node.querySelectorAll('button, a[href], input, select, textarea, summary, [tabindex]')]
    .filter(element => element.tabIndex >= 0 && !element.matches(':disabled, input[type="hidden"]') && canFocus(element));
  const focus = element => element?.focus({ preventScroll: true });

  function focusDialog(entry) {
    const label = entry.node.getAttribute('aria-labelledby');
    const heading = label && document.getElementById(label);
    if (canFocus(heading)) {
      heading.tabIndex = -1;
      focus(heading);
    } else focus(tabStops(entry.node)[0] || entry.node);
  }

  function syncBackground() {
    for (const node of blocked) node.inert = false;
    blocked.clear();
    if (!top()) return;
    stack.forEach((entry, index) => { entry.node.style.zIndex = String(2000 + index); });
    for (let node = top().node; node && node !== document.body; node = node.parentElement) {
      for (const sibling of node.parentElement.children) {
        if (sibling === node || sibling.inert || /^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(sibling.tagName)) continue;
        sibling.inert = true;
        blocked.add(sibling);
      }
    }
  }

  let bodyOverflow = '';
  function open(id, dismiss) {
    const node = document.getElementById(id);
    if (!node || stack.some(entry => entry.node === node)) return;
    const opener = recentTrigger && canFocus(recentTrigger) ? recentTrigger : focused();
    if (!stack.length) bodyOverflow = document.body.style.overflow;
    const entry = { node, dismiss, opener };
    stack.push(entry);
    node.classList.add('open');
    document.body.style.overflow = 'hidden';
    syncBackground();
    queueMicrotask(() => {
      if (top() === entry && !node.contains(focused())) focusDialog(entry);
    });
  }

  function close(id, { restoreFocus = true } = {}) {
    const index = stack.findIndex(entry => entry.node.id === id);
    if (index < 0) return;
    const wasTop = index === stack.length - 1;
    const [entry] = stack.splice(index, 1);
    entry.node.classList.remove('open');
    entry.node.style.removeProperty('z-index');
    if (!stack.length) document.body.style.overflow = bodyOverflow;
    syncBackground();
    if (!restoreFocus || !wasTop) return;
    if (canFocus(entry.opener) && (!top() || top().node.contains(entry.opener))) focus(entry.opener);
    else if (top()) focusDialog(top());
    else focus(['nav-account-btn', 'mtab-account', 'calculator-title'].map(id => document.getElementById(id)).find(canFocus));
  }

  document.addEventListener('click', event => {
    recentTrigger = event.target.closest('button,a[href],summary');
    queueMicrotask(() => { recentTrigger = null; });
  }, true);
  document.addEventListener('keydown', event => {
    const entry = top();
    if (!entry || confirming || event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      entry.dismiss();
    } else if (event.key === 'Tab') {
      const stops = tabStops(entry.node);
      const index = stops.indexOf(focused());
      if (!stops.length || index < 0 || (event.shiftKey ? index === 0 : index === stops.length - 1)) {
        event.preventDefault();
        focus((event.shiftKey ? stops.at(-1) : stops[0]) || entry.node);
      }
    }
  });
  document.addEventListener('focusin', event => {
    if (!confirming && top() && !top().node.contains(event.target)) focusDialog(top());
  });
  new MutationObserver(() => {
    if (!confirming && top() && !top().node.contains(focused())) focusDialog(top());
  }).observe(document.body, { childList: true, subtree: true });

  async function confirmAction({ title, text, confirmLabel = 'Supprimer' }) {
    if (confirming) return false;
    if (!root.Swal?.fire) return root.confirm([title, text].filter(Boolean).join('\n\n'));
    const opener = canFocus(recentTrigger) ? recentTrigger : focused();
    confirming = true;
    try {
      const result = await root.Swal.fire({
        titleText: title, text, icon: 'warning',
        showCancelButton: true, cancelButtonText: 'Annuler', confirmButtonText: confirmLabel,
        confirmButtonColor: '#a2231a', cancelButtonColor: '#505761',
        reverseButtons: true, focusConfirm: false, focusCancel: true, returnFocus: false,
        heightAuto: false, allowOutsideClick: false, keydownListenerCapture: true,
        customClass: { container: 'greaz-confirmation' }
      });
      return result.isConfirmed === true;
    } finally {
      confirming = false;
      if (canFocus(opener)) focus(opener);
    }
  }

  function dismissConfirmation() {
    if (confirming) root.Swal.close();
  }

  function setError(targets, message, anchor = targets[0]) {
    const id = anchor.id + '-validation';
    let feedback = document.getElementById(id);
    if (!message && !feedback) return;
    if (!feedback) {
      feedback = document.createElement('p');
      feedback.id = id;
      feedback.className = 'field-feedback';
      feedback.setAttribute('role', 'alert');
      anchor.after(feedback);
    }
    for (const field of targets) {
      const descriptions = new Set((field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean));
      if (message) {
        descriptions.add(id);
        field.setAttribute('aria-invalid', 'true');
      } else {
        descriptions.delete(id);
        field.removeAttribute('aria-invalid');
      }
      if (descriptions.size) field.setAttribute('aria-describedby', [...descriptions].join(' '));
      else field.removeAttribute('aria-describedby');
    }
    feedback.textContent = message || '';
    feedback.hidden = !message;
  }

  function revealField(field) {
    field.focus({ preventScroll: true });
    field.scrollIntoView({ block: 'center' });
  }

  const viewport = root.visualViewport;
  let editingField = null;
  function updateKeyboard() {
    const current = focused();
    const form = current?.matches('input:not([type="radio"],[type="checkbox"],[type="button"],[type="submit"]),textarea')
      && current.closest('#short-request, #cc-form, .drawer, #lp-card, #lead-capture, #form-card');
    const inset = form && viewport?.scale === 1 && document.documentElement.clientWidth <= 640
      ? keyboardInset(document.documentElement.clientHeight, viewport.height, viewport.offsetTop) : 0;
    if (editingField && editingField !== form) editingField.removeAttribute('data-keyboard');
    editingField = form;
    if (form) form.toggleAttribute('data-keyboard', inset > 90);
    document.body.toggleAttribute('data-keyboard', inset > 90);
    document.documentElement.style.setProperty('--greaz-keyboard-inset', inset + 'px');
    if (inset > 90) {
      const box = current.getBoundingClientRect();
      if (box.bottom > viewport.offsetTop + viewport.height - 76 || box.top < viewport.offsetTop + 55) {
        current.scrollIntoView({ block: 'center' });
      }
    }
  }
  if (viewport) {
    viewport.addEventListener('resize', updateKeyboard);
    viewport.addEventListener('scroll', updateKeyboard);
    document.addEventListener('focusin', updateKeyboard);
    document.addEventListener('focusout', () => queueMicrotask(updateKeyboard));
  }

  root.GreazAccess = { open, close, setError, revealField, confirmAction, dismissConfirmation };
})(globalThis);
