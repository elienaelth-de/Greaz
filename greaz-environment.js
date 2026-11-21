/* Shared by both entry points. Loopback always uses the demo project. */
(function () {
  'use strict';
  var local = ['localhost', '127.0.0.1', '[::1]'].indexOf(location.hostname) !== -1;
  var projectId = 'demo-greaz';
  window.GreazEnvironment = {
    local: local,
    initializeFirebase: function (productionConfig) {
      firebase.initializeApp(local ? {
        projectId: projectId, apiKey: 'demo-api-key', authDomain: 'localhost', appId: 'demo-greaz-web'
      } : productionConfig);
      var database = firebase.firestore();
      if (local) {
        database.useEmulator('127.0.0.1', 8080);
        if (typeof firebase.auth === 'function') firebase.auth().useEmulator('http://127.0.0.1:9099');
      }
      return database;
    },
    configureEmail: function () {
      if (local) {
        emailjs.send = function (service, template, data) {
          return fetch('/__test/services/email', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
          });
        };
      }
    },
    serviceUrl: function (name, productionUrl) {
      return local ? '/__test/services/' + name : productionUrl;
    },
    paymentUrl: function (productionUrl) {
      return local ? '/__test/payment' : productionUrl;
    }
  };
  if (local) {
    // Separate local forms, queues and counters from any previous production session.
    ['getItem', 'setItem', 'removeItem'].forEach(function (method) {
      var original = Storage.prototype[method];
      Storage.prototype[method] = function (key, value) {
        return original.call(this, 'demo-greaz:' + key, value);
      };
    });
    document.addEventListener('DOMContentLoaded', function () {
      var banner = document.createElement('div');
      banner.textContent = 'TEST LOCAL — données fictives · courriels, notifications et paiements simulés';
      banner.style.cssText = 'position:sticky;top:0;z-index:100000;padding:8px;background:#fff2bd;color:#302600;text-align:center;font:14px sans-serif';
      document.body.prepend(banner);
    });
  }
})();
