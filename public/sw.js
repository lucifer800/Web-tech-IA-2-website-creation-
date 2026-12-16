// Energy Cup '27 service worker.
//
// Deliberately conservative: HTML is always fetched from the network first so
// a deploy is never hidden behind a stale cache, and only Vite's
// content-hashed assets are served cache-first. Anything that is not a
// same-origin GET is passed straight through, so registration, payment and
// check-in requests are never intercepted.

const VERSION = 'ec27-v1';
const SHELL = `${VERSION}-shell`;
const ASSETS = `${VERSION}-assets`;
const OFFLINE_URL = '/index.html';

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL).then(c => c.addAll([OFFLINE_URL, '/manifest.webmanifest']))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => !k.startsWith(VERSION)).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;   // backend API, fonts, CDNs
  if (url.pathname.startsWith('/api/')) return;

  // Navigations: network first, cached shell only as an offline fallback.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match(OFFLINE_URL).then(r => r || Response.error())
      )
    );
    return;
  }

  // Hashed build output is immutable, so serve it from cache when present.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then(hit =>
        hit || fetch(request).then(res => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(ASSETS).then(c => c.put(request, copy));
          }
          return res;
        })
      )
    );
    return;
  }

  // Icons and other static files: use the network, fall back to cache offline.
  event.respondWith(
    fetch(request)
      .then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(SHELL).then(c => c.put(request, copy));
        }
        return res;
      })
      .catch(() => caches.match(request).then(r => r || Response.error()))
  );
});
