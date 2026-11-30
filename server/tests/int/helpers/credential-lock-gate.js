import { User } from '../../../models/index.js';

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

// Pause requests at the production row-lock boundary after they have taken their snapshots.
export async function withLockGate(predicate, expected, work) {
  const arrivals = deferred();
  const release = deferred();
  let arrived = 0;
  User.addHook('beforeFind', 'credential-test-barrier', async options => {
    if (!options.lock || !predicate(options)) return;
    if (++arrived === expected) arrivals.resolve();
    await release.promise;
  });
  let timeout;
  try {
    const ready = Promise.race([
      arrivals.promise,
      new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Row lock boundary not reached')), 8000); }),
    ]);
    return await work(ready, release.resolve);
  } finally {
    clearTimeout(timeout);
    release.resolve();
    User.removeHook('beforeFind', 'credential-test-barrier');
  }
}
