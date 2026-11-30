/* Offline support for the installed app. Network first: when online the
   newest files are always used (and cached); only when the network fails
   is the last cached copy served. Older cached versions of the same file
   (different ?v=) are removed, so the cache does not grow. */
const CACHE = 'gedo-rail';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

async function remember(request, response) {
  const cache = await caches.open(CACHE), url = new URL(request.url);
  for (const key of await cache.keys()) {
    const old = new URL(key.url);
    if (old.pathname === url.pathname && old.search !== url.search) await cache.delete(key);
  }
  await cache.put(request, response);
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(request).then(response => {
      if (response.ok && response.type === 'basic') event.waitUntil(remember(request, response.clone()));
      return response;
    }).catch(async () => (await caches.match(request)) || (await caches.match(request, {ignoreSearch: true})) || Response.error())
  );
});
