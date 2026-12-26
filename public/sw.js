// Minhocaria Online — service worker: cacheia só o shell do cliente (PWA).
// WebSocket não passa por fetch, então a partida nunca é cacheada.
const CACHE = 'minhocaria-v2';
const SHELL = [
  '.',
  'index.html',
  'css/style.css',
  'js/client.js',
  'js/render.js',
  'js/art.js',
  'js/audio.js',
  'js/assets.js',
  'art/atlas.webp',
  'art/bg-tropical.webp',
  'art/bg-rural.webp',
  'art/bg-neve.webp',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch(() => { /* shell parcial ainda funciona online */ })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // módulos compartilhados e navegação: rede primeiro (sempre a versão nova do jogo),
  // cache como reserva offline.
  const networkFirst = req.mode === 'navigate' || url.pathname.includes('/shared/');
  if (networkFirst) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('index.html')))
    );
    return;
  }
  event.respondWith(
    caches.match(req).then((hit) => {
      const fromNetwork = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => hit);
      return hit || fromNetwork;
    })
  );
});
