const cacheName = 'alivia-continuidad-v1';
const assetCacheName = 'alivia-assets-v5';
const MAX_ASSET_CACHE_ENTRIES = 60;
const NAVIGATION_TIMEOUT_MS = 4000;
const offlinePage = new URL('/alivia-sin-conexion.html', self.location.origin).href;
const applicationPath =
  /^\/(?:login|registro|invitacion|configuracion|acceso-denegado|cuenta|comuna|ong|brigada|admin|rastrear|movimientos|transacciones)(?:\/|$)/;
const publicAssetPath =
  /^\/(?:assets\/.+|brand\/alivia-(?:horizontal|vertical|mark|landing-hero(?:-(?:640|960))?)\.webp)$/;

function fetchNavigationWithTimeout(request) {
  if (typeof setTimeout !== 'function') return fetch(request);
  let timer;
  const network = fetch(request).finally(() => {
    if (typeof clearTimeout === 'function') clearTimeout(timer);
  });
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Navigation timeout')), NAVIGATION_TIMEOUT_MS);
  });
  // Suppress unhandled rejection if network fails after timeout fallback already settled.
  network.catch(() => {});
  return Promise.race([network, timeout]);
}

async function trimAssetCache(cache) {
  if (typeof cache.keys !== 'function' || typeof cache.delete !== 'function') return;
  const keys = await cache.keys();
  const excess = keys.length - MAX_ASSET_CACHE_ENTRIES;
  for (let i = 0; i < excess; i++) {
    await cache.delete(keys[i]).catch(() => {});
  }
}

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
    // Navigations stay NetworkFirst with a bounded timeout so zombie 2G links fall back fast.
    event.respondWith(
      fetchNavigationWithTimeout(request).catch(async () => {
        const cache = await caches.open(cacheName);
        return (await cache.match(offlinePage)) ?? Response.error();
      }),
    );
    return;
  }

  // Cache only public versioned app-shell assets and brand media (never /api/* or private data).
  if (publicAssetPath.test(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(assetCacheName);
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response && response.ok && response.type === 'basic') {
          await cache.put(request, response.clone()).catch(() => {});
          await trimAssetCache(cache).catch(() => {});
        }
        return response;
      })(),
    );
  }
});
