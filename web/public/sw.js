const SHELL_CACHE = 'pantheon-shell-mwymtsve';
const PRECACHE_URLS = /* __PRECACHE_URLS__ */ ["/","/library","/settings","/offline","/_next/static/chunks/015i5qmcoyvfw.js","/_next/static/chunks/01a1b1fu-zkx6.js","/_next/static/chunks/03mb0lbsvhegj.js","/_next/static/chunks/06gs99xmij9lh.js","/_next/static/chunks/0cz1d0mv5g_q7.js","/_next/static/chunks/0k2r52cr_wwnz.js","/_next/static/chunks/0ts9l8o0t70ui.css","/_next/static/chunks/0_krdf4v-b4h9.js","/_next/static/chunks/13l9392p2tvnj.js","/_next/static/chunks/1hrvixkr8-ltw.js","/_next/static/chunks/1z4jczq9bobmv.js","/_next/static/chunks/21dhfob11sby0.js","/_next/static/chunks/265od8hs742--.js","/_next/static/chunks/2c7fqfns8tiv2.js","/_next/static/chunks/2rv5jvl35qh22.js","/_next/static/chunks/2x6zy1h0689tp.js","/_next/static/chunks/39_j1bdzreq0m.js","/_next/static/chunks/3fsxgt1gbrrnb.js","/_next/static/chunks/3hohhugj90lm_.js","/_next/static/chunks/3qfy96eoyh-ek.js","/_next/static/chunks/3x8mcx7r-0yi5.js","/_next/static/chunks/3y705tc4v-41-.js","/_next/static/chunks/3zx6juaxgfmcd.js","/_next/static/chunks/turbopack-05j_ivy0u6kza.js","/_next/static/chunks/turbopack-077hmtqrhcoji.js","/_next/static/chunks/turbopack-20dusdl6-sl1v.js","/_next/static/chunks/turbopack-20xocp5uh2q-g.js","/_next/static/chunks/turbopack-worker-1hrsqshz0gfey.js","/_next/static/media/07ada52535bdea5d-s.1ljbalzvxyif7.woff2","/_next/static/media/12d4e8c1f08b4a66-s.0e__wj8580tc5.woff2","/_next/static/media/75cb990346c55dc4-s.p.40bho2kviej2o.woff2","/_next/static/media/9f5a2b9f13a4ecbb-s.35a5cae5tspm2.woff2","/_next/static/media/cabb10e1d7cbc7c1-s.10u7vx61f1ie7.woff2","/_next/static/media/d8aeca813a9ab546-s.p.18rizl4rsrl42.woff2","/_next/static/media/ebba1bee165cb80a-s.3ex3j6ahhvjry.woff2","/_next/static/OtK9-FVPcnIXGMuG_80Gd/_buildManifest.js","/_next/static/OtK9-FVPcnIXGMuG_80Gd/_clientMiddlewareManifest.js","/_next/static/OtK9-FVPcnIXGMuG_80Gd/_ssgManifest.js"];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url))),
    ),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('pantheon-shell-') && k !== SHELL_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Library files, API routes, and Next.js RSC client-navigation fetches bypass SW caching
  if (
    url.pathname.startsWith('/library/') ||
    url.pathname.startsWith('/api/') ||
    url.searchParams.has('_rsc') ||
    req.headers.get('RSC') === '1'
  ) {
    return;
  }

  if (url.pathname === '/login') {
    return;
  }

  // Static Next.js build assets: cache-first
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const clone = res.clone();
              caches.open(SHELL_CACHE).then((c) => c.put(req, clone));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // App pages: network-first with background refresh, falling back to cached shell offline
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const clone = res.clone();
          caches.open(SHELL_CACHE).then((c) => c.put(req, clone));
        }
        return res;
      })
      .catch(async () => {
        const exact = await caches.match(req);
        if (exact) return exact;
        if (req.mode === 'navigate') {
          const root = await caches.match('/');
          if (root) return root;
        }
        return new Response('Offline — open Pantheon while online once to cache the reading room.', {
          status: 503,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }),
  );
});
