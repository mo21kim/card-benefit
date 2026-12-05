/*
 * 서비스워커: 앱 파일을 캐시해 통신이 약해도 열리게 한다.
 *  - 앱 파일은 "캐시 먼저 보여 주고, 뒤에서 새 버전 받아 두기" (다음에 열 때 반영)
 *  - 코드를 바꾸면 VERSION을 올린다 → 옛 캐시 삭제
 * 카드·실적 데이터는 localStorage에 있으므로 여기서 다루지 않는다.
 */
const VERSION = 'v5';
const CACHE = 'card-benefit-' + VERSION;
const FILES = [
  './',
  'index.html',
  'css/style.css',
  'js/engine.js',
  'js/model.js',
  'js/store.js',
  'js/app.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('card-benefit-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: true });
      const fresh = fetch(req)
        .then((res) => { if (res.ok) cache.put(req, res.clone()); return res; })
        .catch(() => null);
      if (cached) { e.waitUntil(fresh); return cached; }
      return (await fresh) || (req.mode === 'navigate' ? cache.match('index.html') : Response.error());
    }),
  );
});
