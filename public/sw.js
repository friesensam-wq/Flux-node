// Lets Spectra open from the home screen with no connection. The network always comes first, so a new version of the
// site is never held back by an old copy; the copy kept here is used only when the network does not answer.
const KEEP = 'spectra-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k !== KEEP) await caches.delete(k);
      await self.clients.claim();
    })(),
  ),
);
const mine = r => r.method === 'GET' && new URL(r.url).origin === location.origin && !r.headers.has('range');
self.addEventListener('fetch', e => {
  const r = e.request;
  if (!mine(r)) return; // videos ask for pieces of a file: those go straight through
  e.respondWith(
    (async () => {
      const box = await caches.open(KEEP);
      try {
        const res = await fetch(r);
        if (res.ok && res.status === 200) e.waitUntil(box.put(r, res.clone()).catch(() => {}));
        return res;
      } catch (err) {
        const had = await box.match(r, { ignoreSearch: r.mode === 'navigate' });
        if (had) return had;
        throw err;
      }
    })(),
  );
});
// what the page loaded before this worker was in charge
self.addEventListener('message', e => {
  if (!Array.isArray(e.data?.keep)) return;
  e.waitUntil(
    (async () => {
      const box = await caches.open(KEEP);
      for (const u of e.data.keep)
        if (new URL(u).origin === location.origin && !(await box.match(u))) await box.add(u).catch(() => {});
    })(),
  );
});
