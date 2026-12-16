'use strict';

const minute = 60_000;
const uploadEnvelopeLimit = 10 * 1024 * 1024 + 64 * 1024;
const simulatedJsonLimit = 64 * 1024;
const monitoredStatuses = new Set([401, 403, 413, 429]);

function createLocalSecurity({ now = Date.now, report = alert => console.warn('Greaz local security:', alert) } = {}) {
  let window;
  const usage = new Map();
  function counters() {
    const started = Math.floor(now() / minute) * minute;
    if (window !== started) {
      window = started;
      usage.clear();
    }
    return usage;
  }
  return {
    retryAfter(bucket, limit) {
      const counts = counters();
      const count = counts.get(bucket) || 0;
      if (count >= limit) return Math.max(1, Math.ceil((window + minute - now()) / 1000));
      counts.set(bucket, count + 1);
      return 0;
    },
    observe(surface, status) {
      if (!monitoredStatuses.has(status)) return;
      const counts = counters();
      const key = surface + ':' + status;
      const count = (counts.get(key) || 0) + 1;
      counts.set(key, count);
      if (count === 5) report({ surface, status, count, windowSeconds:60 });
    }
  };
}

function drainSimulation(req, res, limit, reply) {
  function reject() {
    if (res.writableEnded) return;
    res.setHeader('Connection', 'close');
    res.writeHead(413).end(JSON.stringify({ error:'PAYLOAD_TOO_LARGE' }));
  }
  req.on('error', () => { if (!res.writableEnded) res.destroy(); });
  if (Number(req.headers['content-length']) > limit) {
    req.resume();
    return reject();
  }
  let bytes = 0;
  req.on('data', chunk => {
    bytes += chunk.length;
    if (bytes > limit) reject();
  });
  req.on('end', () => { if (!res.writableEnded) reply(); });
}

module.exports = { createLocalSecurity, drainSimulation, uploadEnvelopeLimit, simulatedJsonLimit };
