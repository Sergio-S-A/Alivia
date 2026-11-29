const cacheName = 'alivia-continuidad-v1';
const offlinePage = new URL('/alivia-sin-conexion.html', self.location.origin).href;
const applicationPath = /^\/(?:login|registro|invitacion|configuracion|acceso-denegado|cuenta|comuna|ong|brigada|defensa-civil|admin|rastrear|transacciones)(?:\/|$)/;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.add(new Request(offlinePage, { credentials: 'omit', cache: 'reload' }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys())
      if (key.startsWith('alivia-continuidad-') && key !== cacheName) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname !== '/' && !applicationPath.test(url.pathname)) return;
  // Navigations are always requested from the server. The only stored response is the public fallback.
  event.respondWith(fetch(request).catch(async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(offlinePage) ?? Response.error();
  }));
});
