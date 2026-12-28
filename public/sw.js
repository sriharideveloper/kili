const SHELL_CACHE = 'kili-jarvis-shell-v2';
const MEDIAPIPE_CACHE = 'kili-mediapipe-v1';

const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/assets/avatar-aanya.jpg',
  '/assets/avatar-rohan.jpg',
  '/assets/tapestry-bg.jpg',
  '/assets/kili-logo.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== MEDIAPIPE_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/')) return;

  // Cache MediaPipe WASM + Lite .task model bundle permanently for fast offline reuse
  const isMediaPipeAsset =
    url.hostname.includes('cdn.jsdelivr.net') ||
    url.hostname.includes('storage.googleapis.com') ||
    url.pathname.endsWith('.wasm') ||
    url.pathname.endsWith('.task');

  if (isMediaPipeAsset) {
    event.respondWith(
      caches.open(MEDIAPIPE_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      }),
    );
    return;
  }

  // Network-first for HTML, cache-first for static same-origin assets
  if (url.origin === self.location.origin) {
    if (request.mode === 'navigate' || url.pathname === '/') {
      event.respondWith(
        fetch(request)
          .then((response) => {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
            return response;
          })
          .catch(() => caches.match('/index.html')),
      );
      return;
    }

    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      }),
    );
  }
});
