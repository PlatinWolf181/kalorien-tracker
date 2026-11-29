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
  /* info: was beim Teilen ankam; die App zeigt das an, falls kein Foto dabei war */
  const info = { felder: [], ct: (r.headers.get('Content-Type') || '').split(';')[0], cl: r.headers.get('Content-Length') || '', fehler: '' };
  const fehler = (wo, e) => { info.fehler += (info.fehler ? ' / ' : '') + wo + ': ' + ((e && e.name) || '') + ' ' + ((e && e.message) || e); };
  let c = null;
  try { c = await caches.open(TEILEN); } catch (e) { fehler('Speicher', e); }
  try {
    const fd = await r.formData();
    let f = null;
    /* jedes Feld nehmen, nicht nur „bild“: Hauptsache, es ist eine Datei mit Inhalt */
    for (const [name, wert] of fd.entries()) {
      const datei = typeof wert !== 'string';
      info.felder.push(name + '=' + (datei ? (wert.type || 'ohne Typ') + ', ' + wert.size + ' B' : 'Text'));
      if (!f && datei && wert.size) f = wert;
    }
    if (f && c) {
      try {
        await c.put(new URL('geteilt-bild', self.registration.scope).href, new Response(f, {
          headers: { 'Content-Type': f.type || 'image/jpeg', 'X-Name': encodeURIComponent(f.name || 'foto.jpg') }
        }));
      } catch (e) { fehler('Ablegen', e); }
    }
  } catch (e) { fehler('Lesen', e); }
  try {
    if (c) await c.put(new URL('geteilt-info', self.registration.scope).href, new Response(JSON.stringify(info), { headers: { 'Content-Type': 'application/json' } }));
  } catch (e) { /* ohne Info weiter */ }
  return Response.redirect(wurzel() + '?geteilt=1', 303);
}
