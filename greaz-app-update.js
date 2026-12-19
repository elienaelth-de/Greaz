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
  notice.append(connection);
  document.body.append(notice);

  const refreshNotice = () => {
    connection.textContent = !navigator.onLine
      ? 'Hors connexion. Les données ne sont pas actualisées. Reconnecte-toi pour envoyer.'
      : document.getElementById('short-request') &&
      (typeof window.firebase?.firestore !== 'function' || typeof window.firebase?.auth !== 'function')
      ? 'Certains services n’ont pas chargé. Reconnecte-toi pour utiliser les demandes.'
      : localPwaTest ? testStatus : '';
    notice.hidden = !connection.textContent;
  };
  window.addEventListener('online', refreshNotice);
  window.addEventListener('offline', refreshNotice);
  window.addEventListener('load', refreshNotice, { once: true });
  refreshNotice();

  if (!serviceWorker || (window.GreazEnvironment?.local && !localPwaTest)) return;
  // The browser keeps the new worker waiting until the last controlled tab closes.
  // Never reload an open page, even if another window changes the controller.
  const showReady = () => {
    if(serviceWorker.controller && localPwaTest){
      testStatus = 'Cache PWA prêt.';
      refreshNotice();
    }
  };
  serviceWorker.addEventListener('controllerchange', showReady);
  serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(registration => {
    showReady();
    const checkForUpdate = () => {
      if(!document.hidden && navigator.onLine && !registration.waiting && !registration.installing){
        registration.update().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', checkForUpdate);
    window.addEventListener('online', checkForUpdate);
    checkForUpdate();
  }).catch(() => {
    testStatus = 'Le cache PWA est indisponible.';
    refreshNotice();
  });
})();
