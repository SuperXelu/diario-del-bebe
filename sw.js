/* Service worker: permite abrir la app sin conexión.
   Estrategia "red primero" para los archivos de la app (así las actualizaciones
   llegan en cuanto hay internet) y caché como respaldo. */
const PREFIX = 'diario-bebe-app-'; // distinto en cada versión: comparten dirección web
const CACHE = PREFIX + 'v9';
const FILES = [
  './', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-512.png',
  'js/config.js', 'js/util.js', 'js/store.js', 'js/who-data.js', 'js/control.js', 'js/leche.js', 'js/salud.js', 'js/sueno.js',
  'js/charts.js', 'js/permisos.js', 'js/regalos.js', 'js/main.js'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
