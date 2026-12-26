// Service worker PartCut: после первого открытия всё приложение берётся из кэша.
// При выпуске новой версии меняйте VERSION — так браузер заметит обновление.
const VERSION = '1.0.10';
const CACHE = `partcut-${VERSION}`;

const ASSETS = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/bend.js', 'js/checks.js', 'js/dims.js', 'js/dxf-read.js', 'js/dxf-write.js', 'js/export.js',
  'js/geometry.js', 'js/kfactor-screen.js', 'js/materials.js', 'js/part-screen.js', 'js/parts.js', 'js/profile.js', 'js/rail.js', 'js/profiles.js',
  'js/store.js', 'js/ui.js',
  'vendor/jszip.min.js', 'fonts/golos-cyrillic.woff2', 'fonts/golos-latin.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' — не брать файлы из HTTP-кэша браузера и GitHub Pages, иначе в новый кэш попадут старые
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('partcut-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(req).catch(() => (req.mode === 'navigate' ? caches.match('index.html') : Response.error()));
    }),
  );
});
