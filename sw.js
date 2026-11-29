/* Service Worker des Kalorien-Trackers
   1. Startet die App auch ohne Internet: Mit Internet kommt immer die neueste Version (Netz zuerst),
      ohne Internet die zuletzt geladene aus dem Zwischenspeicher.
   2. Teilen-Ziel: Galerie → Teilen → Kalorien schickt das Foto hierher. Es wird kurz abgelegt,
      dann öffnet sich die App mit ?geteilt=1 und liest den Strichcode. Das Foto verlässt das Gerät nicht. */
const CACHE = 'kalorien-v1';
const TEILEN = 'kalorien-teilen';
const START = ['./', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
const wurzel = () => new URL('./', self.registration.scope).href;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(START)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(namen => Promise.all(namen.filter(n => n !== CACHE && n !== TEILEN).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const r = e.request, url = new URL(r.url);
  if (url.origin !== self.location.origin) return; /* Firebase, Open Food Facts, CDNs: normal übers Netz */
  if (r.method === 'POST' && url.pathname.endsWith('/teilen')) { e.respondWith(geteilt(r)); return; }
  if (r.method !== 'GET') return;
  e.respondWith(netzZuerst(r, url));
});

async function netzZuerst(r, url) {
  const seite = r.mode === 'navigate', schluessel = seite ? wurzel() : url.origin + url.pathname;
  try {
    /* Seitenaufruf immer beim Server nachfragen (no-cache), damit Änderungen sofort ankommen */
    const a = seite ? await fetch(r.url, { cache: 'no-cache', redirect: 'manual', credentials: 'same-origin' }) : await fetch(r);
    if (a.ok && a.type === 'basic') { const c = await caches.open(CACHE); await c.put(schluessel, a.clone()); }
    return a;
  } catch (fehler) {
    const alt = await caches.match(schluessel, { cacheName: CACHE });
    if (alt) return alt;
    throw fehler;
  }
}

async function geteilt(r) {
  try {
    const f = (await r.formData()).get('bild');
    if (f && f.size) {
      const c = await caches.open(TEILEN);
      await c.put(new URL('geteilt-bild', self.registration.scope).href, new Response(f, {
        headers: { 'Content-Type': f.type || 'image/jpeg', 'X-Name': encodeURIComponent(f.name || 'foto.jpg') }
      }));
    }
  } catch (e) { /* ohne Bild weiter, die App meldet das */ }
  return Response.redirect(wurzel() + '?geteilt=1', 303);
}
