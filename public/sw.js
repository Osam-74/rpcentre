// Reprography Center service worker.
// Records are ALWAYS read live from the database (Supabase calls are never touched here).
// This only keeps the app "shell" so the app opens like an installed app, and shows a clear
// offline page instead of a browser error when there is no internet.
const CACHE = 'reprography-shell-v4';
const SHELL = ['/', '/manifest.json', '/icon.svg', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const url = new URL(r.url);
  if (url.origin !== self.location.origin) return; // database / fonts: never cached here

  // Page loads: network first (so updates arrive at once), cached shell when offline.
  if (r.mode === 'navigate') {
    e.respondWith(
      fetch(r)
        .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/', copy)); return res; })
        .catch(() => caches.match('/').then((m) => m || new Response('You are offline. Connect to the internet and open the app again.', { status: 503, headers: { 'Content-Type': 'text/plain' } })))
    );
    return;
  }

  // Built files (hashed names never change): cache first, then network.
  e.respondWith(
    caches.match(r).then((hit) => hit || fetch(r).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(r, copy)); }
      return res;
    }))
  );
});
