/*
 * Mealprep service worker: makes the app installable and keeps the current week plan,
 * recipes and shopping list readable without a connection (CLAUDE.md §6.4).
 * Plain JavaScript on purpose – it is served as-is from /sw.js, without a build step.
 */
const VERSION = 'v1'; // bump to throw away everything cached so far
const SHELL_CACHE = `mealprep-shell-${VERSION}`; // app shell (index.html) and hashed static files
const DATA_CACHE = `mealprep-data-${VERSION}`; // household data: API answers and recipe photos

const SHELL_KEY = '/'; // the one entry every navigation falls back to (single-page app)
const NETWORK_TIMEOUT_MS = 4000;
const MAX_DATA_ENTRIES = 200;

/** API routes worth reading offline. Every other /api/* request always goes to the network. */
const OFFLINE_API = [
  /^\/api\/plans\//,
  /^\/api\/recipes/,
  /^\/api\/shopping\//,
  /^\/api\/settings$/,
  /^\/api\/catalog$/,
  /^\/api\/images\//,
];

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== SHELL_CACHE && name !== DATA_CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

/** Household data must not survive a logout on a shared device. */
const forgetHouseholdData = () => caches.delete(DATA_CACHE);

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'logout') event.waitUntil(forgetHouseholdData());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;

  if (path.startsWith('/api/auth/')) {
    // Never answered or cached here. A login or logout passing by is only taken as the signal
    // that the cached data belongs to a session that has just ended (safety net for the message above).
    if (request.method === 'POST' && /\/(login|logout)$/.test(path)) event.waitUntil(forgetHouseholdData());
    return;
  }
  if (request.method !== 'GET' || path.startsWith('/export/')) return;

  if (request.mode === 'navigate' && !path.startsWith('/api/')) {
    event.respondWith(networkFirst(event, SHELL_CACHE, SHELL_KEY, judgeNavigation).catch(offlinePage));
  } else if (path.startsWith('/assets/') || path.startsWith('/icons/')) {
    event.respondWith(cacheFirst(event));
  } else if (OFFLINE_API.some((route) => route.test(path))) {
    event.respondWith(networkFirst(event, DATA_CACHE, request, judgeApi));
  }
  // Everything else is left to the browser, i.e. plain network.
});

const isHtml = (response) => (response.headers.get('Content-Type') || '').includes('text/html');

/** Decides what a fresh navigation answer means for the caches: 'store', 'forget' or nothing. */
function judgeNavigation(response, request) {
  // Without a session the server redirects every page to /login. Navigations do not follow
  // redirects inside a service worker, so that answer shows up as an opaque redirect.
  if (response.type === 'opaqueredirect') return 'forget';
  const isLogin = [request.url, response.url].some((url) => url && new URL(url).pathname === '/login');
  return response.ok && !response.redirected && !isLogin && isHtml(response) ? 'store' : null;
}

function judgeApi(response) {
  if (response.status === 401) return 'forget'; // the session has expired
  return response.status === 200 ? 'store' : null;
}

/**
 * Network first; the cached copy answers when the network fails or takes longer than the timeout.
 * Without a cached copy there is nothing to fall back to, so the network answer (or error) stands.
 */
function networkFirst(event, cacheName, key, judge) {
  const fresh = fetch(event.request);

  // Registered before anyone reads the body, so the copy for the cache can still be cloned.
  const stored = fresh.then((response) => {
    const verdict = judge(response, event.request);
    if (verdict === 'forget') return forgetHouseholdData();
    if (verdict !== 'store') return undefined;
    const copy = response.clone();
    return caches.open(cacheName).then(async (cache) => {
      await cache.put(key, copy);
      if (cacheName === DATA_CACHE) await trim(cache, MAX_DATA_ENTRIES);
    });
  });
  // Keeps the worker alive until the copy is stored, even when the timeout has already answered.
  event.waitUntil(stored.catch(() => undefined));

  return caches
    .open(cacheName)
    .then((cache) => cache.match(key))
    .then((cached) => {
      if (!cached) return fresh;
      const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS, cached));
      return Promise.race([fresh.catch(() => cached), timeout]);
    });
}

/** For files whose name changes with their content (/assets/*) or that never change (/icons/*). */
async function cacheFirst(event) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(event.request);
  if (cached) return cached;
  const response = await fetch(event.request);
  // A file that no longer exists is answered with the app shell (single-page fallback); never keep that as a script.
  if (response.ok && !isHtml(response)) event.waitUntil(cache.put(event.request, response.clone()));
  return response;
}

/** Drops the oldest entries; search results and photos would otherwise pile up forever. */
async function trim(cache, max) {
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((key) => cache.delete(key)));
}

function offlinePage() {
  return new Response(
    '<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>Offline – Mealprep</title>' +
      '<body style="font-family:system-ui,sans-serif;background:#F6F7F1;color:#13241C;text-align:center;padding:4rem 1.5rem">' +
      '<h1>Keine Verbindung</h1><p>Mealprep ist gerade nicht erreichbar. Bitte prüfe dein Netz und versuche es noch einmal.</p>' +
      '<p><a href="" style="color:#12372A;font-weight:600">Neu laden</a></p></body></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
}
