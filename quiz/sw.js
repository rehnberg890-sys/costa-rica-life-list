// Service worker for the snake quiz app (scope: this folder).
// App files: network first, cached copy when offline.
// iNaturalist lists: network first, cached copy when offline.
// Photos: cached copy first (from any cache, including photos saved for offline); the everyday photo cache is trimmed to the newest 600.
// 'Save for offline' sends batches of photo addresses; they go into their own cache, which is never trimmed.
const APP = 'snakequiz-app-v5', DATA = 'snakequiz-data-v1', PHOTOS = 'snakequiz-photos-v1', OFF = 'snakequiz-offline-v1';
const SHELL = ['./', 'index.html', 'ids.js', 'world.js', 'world-map.js', 'vendor/d3.min.js', 'vendor/topojson-client.min.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  const keep = [APP, DATA, PHOTOS, OFF];
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('snakequiz-') && !keep.includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

async function networkFirst(req, name) {
  const cache = await caches.open(name);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: name === APP });
    if (hit) return hit;
    throw err;
  }
}
async function photoFirst(req) {
  const any = await caches.match(req);
  if (any) return any;
  const cache = await caches.open(PHOTOS);
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') {
    await cache.put(req, res.clone());
    const keys = await cache.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - 600))) await cache.delete(k);
  }
  return res;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (url.pathname.includes('/quiz/')) e.respondWith(networkFirst(req, APP));
    return;
  }
  if (url.hostname === 'api.inaturalist.org') { e.respondWith(networkFirst(req, DATA)); return; }
  if (/inaturalist/.test(url.hostname) && /\/photos\//.test(url.pathname)) { e.respondWith(photoFirst(req)); return; }
  if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) e.respondWith(photoFirst(req));
});

self.addEventListener('message', e => {
  const d = e.data, port = e.ports && e.ports[0];
  if (!d || d.type !== 'save' || !port) return;
  e.waitUntil((async () => {
    const c = await caches.open(OFF);
    let done = 0, fail = 0;
    await Promise.all(d.urls.map(async u => {
      try {
        if (!(await c.match(u))) {
          const r = await fetch(u, { mode: 'no-cors' });
          if (r.type !== 'opaque' && !r.ok) throw 0;
          await c.put(u, r);
        }
      } catch (err) { fail++; }
      done++;
    }));
    port.postMessage({ done, fail });
  })());
});
