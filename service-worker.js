// Órbita Neon — Service Worker offline-first (Fase 4: PWA / TWA)
// Pré-carrega todos os módulos, estilos, Three.js local, áudios e ícones para execução 100% offline.

const CACHE_NAME = 'orbita-neon-v4';
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './styles/main.css',
  './vendor/three.min.js',
  './src/config.js',
  './src/audio.js',
  './src/renderer.js',
  './src/entities.js',
  './src/input.js',
  './src/engine.js',
  './assets/audio/laser.wav',
  './assets/audio/emp.mp3',
  './assets/audio/thruster.mp3',
  './assets/audio/hull.mp3',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS)).then(() => self.skipWaiting())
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
  // Digital Asset Links (TWA) deve sempre consultar a rede, fora do cache do SW
  if (url.pathname.startsWith('/.well-known/')) return;

  // Navegação: cache-first com fallback para index.html offline
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req)
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
            }
            return res;
          })
          .catch(() => caches.match('./index.html'));
      })
    );
    return;
  }

  // Assets estáticos: cache-first com atualização em rede se não estiver em cache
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
