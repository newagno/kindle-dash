/* Self-cleaning Service Worker: removes stale v1-v7 caches so Kindle and desktop never run mismatched HTML+JS */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .then(() => self.registration.unregister())
      .then(() => self.clients.matchAll())
      .then((clients) => {
        clients.forEach((c) => {
          if (c.navigate) c.navigate(c.url);
        });
      })
  );
});
