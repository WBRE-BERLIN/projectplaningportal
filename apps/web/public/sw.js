// Service worker of the installed app. It keeps the frame of Takto (page, script, styles, icons) so
// the app starts without a connection. Data is not kept here: the app itself stores what was loaded
// last and what waits to be sent (apps/web/src/lib/offline.ts).
const CACHE = 'takto-shell-v2';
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

// The page that registered the worker was loaded without it. It names its files, so the very
// first visit is enough to start without a connection afterwards.
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type !== 'keep' || !Array.isArray(data.urls)) return;
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      const page = await fetch('/', { credentials: 'same-origin' }).catch(() => null);
      if (page && page.ok && (page.headers.get('Content-Type') || '').includes('text/html')) await cache.put(SHELL, page);
      for (const url of data.urls) {
        const path = new URL(url, self.location.origin);
        if (path.origin !== self.location.origin || !path.pathname.startsWith('/app/')) continue;
        if (await cache.match(path.href)) continue;
        const response = await fetch(path.href).catch(() => null);
        if (response && response.ok) await cache.put(path.href, response);
      }
    }),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Built files carry a hash in their name and never change; icons and the manifest rarely do.
  if (url.pathname.startsWith('/app/')) {
    const fixed = url.pathname.startsWith('/app/assets/');
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit && fixed) return hit;
        try {
          const response = await fetch(request);
          if (response.ok) cache.put(request, response.clone());
          return response;
        } catch (error) {
          if (hit) return hit;
          throw error;
        }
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
