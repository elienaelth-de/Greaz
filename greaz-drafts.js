(function (root) {
  'use strict';

  const TTL = 24 * 60 * 60 * 1000;
  const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
  const PREFIX = 'greaz:draft:v1:';

  function openDraft(kind, scope = 'visitor', { storage, now = Date.now } = {}) {
    const key = `${PREFIX}${kind}:${scope}`;
    const access = () => storage ?? root.sessionStorage;
    const remove = () => {
      try { access().removeItem(key); } catch {}
    };
    return {
      load() {
        try {
          const entry = JSON.parse(access().getItem(key));
          if (entry?.expires > now() && entry.data && typeof entry.data === 'object') return entry.data;
          remove();
        } catch { remove(); }
        return null;
      },
      save(data) {
        try {
          access().setItem(key, JSON.stringify({ expires: now() + TTL, data }));
          return true;
        } catch { return false; }
      },
      clear: remove
    };
  }

  function openOutbox(kind, { storage, local = Boolean(root.GreazEnvironment?.local) } = {}) {
    const group = `${kind}-attente`;
    const getStorage = () => storage ?? root.localStorage;
    const entry = id => openDraft(group, id, { storage: getStorage() });
    const receipt = id => openDraft(`${kind}-recu`, id, { storage: getStorage() });
    const settled = id => {
      try { return UUID.test(id) && Boolean(receipt(id).load()); } catch { return false; }
    };
    return {
      save(id, data) {
        try { return UUID.test(id) && !settled(id) && entry(id).save(data); } catch { return false; }
      },
      remove(id) {
        try { if (UUID.test(id)) entry(id).clear(); } catch {}
      },
      settle(id) {
        try {
          if (!UUID.test(id)) return;
          receipt(id).save({ received: true });
          entry(id).clear();
        } catch {}
      },
      settled,
      oldest() {
        try {
          const target = getStorage();
          const prefix = (local ? 'demo-greaz:' : '') + PREFIX;
          const keys = Array.from({ length: target.length }, (_, index) => target.key(index));
          const keysFor = type => keys.filter(key => key?.startsWith(prefix + type + ':'))
            .map(key => key.slice(prefix.length + type.length + 1)).filter(id => UUID.test(id));
          keysFor(`${kind}-recu`).forEach(settled);
          const ids = keysFor(group);
          return ids.map(id => {
            if (!settled(id)) return entry(id).load();
            entry(id).clear();
            return null;
          }).filter(snapshot => snapshot?.attempt)
            .sort((first, second) => first.attempt.createdAt.localeCompare(second.attempt.createdAt))[0] ?? null;
        } catch { return null; }
      }
    };
  }

  function capture(container, ids) {
    return Object.fromEntries(ids.flatMap(id => {
      const input = container.querySelector('#' + id);
      return input && input.type !== 'password' ? [[id, input.value]] : [];
    }));
  }

  function restore(container, values = {}) {
    for (const [id, value] of Object.entries(values)) {
      if (!/^[\w-]+$/.test(id) || typeof value !== 'string') continue;
      const input = container.querySelector('#' + id);
      if (input && input.type !== 'password') input.value = value;
    }
  }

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

  const api = { openDraft, openOutbox, capture, restore, createLead, newAttempt: lead => ({
    id: root.crypto.randomUUID(), createdAt: new Date().toISOString(), lead
  }) };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GreazDrafts = api;
})(globalThis);
