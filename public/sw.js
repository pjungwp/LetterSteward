/* LetterSteward — offline service worker. Network-first: the newest deployed files when online, the cache offline.
   It caches only the app's own files, never documents or letters (those stay in the page's memory). */
const CACHE = 'ls-v3.4';
const ASSETS = ['./', 'index.html', 'styles.css', 'app.js', 'shell.js', 'lock.js', 'engine/lists.js', 'engine/detect.js', 'engine/scrub.js', 'engine/summarize.js', 'engine/ai.js',
  'vendor/pdf.min.js', 'vendor/pdf.worker.min.js', 'vendor/mammoth.browser.min.js', 'vendor/qrcode.js', 'lin.png', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-48.png', 'icons/logo-96.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('ls-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    try { const res = await fetch(req, { cache: 'no-cache' }); if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(req.mode === 'navigate' ? 'index.html' : req, cp)); } return res; }
    catch (x) { return (await caches.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? caches.match('index.html') : Response.error()); }
  })());
});
