// Órbita Neon — Service Worker offline-first (Fase 4: PWA / TWA)
// Pré-carrega todos os módulos, estilos, Three.js local, áudios e ícones para execução 100% offline.

const CACHE_NAME = 'orbita-neon-v27';
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './styles/main.css',
  './vendor/three.min.js',
  './src/config.js',
  './src/audio.js',
  './src/firebase-config.js',
  './src/auth.js',
  './src/mp.js',
  './src/renderer.js',
  './src/entities.js',
  './src/input.js',
  './src/engine.js',
  './assets/audio/laser.wav',
  './assets/audio/emp.mp3',
  './assets/audio/thruster.mp3',
  './assets/audio/hull.mp3',
  './assets/audio/ui_hover.mp3',
  './assets/audio/ui_click.mp3',
  './assets/audio/ui_cancel.mp3',
  './assets/audio/ui_start.mp3',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          PRECACHE_ASSETS.map((asset) =>
            cache.add(new Request(asset, { cache: 'reload' }))
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Digital Asset Links (TWA), endpoints /api/ e WebSocket /ws devem ir direto à rede
  if (url.pathname.startsWith('/.well-known/') || url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws')) return;

  const isFreshCode =
    req.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname === '/index.html' ||
    url.pathname === '/manifest.json' ||
    url.pathname.startsWith('/styles/') ||
    url.pathname.startsWith('/src/');

  // HTML, manifesto, estilos e módulos ES: network-first para evitar cache preso (ex.: Samsung Browser)
  if (isFreshCode) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(req).then((cached) =>
            cached || (req.mode === 'navigate' ? caches.match('./index.html') : undefined)
          )
        )
    );
    return;
  }

  // Assets estáticos pesados (/vendor/, /assets/): cache-first com fallback de rede
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});
