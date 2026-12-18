/* Boussole — service worker de secours hors ligne.
   À l’installation, il met en cache l’interface, le JS/CSS principal et les polices.
   Les appels aux services en ligne et au relais IA ne sont jamais mis en cache. */

const CACHE = 'boussole-v16';
const CORE = ['./', './index.html', './favicon.svg', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png'];

async function precache(cache) {
  // Fichiers de base : on tolère l’absence d’un fichier facultatif.
  await Promise.all(
    CORE.map(async (url) => {
      try {
        const response = await fetch(url, { cache: 'reload' });
        if (response.ok) await cache.put(url, response);
      } catch {
        /* Le mode hors ligne reste possible pour les autres fichiers. */
      }
    }),
  );

  // Fichiers construits par Vite (JS, CSS au nom haché) repérés dans index.html.
  try {
    const page = await cache.match('./index.html');
    if (!page) return;
    const html = await page.text();
    const assets = new Set();
    for (const match of html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g)) assets.add(match[1]);

    // Polices et images référencées dans les feuilles de style.
    const cssFiles = [...assets].filter((asset) => asset.endsWith('.css'));
    const fontFiles = new Set();
    await Promise.all(
      cssFiles.map(async (asset) => {
        try {
          const response = await fetch(asset, { cache: 'reload' });
          if (!response.ok) return;
          const text = await response.text();
          await cache.put(asset, new Response(text, { headers: { 'Content-Type': 'text/css; charset=utf-8' } }));
          for (const match of text.matchAll(/url\((['"]?)\.\/([^)'"]+\.(?:woff2?|ttf|otf|png|jpe?g|webp|svg))\1\)/g)) {
            fontFiles.add(match[2]);
          }
        } catch {
          /* Un fichier manquant ne bloque pas l’installation. */
        }
      }),
    );
    assets.forEach((asset) => {
      if (asset.endsWith('.css')) assets.delete(asset);
    });

    await Promise.all(
      [...assets, ...fontFiles].map(async (asset) => {
        try {
          const response = await fetch(asset, { cache: 'reload' });
          if (response.ok) await cache.put(asset, response);
        } catch {
          /* ignoré */
        }
      }),
    );
  } catch {
    /* ignoré : le cache réseau prendra le relais à la première visite. */
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => precache(cache))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Le relais /api/fetch ne doit jamais être mis en cache : chaque réponse
  // dépend de l’URL distante et peut contenir une page tierce.
  if (url.pathname.startsWith('/api/')) return;
  // Pages serveur des outils de partage (/s/:slug et /t/:id) : jamais de cache
  // ni de repli sur index.html, pour ne pas écraser l’application hors ligne.
  if (url.pathname.startsWith('/s/') || url.pathname.startsWith('/t/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put('./index.html', copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() =>
          caches.match('./index.html').then((cached) => cached || caches.match('./') || Response.error()),
        ),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
        }
        return response;
      });
    }),
  );
});
