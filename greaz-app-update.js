(function () {
  'use strict';
  const serviceWorker = navigator.serviceWorker;
  const localPwaTest = Boolean(window.GreazEnvironment?.local) &&
    new URLSearchParams(window.location.search).has('pwa-test');
  let testStatus = 'Initialisation du cache PWA…';
  const notice = document.createElement('aside');
  notice.setAttribute('aria-label', 'État de Greaz');
  notice.style.cssText = 'position:fixed;z-index:12000;bottom:max(12px,env(safe-area-inset-bottom));right:12px;max-width:min(380px,calc(100vw - 24px));padding:12px 16px;border-radius:12px;background:#171a20;color:#fff;font:500 14px/1.4 system-ui;box-shadow:0 6px 24px #1114';
  notice.hidden = true;
  const connection = document.createElement('p');
  connection.style.margin = '0';
  connection.setAttribute('role', 'status');
  const update = document.createElement('button');
  update.type = 'button';
  update.textContent = 'Appliquer la mise à jour';
  update.style.cssText = 'font:inherit;cursor:pointer;margin:4px 0;color:#182865;background:#fff;border:0;padding:8px 12px;border-radius:7px';
  update.hidden = true;
  notice.append(connection, update);
  document.body.append(notice);

  let waiting = null;
  let changed = false;
  let applying = false;
  const refreshNotice = () => {
    connection.textContent = !navigator.onLine
      ? 'Hors connexion. Les données ne sont pas actualisées. Reconnecte-toi pour envoyer.'
      : document.getElementById('short-request') &&
      (typeof window.firebase?.firestore !== 'function' || typeof window.firebase?.auth !== 'function')
      ? 'Certains services n’ont pas chargé. Reconnecte-toi pour utiliser les demandes.'
      : localPwaTest ? testStatus : '';
    connection.hidden = !connection.textContent;
    notice.hidden = connection.hidden && update.hidden;
  };
  const offerUpdate = () => {
    update.hidden = !waiting && !changed;
    refreshNotice();
  };
  const reload = () => {
    if (!window.dispatchEvent(new Event('greaz:before-reload', { cancelable: true }))) {
      changed = true;
      applying = false;
      update.disabled = false;
      update.textContent = 'Appliquer après l’envoi';
      offerUpdate();
      return;
    }
    window.location.reload();
  };
  update.onclick = () => {
    if (changed) return reload();
    if (!waiting || applying) return;
    applying = true;
    update.disabled = true;
    try { waiting.postMessage({ type: 'SKIP_WAITING' }); }
    catch {
      applying = false;
      update.disabled = false;
    }
  };
  window.addEventListener('online', refreshNotice);
  window.addEventListener('offline', refreshNotice);
  window.addEventListener('load', refreshNotice, { once: true });
  refreshNotice();

  if (!serviceWorker || (window.GreazEnvironment?.local && !localPwaTest)) return;
  let controller = serviceWorker.controller;
  serviceWorker.addEventListener('controllerchange', () => {
    const next = serviceWorker.controller;
    if (next) {
      testStatus = 'Cache PWA prêt.';
      refreshNotice();
    }
    if (controller && next && controller !== next) {
      waiting = null;
      if (applying) return reload();
      changed = true;
      offerUpdate();
    }
    controller = next;
  });
  serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(registration => {
    if(serviceWorker.controller) testStatus = 'Cache PWA prêt.';
    function checkWaiting() {
      waiting = serviceWorker.controller ? registration.waiting : null;
      offerUpdate();
    }
    checkWaiting();
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', checkWaiting);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') registration.update().catch(() => {});
    });
    return registration.update();
  }).catch(() => {
    testStatus = 'Le cache PWA est indisponible.';
    refreshNotice();
  });
})();
