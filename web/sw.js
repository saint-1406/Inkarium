// The website's offline copy (written by scripts/web-assets.mjs, which fills in the version and the
// files). Everything the app needs is kept in a cache of this version; the page is served from it, and
// the network is asked only for what is not there. A new version waits until the page lets it take
// over (web.js), then the old caches go.
const CACHE = 'inkarium-__VERSION__';
const FILES = __FILES__;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
});

self.addEventListener('message', (event) => {
  if (event.data === 'take-over') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('inkarium-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Google Drive, the translator, book covers: the network
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const kept = await cache.match(request, { ignoreSearch: true });
      if (kept) return kept;
      // the app's own page, whatever address it was opened at (…/, …/index.html, …/?from=home)
      if (request.mode === 'navigate') {
        const page = await cache.match('./');
        if (page) return page;
      }
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') cache.put(request, response.clone());
      return response;
    }),
  );
});
