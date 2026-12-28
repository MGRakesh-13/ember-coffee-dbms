'use strict';

// Each consumer acknowledges a revision after loading it. Failed or deferred
// refreshes retry on the next poll without refreshing consumers already current.
window.watchShop = (() => {
  const watchers = new Set();
  let running = false;
  let queued = false;
  let timer;

  async function poll() {
    if (running) {
      queued = true;
      return;
    }
    running = true;
    clearTimeout(timer);
    try {
      const response = await fetch('/api/changes', {
        cache: 'no-store',
        headers: { 'X-Ember-Background': '1' },
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) return;
      const data = await response.json();
      if (typeof data.revision !== 'string') return;
      await Promise.allSettled(Array.from(watchers, async watcher => {
        watcher.onStatus?.(data);
        if (watcher.revision !== data.revision && await watcher.refresh() !== false) {
          watcher.revision = data.revision;
        }
      }));
    } catch {
      // Use the last successful view until the connection returns.
    } finally {
      running = false;
      const delay = queued ? 0 : 2500;
      queued = false;
      timer = setTimeout(poll, delay);
    }
  }

  addEventListener('focus', poll);
  addEventListener('online', poll);
  addEventListener('storage', event => {
    if (event.key === 'ember.menu.changed') poll();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) poll();
  });
  return (refresh, onStatus) => {
    watchers.add({ refresh, onStatus });
    poll();
  };
})();
