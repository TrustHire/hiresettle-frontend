// Bump CACHE_VERSION whenever the caching strategy changes. Old caches are
// deleted on activate, so a new version never serves an older build's files.
const CACHE_VERSION = 'v2';
const CACHE_NAME = `hiresettle-shell-${CACHE_VERSION}`;
const SHELL = ['/', '/manifest.json', '/favicon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

/** React Server Component payloads are per-user and per-build: never cache them. */
function isRscRequest(req, url) {
  return req.headers.has('RSC') || req.headers.has('Next-Router-Prefetch') || url.searchParams.has('_rsc');
}

/** Hashed build assets never change for a given URL, so cache-first is safe. */
function isImmutableAsset(url) {
  return url.pathname.startsWith('/_next/static/');
}

async function cacheFirst(req) {
  const cached = await caches.match(req);
  if (cached) return cached;
  const res = await fetch(req);
  if (res.ok) {
    const copy = res.clone();
    caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
  }
  return res;
}

/**
 * Pages always come from the network so a reload after a deploy (or a logout)
 * shows the current server state. The cached `/` is only an offline fallback.
 */
async function networkFirstNavigation(req, url) {
  try {
    const res = await fetch(req);
    // Keep the offline fallback fresh, but only for the public landing page.
    if (url.pathname === '/' && res.ok && !res.redirected) {
      const copy = res.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put('/', copy));
    }
    return res;
  } catch (err) {
    const fallback = await caches.match('/');
    if (fallback) return fallback;
    throw err;
  }
}

/** Small shell files: prefer the network, fall back to the cached copy offline. */
async function networkFirst(req) {
  try {
    return await fetch(req);
  } catch (err) {
    const cached = await caches.match(req);
    if (cached) return cached;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never touch authenticated API responses or RSC payloads.
  // (Cookie headers are not visible to a service worker, so we can't detect
  // authenticated requests that way — rely on paths and headers instead.)
  if (req.headers.has('authorization')) return;
  if (url.pathname.startsWith('/api/') || url.pathname.includes('/auth/')) return;
  if (isRscRequest(req, url)) return;

  if (req.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(req, url));
    return;
  }

  if (isImmutableAsset(url)) {
    event.respondWith(cacheFirst(req));
    return;
  }

  if (SHELL.includes(url.pathname)) {
    event.respondWith(networkFirst(req));
  }
  // Everything else (including /dashboard data) goes straight to the network.
});
