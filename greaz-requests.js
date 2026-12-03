(function (root) {
  'use strict';

  const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

  function encodeScalar(value) {
    if (value === null) return { nullValue: null };
    if (typeof value === 'string') return { stringValue: value };
    if (typeof value === 'boolean') return { booleanValue: value };
    if (Number.isSafeInteger(value)) return { integerValue: String(value) };
    if (Number.isFinite(value)) return { doubleValue: value };
    throw new TypeError('Unsupported lead field');
  }

  async function createLead({ local, project, apiKey, attempt, onCreated, fetcher = root.fetch }) {
    if (!UUID.test(attempt.id)) throw new TypeError('Invalid submission identifier');
    const host = local ? 'http://127.0.0.1:8080' : 'https://firestore.googleapis.com';
    const projectId = local ? 'demo-greaz' : project;
    const params = new URLSearchParams({ documentId: attempt.id });
    if (!local && apiKey) params.set('key', apiKey);
    const url = `${host}/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/leads?${params}`;
    const fields = Object.fromEntries(Object.entries(attempt.lead).map(([name, value]) => [name, encodeScalar(value)]));
    fields.created_at = { timestampValue: attempt.createdAt };
    let response;
    try {
      response = await fetcher(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }), signal: AbortSignal.timeout(10000)
      });
    } catch { return 'pending'; }
    if (response.ok) {
      onCreated?.();
      return 'saved';
    }
    if (response.status === 409 && (await response.json().catch(() => null))?.error?.status === 'ALREADY_EXISTS') return 'saved';
    return [408, 429].includes(response.status) || response.status >= 500 ? 'pending' : 'failed';
  }

  async function send({ path = '', session, user = session.user, isCurrent, onResponse, method = 'GET',
    body, signal, beforeSend, timeout = 15000, guestSession = false, fetcher = root.fetch }) {
    const headers = {};
    if (user) headers.Authorization = 'Bearer ' + await user.getIdToken();
    if ((user && user.uid !== session.user?.uid) || !isCurrent(session) || signal?.aborted || beforeSend?.() === false) {
      throw new Error('Session terminée');
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const signals = [session.signal, AbortSignal.timeout(timeout)];
    if (signal) signals.push(signal);
    const response = await fetcher(guestSession ? '/__test/request-session' : '/__test/requests' + path, {
      method, headers, body, signal: AbortSignal.any(signals)
    });
    if (user) onResponse?.(response, session);
    return response;
  }

  function addLegacyRecord(database, collection, record) {
    if (record.vehicle_id) {
      const vehicles = typeof module === 'object' && module.exports ? require('./greaz-vehicles.js') : root.GreazVehicles;
      return vehicles.addRecord(database,collection,record);
    }
    return database.collection(collection).add(record);
  }

  async function sendQueuedSubmission(attempt, { onStart, fetcher = root.fetch } = {}) {
    const session = { user: null, signal: new AbortController().signal };
    const options = { session, isCurrent: () => true, fetcher };
    try {
      if (!attempt.started) {
        const sessionResponse = await send({ ...options, guestSession: true, timeout: 10000 });
        if (!sessionResponse.ok) return { state: 'pending' };
        attempt.started = true;
        onStart?.();
      }
      const response = await send({ ...options, method: 'POST', body: JSON.stringify(attempt.submission) });
      const result = await response.json().catch(() => null);
      if (response.ok && typeof result?.request?.public_reference === 'string' && result.request.public_reference) {
        return { state: 'saved', reference: result.request.public_reference, claim: result.claim };
      }
      if (response.ok || [408, 409, 428, 429].includes(response.status) || response.status >= 500) return { state: 'pending' };
      return { state: 'failed', field: result?.error?.field };
    } catch { return { state: 'pending' }; }
  }

  const api = { send, sendQueuedSubmission, addLegacyRecord, createLead, newAttempt: lead => ({
    id: root.crypto.randomUUID(), createdAt: new Date().toISOString(), lead
  }) };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GreazRequests = api;
})(globalThis);
