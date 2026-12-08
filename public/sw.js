// LedgerLens Service Worker
// Cache-first for static assets, network-first for API

const CACHE_NAME = 'ledgerlens-v1';
const API_CACHE_NAME = 'ledgerlens-api-v1';

const STATIC_ASSETS = [
  '/',
  '/index.html',
];

// Install event: cache static assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[SW] Caching static assets');
      return cache.addAll(STATIC_ASSETS);
    })
  );
  self.skipWaiting();
});

// Activate event: clean up old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((name) => {
          if (name !== CACHE_NAME && name !== API_CACHE_NAME) {
            console.log('[SW] Deleting old cache:', name);
            return caches.delete(name);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// Fetch event: network-first for API, cache-first for static
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Skip non-GET requests
  if (request.method !== 'GET') {
    return;
  }

  if (url.pathname.startsWith('/api')) {
    // Network-first for API
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const cache = caches.open(API_CACHE_NAME);
            cache.then((c) => c.put(request, response.clone()));
          }
          return response;
        })
        .catch(() => {
          return caches.match(request).then((response) => {
            return response || new Response('Offline - No cached data', { status: 503 });
          });
        })
    );
  } else {
    // Cache-first for static assets
    event.respondWith(
      caches.match(request).then((response) => {
        return response || fetch(request).then((freshResponse) => {
          if (freshResponse.ok) {
            const cache = caches.open(CACHE_NAME);
            cache.then((c) => c.put(request, freshResponse.clone()));
          }
          return freshResponse;
        });
      })
    );
  }
});
