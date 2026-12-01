const CACHE_VERSION = 'v1';
// Legacy copy: its own cache name so it never clashes with anything at the site root.
const CACHE_NAME = `rummy-legacy-cache-${CACHE_VERSION}`;

const APP_SHELL = [
  './',
  'index.html',
  'how-to-play.html',
  'style.css',
  'rummy-logic.js',
  'config.js',
  'ui.js',
  'main-v2.js',
  'drawing-v2.js',
  'cards.png',
  'joker.png',
  'card-back.png',
  'icon-192x192.png',
  'icon-512x512.png',
  'manifest.json',
  'dashboard.html',
  'dashboard.js',
  'shuffle.mp3',
  'draw.mp3',
  'discard.mp3',
  'meld.mp3',
  'declare.mp3',
  'win.mp3',
  'error.mp3',
  'click.mp3'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key.startsWith('rummy-legacy-cache-') && key !== CACHE_NAME)
          .map(key => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.mode === 'navigate' || (request.headers.get('accept') || '').includes('text/html')) {
    event.respondWith(
      fetch(request)
        .then(response => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
          return response;
        })
        .catch(() => caches.match(request, { ignoreSearch: true }))
    );
  } else {
    event.respondWith(
      caches.match(request, { ignoreSearch: true }).then(resp => {
        return resp || fetch(request).then(response => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
          return response;
        });
      }).catch(() => {
        // If both cache and network fail offline, return a matching cache if possible
        return caches.match(request, { ignoreSearch: true });
      })
    );
  }
});

