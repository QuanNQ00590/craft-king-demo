/* Craft King service worker — v1.5.2
 * Offline-first app shell with runtime caching for same-origin assets.
 * Bump CACHE_VERSION on every release so old caches are purged on activate.
 */
const CACHE_VERSION = 'craft-king-v1.5.2';
const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/assets/audio/anvil.ogg',
  '/assets/audio/click.ogg',
  '/assets/audio/close.ogg',
  '/assets/audio/coin.ogg',
  '/assets/audio/draw.ogg',
  '/assets/audio/fail.ogg',
  '/assets/audio/hammer.ogg',
  '/assets/audio/hover.ogg',
  '/assets/audio/open.ogg',
  '/assets/audio/whoosh.ogg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      await cache.addAll(APP_SHELL);
      // Vite emits a build-time manifest with every hashed chunk, including lazy modals.
      try {
        const response = await fetch('/precache-manifest.json', { cache: 'no-cache' });
        if (response.ok) {
          const manifest = await response.json();
          if (Array.isArray(manifest.files) && manifest.files.length) {
            await cache.addAll(manifest.files);
          }
        }
      } catch {
        // Fall back to the app shell; navigation still works online.
      }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (event.data && event.data.type === 'GET_VERSION') {
    event.source?.postMessage({ type: 'VERSION', version: CACHE_VERSION });
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Navigations: network-first, fall back to cached shell so the app opens offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (!response.ok) {
            return caches.match('/index.html').then((cached) => cached || response);
          }
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put('/index.html', copy));
          return response;
        })
        .catch(() => caches.match('/index.html').then((cached) => cached || caches.match('/')))
    );
    return;
  }

  // Hashed build assets: network-first so a redeploy cannot pin an old index
  // to chunks that no longer exist. Fall back to cache when offline.
  // Other same-origin files: stale-while-revalidate.
  event.respondWith(
    (async () => {
      const cached = await caches.match(request, { ignoreVary: true });

      if (url.pathname.startsWith('/assets/')) {
        try {
          const response = await fetch(request);
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        } catch {
          if (cached) return cached;
          return new Response('', { status: 504, statusText: 'Offline asset' });
        }
      }

      const network = fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    })()
  );
});

// Push notification stub for future live-ops. A real backend should sign payloads.
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.registration.showNotification(payload.title || 'Craft King', {
      body: payload.body || 'Lò rèn đang chờ bạn trở lại.',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: payload.url || '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = event.notification.data?.url || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.navigate(target);
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
