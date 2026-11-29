'use strict';
/* WebPC service worker: lets the desktop open with no internet.
   - Scripts/styles (their URLs carry ?v=<file time>) are cached the first time they load; a new version has a new URL, so changes on the
     server reach the device automatically the next time it is online.
   - The desktop page is always fetched from the server first; the last good copy is the fallback when offline.
   - api.php / reader.php / app.php are never cached. */
const ASSETS = 'webpc-assets-v1', PAGES = 'webpc-pages-v1';
const SCOPE_PATH = new URL(self.registration.scope).pathname;
const SHELL_URL = new URL('index.php', self.registration.scope).href;

const OFFLINE_HTML = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title>' +
  '<body style="font:16px system-ui,sans-serif;text-align:center;padding:12vh 20px;color:#223"><div style="font-size:56px">📴</div><h2>You are offline</h2>' +
  '<p>This device does not have a saved copy of the desktop yet.<br>Connect to the internet once, sign in, and it will work offline afterwards.</p>' +
  '<button onclick="location.reload()" style="font-size:18px;padding:10px 24px;border:0;border-radius:10px;background:#6c5ce7;color:#fff">Try again</button></body>';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('webpc-') && k !== ASSETS && k !== PAGES) await caches.delete(k);
  await self.clients.claim();
  await cacheShell();            // first install: save the desktop + scripts now (the page that registered us loaded before we existed)
})()));

const SHELL_OK = t => t.includes('id="startmenu"') && t.includes('window.WEBPC');

/* Download every script/style/icon the desktop page uses, so they are available offline. */
async function cacheAssetsOf(html) {
  const re = /(?:src|href)="([^"#]+\.(?:js|css|svg|webmanifest)(?:\?[^"]*)?)"/g;
  const urls = new Set();
  let m;
  while ((m = re.exec(html))) {
    try {
      const u = new URL(m[1].replace(/&amp;/g, '&'), self.registration.scope);
      if (u.origin === self.location.origin && u.pathname.startsWith(SCOPE_PATH)) urls.add(u);
    } catch (err) { /* ignore */ }
  }
  for (const u of urls) {
    try { await (u.search ? versionedAsset(new Request(u.href), u) : freshAsset(new Request(u.href))); } catch (err) { /* ignore */ }
  }
}

async function cacheShell() {
  try {
    const resp = await fetch(SHELL_URL, { credentials: 'same-origin', cache: 'no-store' });
    if (resp.status !== 200) return;
    const text = await resp.text();
    if (!SHELL_OK(text)) return;                      // not signed in, or a hosting error page: do not save it
    await (await caches.open(PAGES)).put(SHELL_URL, new Response(text, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
    await cacheAssetsOf(text);
  } catch (err) { /* offline: keep what we have */ }
}

self.addEventListener('message', e => { if (e.data === 'cache-shell') e.waitUntil(cacheShell()); });

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
const isAsset = p => /\.(?:js|css|svg|png|webmanifest|ico|woff2?)$/i.test(p);

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE_PATH)) return;
  if (/\/(?:api|reader|app)\.php$/.test(url.pathname) || url.pathname.endsWith('/sw.js')) return;
  if (req.mode === 'navigate') {
    if (/\/(?:index\.php)?$/.test(url.pathname)) e.respondWith(navigate(e));
    return;
  }
  if (isAsset(url.pathname)) e.respondWith(url.search ? versionedAsset(req, url) : freshAsset(req));
});

async function navigate(e) {
  const cache = await caches.open(PAGES);
  try {
    const resp = await withTimeout(fetch(e.request), 10000);
    if (resp.status === 200 && (resp.headers.get('Content-Type') || '').includes('text/html')) {
      const copy = resp.clone();
      e.waitUntil(copy.text().then(text => {
        // only remember the real desktop page (never the sign-in page or a hosting error page)
        if (text.includes('id="startmenu"') && text.includes('window.WEBPC')) {
          return cache.put(SHELL_URL, new Response(text, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
        }
      }).catch(() => {}));
    }
    return resp;
  } catch (err) {
    const hit = await cache.match(SHELL_URL);
    if (hit) {
      const text = await hit.text();
      return new Response(text.replace('window.WEBPC = ', 'window.__SHELL_CACHED = true; window.WEBPC = '), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    return new Response(OFFLINE_HTML, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}

async function versionedAsset(req, url) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const resp = await fetch(req);
    if (resp.ok && !/text\/html/i.test(resp.headers.get('Content-Type') || '')) {
      for (const k of await cache.keys()) {            // drop older versions of the same file
        const ku = new URL(k.url);
        if (ku.pathname === url.pathname && ku.search !== url.search) await cache.delete(k);
      }
      await cache.put(req, resp.clone());
    }
    return resp;
  } catch (err) {
    const any = await cache.match(req, { ignoreSearch: true });
    if (any) return any;
    throw err;
  }
}

async function freshAsset(req) {
  const cache = await caches.open(ASSETS);
  try {
    const resp = await fetch(req);
    if (resp.ok && !/text\/html/i.test(resp.headers.get('Content-Type') || '')) await cache.put(req, resp.clone());
    return resp;
  } catch (err) {
    const hit = await cache.match(req);
    if (hit) return hit;
    throw err;
  }
}
