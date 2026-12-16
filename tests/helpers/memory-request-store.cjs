function memoryStore() {
  let data = new Map(), tail = Promise.resolve();
  return {
    get: key => structuredClone(data.get(key)),
    seed: (key, value) => data.set(key, structuredClone(value)),
    entries: prefix => [...data.entries()].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => [key, structuredClone(value)]),
    run(callback) {
      const run = tail.then(async () => {
        const next = structuredClone(data);
        const result = await callback({
          get: async key => structuredClone(next.get(key) || null),
          create: (key, value) => { if (next.has(key)) throw new Error('already exists'); next.set(key, structuredClone(value)); },
          update: (key, value) => { if (!next.has(key)) throw new Error('missing document'); Object.assign(next.get(key), structuredClone(value)); },
          set: (key, value) => next.set(key, structuredClone(value))
        });
        data = next;
        return structuredClone(result);
      });
      tail = run.catch(() => {});
      return run;
    }
  };
}
module.exports = { memoryStore };
