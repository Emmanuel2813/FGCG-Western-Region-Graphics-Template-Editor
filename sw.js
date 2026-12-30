// Keeps the background remover's files on the device so they download only once per browser.
// Only these two hosts are saved. Their addresses include version numbers, so a saved copy never goes stale.
const CACHE = 'background-remover-v1';
const HOSTS = ['staticimgly.com', 'esm.sh'];
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !HOSTS.includes(new URL(e.request.url).hostname)) return;
  e.respondWith((async () => {
    let cache;
    try { cache = await caches.open(CACHE); const hit = await cache.match(e.request.url); if (hit) return hit; } catch (err) {}
    const res = await fetch(e.request);
    // A full storage must not break the removal, so a failed save is ignored.
    if (cache && res.ok) e.waitUntil(cache.put(e.request.url, res.clone()).catch(() => {}));
    return res;
  })());
});
