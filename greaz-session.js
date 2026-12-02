(function (root) {
  'use strict';

  function create(currentUser, signingOut) {
    let uid = null;
    let controller = new AbortController();
    return {
      get uid() { return uid; },
      change(nextUid) {
        if (uid === nextUid) return;
        uid = nextUid;
        controller.abort();
        controller = new AbortController();
      },
      capture(user) { return { user, signal: controller.signal }; },
      isCurrent(session) {
        return !signingOut() && !session.signal.aborted &&
          (session.user?.uid ?? null) === (currentUser()?.uid ?? null);
      },
      requestSignal(session, timeout) {
        return AbortSignal.any([session.signal, AbortSignal.timeout(timeout)]);
      }
    };
  }

  const api = { create };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GreazSession = api;
})(globalThis);
