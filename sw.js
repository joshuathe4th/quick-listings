// Offline cache for the app shell. Bump VERSION when files change.
// The public copy in live/ shares this origin, so each worker only touches its own caches.
const LIVE = location.pathname.includes('/live/');
const PREFIX = LIVE ? 'live-ql-' : 'ql-';
const VERSION = PREFIX + 'v26';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'env.js', 'db.js', 'zip.js', 'crosslist.js', 'camera.js', 'sortable.js', 'lightbox.js', 'manifest.webmanifest', 'icon-tab.png', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  'assets/back.svg', 'assets/plus.svg', 'assets/plus-small.svg', 'assets/camera-add.svg', 'assets/camera-close.svg', 'assets/photo-remove.svg', 'assets/chevron-down.svg', 'assets/select-on.svg', 'assets/select-off.svg', 'assets/tile-check.svg',
  'assets/poppins-500.woff2', 'assets/poppins-600.woff2',
  'assets/poppins-400.woff2', ...['items', 'export', 'camera', 'search', 'settings'].flatMap((n) => [`assets/nav-${n}.svg`, `assets/nav-${n}-on.svg`])];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Network first for our own files (so updates show up), cache when offline.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (!LIVE && url.pathname.includes('/live/')) return; // the public copy has its own worker
  e.respondWith(
    fetch(e.request).then((r) => {
      const copy = r.clone();
      caches.open(VERSION).then((c) => c.put(e.request, copy));
      return r;
    }).catch(() => caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })))
  );
});
