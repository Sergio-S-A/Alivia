const cacheName = 'alivia-continuidad-v1';
const assetCacheName = 'alivia-assets-v4';
const offlinePage = new URL('/alivia-sin-conexion.html', self.location.origin).href;
const applicationPath =
  /^\/(?:login|acceso-admin|registro|invitacion|configuracion|acceso-denegado|cuenta|comuna|ong|brigada|admin|rastrear|movimientos|transacciones)(?:\/|$)/;
const publicAssetPath =
  /^\/(?:assets\/.+|brand\/alivia-(?:horizontal|vertical|mark|landing-hero(?:-(?:640|960))?)\.webp)$/;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      await cache.add(new Request(offlinePage, { credentials: 'omit', cache: 'reload' }));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (
          (key.startsWith('alivia-continuidad-') && key !== cacheName) ||
          (key.startsWith('alivia-assets-') && key !== assetCacheName)
        ) {
          await caches.delete(key);
        }
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    if (url.pathname !== '/' && !applicationPath.test(url.pathname)) return;
    // Navigations are always requested from the server; fallback to public offline document.
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(cacheName);
        return (await cache.match(offlinePage)) ?? Response.error();
      }),
    );
    return;
  }

  // Cache only public app-shell assets and brand media (never /api/* or private data).
  if (publicAssetPath.test(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(assetCacheName);
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response && response.ok && response.type === 'basic') {
          await cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      })(),
    );
  }
});
