// Service Worker: игра работает оффлайн из кэша, который заполняет лаунчер при обновлении.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('version.json') || url.pathname.endsWith('/status')) return; // всегда из сети
  if (url.search.includes('v=')) return; // загрузка обновления лаунчером
  e.respondWith((async () => {
    const scope = new URL(self.registration.scope).pathname;
    let path = url.pathname.startsWith(scope) ? url.pathname.slice(scope.length) : url.pathname.slice(1);
    if (path === '') path = 'index.html';
    const hit = await caches.match(path, { ignoreSearch: true }) || await caches.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    try { return await fetch(e.request); } catch { return new Response('offline', { status: 503 }); }
  })());
});
