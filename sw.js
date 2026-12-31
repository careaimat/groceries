/* Keeps a copy of the page so it opens without a connection. The network is always asked first,
   so an update is never hidden. Your data is not stored here, and Google is never intercepted. */
const CACHE = 'groceries-v1';
const FOOD = 'eggs buckwheat pasta rice tomatoes cucumbers carrots peppers potatoes onions greens citrus bananas apples fish chicken beef yoghurt milk cheese butter oil nuts beans bread oats egg turn linen beet'.split(' ').map((n) => `./food/${n}.webp`);
const FILES = ['./', './styles.css', './view.js', './core.js', './store.js', './screen.js', './app.js', './manifest.json', './icon-192.png',
  ...['400', '500', '600', '700'].map((n) => `./fonts/commissioner-latin-${n}-normal.woff2`), ...FOOD];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((names) => Promise.all(names.filter((n) => n.startsWith('groceries-') && n !== CACHE).map((n) => caches.delete(n))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(url.pathname, { ignoreSearch: true });
    const fresh = fetch(e.request, { cache: 'no-cache' }).then((res) => { if (res.ok) cache.put(url.pathname, res.clone()); return res; });
    if (!saved) return fresh;
    const slow = new Promise((done) => { setTimeout(() => done(saved), 3000); });
    return Promise.race([fresh.catch(() => saved), slow]);
  })());
});
