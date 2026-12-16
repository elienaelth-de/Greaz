/* GZ-04: bounded, in-memory measurements. No storage or network transport. */
(function (root) {
  'use strict';
  var ENTRIES = ['concierge', 'client_drawer', 'booking', 'maintenance_popup', 'maintenance_simulator', 'signup',
    'request_home', 'request_account', 'request_price_checker', 'request_client_drawer', 'claim'];
  var EVENTS = ['flow_started', 'submit_attempted', 'validation_failed', 'record_saved', 'record_failed', 'record_queued',
    'auth_created', 'signup_completed', 'signup_failed', 'claim_confirmed', 'claim_failed'];
  var DIMENSIONS = {
    contact: ['phone', 'email', 'both', 'unknown'],
    group: ['problem', 'identity', 'contact', 'location', 'vehicle', 'availability', 'account', 'profile', 'multiple', 'unknown'],
    status: ['nouveau', 'attente_abonnement', 'en_attente', 'unknown']
  };
  function allowedEvent(entry,event) {
    if (ENTRIES.indexOf(entry) < 0 || EVENTS.indexOf(event) < 0) return false;
    if (entry === 'claim') return ['flow_started', 'submit_attempted', 'claim_confirmed', 'claim_failed'].indexOf(event) >= 0;
    return event !== 'claim_confirmed' && event !== 'claim_failed';
  }
  function createTracker(options) {
    var enabled = options.enabled === true;
    var now = options.now || Date.now;
    var device = ['mobile', 'tablet', 'desktop'].indexOf(options.device) >= 0 ? options.device : 'desktop';
    var environment = options.environment === 'production' ? 'production' : 'local';
    var events = [], flows = {}, nextId = 0, dropped = 0;
    function record(entry, event, dimensions) {
      if (!enabled || !allowedEvent(entry,event)) return false;
      dimensions = dimensions || {};
      // Reject arbitrary fields and values rather than forwarding user content.
      var safeDimensions = {};
      if (Object.keys(dimensions).some(function (key) {
        if (!Object.prototype.hasOwnProperty.call(DIMENSIONS, key)) return true;
        var value = dimensions[key];
        if (DIMENSIONS[key].indexOf(value) < 0) return true;
        safeDimensions[key] = value;
        return false;
      })) return false;
      dimensions = safeDimensions;
      if (!flows[entry] || (flows[entry].finished && (event === 'flow_started' || event === 'submit_attempted'))) {
        flows[entry] = { id: ++nextId, start: now(), finished: false };
        push('flow_started', {});
      }
      if (event === 'flow_started') return true;
      push(event, dimensions);
      if (['record_saved', 'signup_completed', 'claim_confirmed'].indexOf(event) >= 0) flows[entry].finished = true;
      return true;
      function push(name, dims) {
        if (events.length >= 500) { dropped++; return; }
        events.push({
          flow: flows[entry].id, entry: entry, event: name, device: device,
          elapsed_ms: Math.min(3600000, Math.max(0, Math.round((now() - flows[entry].start) / 100) * 100)),
          contact: dims.contact || 'unknown', group: dims.group || 'unknown', status: dims.status || 'unknown'
        });
      }
    }
    return {
      record: record,
      snapshot: function () { return JSON.parse(JSON.stringify({ schema_version: 1, environment: environment, dropped_events: dropped, events: events })); },
      clear: function () { events = []; flows = {}; nextId = 0; dropped = 0; }
    };
  }
  if (typeof module === 'object' && module.exports) module.exports = { createTracker: createTracker, ENTRIES: ENTRIES, EVENTS: EVENTS, DIMENSIONS: DIMENSIONS, allowedEvent: allowedEvent };
  if (root && root.document) {
    var tracker = createTracker({
      enabled: !!(root.GreazEnvironment && root.GreazEnvironment.local),
      environment: root.GreazEnvironment && root.GreazEnvironment.local ? 'local' : 'production',
      device: root.innerWidth < 768 ? 'mobile' : root.innerWidth < 1024 ? 'tablet' : 'desktop'
    });
    root.GreazMetrics = tracker;
    root.greazMeasure = function (entry, event, contact, group, status) {
      try { tracker.record(entry, event, { contact: contact || 'unknown', group: group || 'unknown', status: status || 'unknown' }); } catch (e) {}
    };
    root.document.addEventListener('focusin', function (event) {
      var id = event.target && event.target.id || '';
      var entry = /^cc-/.test(id) ? 'concierge' : /^c_/.test(id) ? 'client_drawer' : /^b_/.test(id) ? 'booking'
        : /^lp-/.test(id) ? 'maintenance_popup' : /^lead-/.test(id) ? 'maintenance_simulator' : /^s-/.test(id) ? 'signup' : null;
      if (entry) tracker.record(entry, 'flow_started');
    });
  }
})(typeof window === 'undefined' ? null : window);
