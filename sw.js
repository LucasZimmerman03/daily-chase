// Daily Chase service worker: network first (so every update shows up right away),
// falling back to the last cached copy when the player is offline.
// Keeps one copy per file: a new version of a file (e.g. styles.css?v=...) replaces the old one instead of piling up.
const CACHE = 'daily-chase-v7';
const CORE = ['./', './index.html', './styles.css', './vendor/supabase.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {   // older caches (and everything that piled up in them) are deleted
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function remember(req, res) {
  if (!res || !res.ok || res.type !== 'basic') return;                 // never keep error pages
  const c = await caches.open(CACHE), path = new URL(req.url).pathname;
  for (const old of await c.keys()) { const u = new URL(old.url); if (u.pathname === path && old.url !== req.url) await c.delete(old); }
  await c.put(req, res);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    (req.mode === 'navigate' ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(req)).then((res) => {   // pages always check for the newest version
      e.waitUntil(remember(req, res.clone()));
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || caches.match(req, { ignoreSearch: true })).then((hit) => hit || caches.match('./index.html')))
  );
});
