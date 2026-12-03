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

  const api = { openDraft, openOutbox, capture, restore };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GreazDrafts = api;
})(globalThis);
