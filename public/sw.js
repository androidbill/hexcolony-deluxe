// Network first, so a new build shows up straight away; the cache is for playing offline.
const VERSION = new URL(self.location).searchParams.get('v') || 'dev';
const CACHE = `hexdeluxe-${VERSION}`;
const CORE = [
  './', 'index.html', `css/style.css?v=${VERSION}`, `js/main.js?v=${VERSION}`,
  'js/scene.js', 'js/scene3d.js', 'js/models.js', 'vendor/three/three.module.min.js', 'js/session.js', 'js/content.js', 'js/words.js', 'js/awards.js', 'js/features.js', 'js/ui.js', 'js/icons.js',
  'board.js', 'rules.js', 'bot.js', 'tutorial.js', 'profile.js', 'clean.js', 'audio.js', 'version.js', 'firebase-config.js',
  'manifest.webmanifest', 'icons/deluxe-192.png', 'audio/theme.mp3', 'sfx/index.json',
  ...['wood', 'brick', 'sheep', 'wheat', 'ore', 'desert'].map((n) => `art/${n}.jpg`),
  ...['knight', 'road', 'plenty', 'mono', 'vp'].map((n) => `art/dev-${n}.webp`),
  'art/longest-road.png', 'art/largest-army.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('hexdeluxe-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin || req.headers.has('range')) return;
  // Check with the server each time, so one build never runs with another's leftover files.
  e.respondWith(fetch(req.url, { cache: 'no-cache' })
    .then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })
    .catch(() => caches.match(req).then((hit) => hit || caches.match('index.html'))));
});
