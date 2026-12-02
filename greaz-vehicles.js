(function (root) {
  'use strict';

  function label(vehicle) {
    return [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(' ');
  }

  function newId() {
    return root.crypto?.randomUUID ? root.crypto.randomUUID() : 'v_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
  }

  function hasId(vehicle) {
    return typeof vehicle?.vehicle_id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(vehicle.vehicle_id);
  }

  const api = { label, newId, hasId };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GreazVehicles = api;
})(globalThis);
