// Service worker of the installed app. It makes Takto start fast and show its frame without a
// connection; data is always fetched from the server (the offline mode is a later step).
const CACHE = 'takto-shell-v1';
const SHELL = '/__shell';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Built files carry a hash in their name and never change.
  if (url.pathname.startsWith('/app/assets/')) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      }),
    );
    return;
  }

  // Pages: always the server's current version; the last one seen only when there is no connection.
  const isPage = request.mode === 'navigate' && !['/api/', '/auth/', '/ops/', '/app/'].some((prefix) => url.pathname.startsWith(prefix)) && url.pathname !== '/up';
  if (isPage) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && (response.headers.get('Content-Type') || '').includes('text/html')) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(SHELL, copy));
          }
          return response;
        })
        .catch(async () => (await caches.match(SHELL)) || Response.error()),
    );
  }
});
