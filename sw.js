// Gör appen tillgänglig även utan nät. Hämtar alltid ny version när det går.
const CACHE = 'hemliga-tomten-v5';
const FILES = [
  './', 'index.html', 'style.css', 'app.js', 'draw.js', 'link.js', 'vcard.js', 'v.html',
  'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Kontakter som delas till appen från Kontakter-appen.
  if (e.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    e.respondWith((async () => {
      const parts = [];
      try {
        const fd = await e.request.formData();
        for (const f of fd.getAll('contacts')) if (f && typeof f.text === 'function') parts.push(await f.text());
        const text = fd.get('text');
        if (typeof text === 'string' && text.trim()) parts.push(text);
      } catch (err) { /* tomt */ }
      const cache = await caches.open('tomte-share');
      await cache.put('shared-contacts', new Response(parts.join('\n')));
      return Response.redirect(new URL('./?shared=1', self.registration.scope).href, 303);
    })());
    return;
  }
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
