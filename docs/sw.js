// Offline-Speicher für die App-Dateien. Bei jeder neuen Version VERSION erhöhen.
const VERSION = 'fk-5';
const SHELL = ['./', 'index.html', 'app.js', 'config.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  const own = u.origin === location.origin;
  const font = /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  if (!own && !font) return; // Firebase-Verbindungen nie abfangen
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    try {
      const res = await fetch(r);
      if (res.ok && (own || font)) c.put(r.mode === 'navigate' ? 'index.html' : r, res.clone());
      return res;
    } catch (err) {
      return (await c.match(r.mode === 'navigate' ? 'index.html' : r, {ignoreSearch: true})) || Response.error();
    }
  })());
});
