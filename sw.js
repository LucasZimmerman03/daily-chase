// Daily Chase service worker: network first (so every update shows up right away),
// falling back to the last cached copy when the player is offline.
// Keeps one copy per file: a new version of a file (e.g. styles.css?v=...) replaces the old one instead of piling up.
const CACHE = 'daily-chase-v10';
const CORE = ['./', './styles.css', './vendor/supabase.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './fonts/fredoka-latin.woff2', './fonts/inter-latin.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {   // older caches (and everything that piled up in them) are deleted
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function remember(req, res) {
  if (!res || res.status !== 200 || res.type !== 'basic') return;      // never keep error pages, or parts of a page
  const c = await caches.open(CACHE), path = new URL(req.url).pathname;
  for (const old of await c.keys()) { const u = new URL(old.url); if (u.pathname === path && old.url !== req.url) await c.delete(old); }
  await c.put(req, res);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.headers.has('range')) return;                                    // the small "is there a newer version?" look
  if (new URL(req.url).pathname.startsWith('/c/')) return;                 // challenge links and their pictures: always straight from the internet
  if (/\/(art|fonts)\//.test(new URL(req.url).pathname)) {                 // scenery pictures and typefaces never change (new ones get a new folder or name): download once, keep
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { e.waitUntil(remember(req, res.clone())); return res; })));
    return;
  }
  e.respondWith(
    (req.mode === 'navigate' ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(req)).then((res) => {   // pages always check for the newest version
      e.waitUntil(remember(req, res.clone()));
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || caches.match(req, { ignoreSearch: true })).then((hit) => hit || caches.match('./', { ignoreSearch: true })))
  );
});

// ---- reminders ----
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch (x) {}
  e.waitUntil(self.registration.showNotification(d.t || '🐰 Today’s chase is live!', { body: d.b || 'Can your pups catch Cotton?', icon: './icons/icon-192.png', tag: d.tag || 'chase', data: { u: d.u || './' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const to = new URL((e.notification.data && e.notification.data.u) || './', self.location.origin);
  const url = to.origin === self.location.origin ? to.href : self.location.origin + '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((all) => {   // already open: just bring it forward, never reload a chase in progress
    const w = all.find((c) => new URL(c.url).origin === self.location.origin);
    return w ? w.focus() : self.clients.openWindow(url);
  }));
});
