const CACHE = 'giallo-scores-v39';
const ASSETS = ['/','/index.html','/styles.css?v=39','/russo-one-latin.woff2','/app.js?v=39','/games.js','/app-config.js','/supabase-js-2.120.0.js','/manifest.webmanifest','/apple-touch-icon.png','/giallo-logo-cover.png','/giallo-logo.png?v=31'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('giallo-scores-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(fetch(request).then(response => {
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {}));
    }
    return response;
  }).catch(async () => {
    const saved = await caches.match(request);
    if (saved) return saved;
    if (request.mode === 'navigate') return (await caches.match('/index.html')) || Response.error();
    return Response.error();
  }));
});
