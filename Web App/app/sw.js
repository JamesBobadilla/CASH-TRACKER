// Offline support: keeps the app and the receipt scanner on the phone so it opens
// and scans without internet. App files are refreshed from the server when online.
const VERSION = '1.0.4';
const SHELL_CACHE = `shell-${VERSION}`;
const VENDOR_CACHE = 'vendor-1';

const SHELL = [
  './',
  'index.html',
  'css/style.css',
  'js/app.js',
  'js/db.js',
  'js/fees.js',
  'js/image.js',
  'js/ocr.js',
  'js/parse.js',
  'js/sha256.js',
  'js/util.js',
  'js/xlsx.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png',
  'vendor/tesseract/tesseract.min.js',
  'vendor/tesseract/worker.min.js',
  'vendor/fonts/nunito-latin.woff2',
  'vendor/fonts/nunito-latin-ext.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key !== SHELL_CACHE && key !== VENDOR_CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Big scanner files never change: serve from cache once downloaded.
  if (url.pathname.includes('/vendor/tesseract-core/') || url.pathname.includes('/vendor/lang/')) {
    event.respondWith(cacheFirst(req));
    return;
  }
  event.respondWith(networkFirst(req));
});

async function cacheFirst(req) {
  const cache = await caches.open(VENDOR_CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

// Try the network (to pick up updates) but fall back to the cached copy quickly.
async function networkFirst(req) {
  const cache = await caches.open(SHELL_CACHE);
  const network = fetch(req).then((res) => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  });
  let cached = await cache.match(req, { ignoreSearch: true });
  if (!cached && req.mode === 'navigate') cached = await cache.match('index.html');
  if (!cached) return network;
  const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), 2500));
  return Promise.race([network.catch(() => cached), timeout]);
}
