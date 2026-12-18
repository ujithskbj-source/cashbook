// Cashbook service worker — network first, cached copy when offline.
// Online you always get the newest app files; offline the last copy opens.
// 'no-cache' asks the server every time (a quick "not changed" when nothing is new),
// so an update reaches every device on its next open instead of up to 10 minutes later.
const CACHE = 'cashbook-5';
const FILES = ['./', './index.html', './install.html', './styles.css', './app.js', './views.js', './accounts.js', './budget.js', './reports.js', './cloud.js', './lock.js', './backup.js', './boot.js', './firebase-config.js',
  './vendor/firebase-app-compat.js', './vendor/firebase-auth-compat.js', './vendor/firebase-firestore-compat.js',
  './manifest.webmanifest', './icon.svg', './icon-small.svg', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png', './favicon-32.png'];

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, {cache: 'reload'})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin || req.url.includes('/download/')) return;   // the APK isn't cached
  e.respondWith(fetch(req, {cache: 'no-cache'}).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req, {ignoreSearch: true}).then(hit => hit || caches.match('./index.html'))));
});
