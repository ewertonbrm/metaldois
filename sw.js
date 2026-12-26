const CACHE = 'mg2-v3';
const CORE = ['./', 'index.html', 'style.css', 'app.js', 'wmsx.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(async c => {
  await c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })));
  const old = await caches.match('jogo.rom');   // a ROM não muda entre versões; também vale escolher na tela
  if (old) await c.put('jogo.rom', old); else await c.add('jogo.rom').catch(() => {});
}).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.location.origin)) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});
