// Service worker di Cosimik Lab: permette di usare l'app senza rete.
//
// Strategia:
//  - Tutti i file dell'app vengono scaricati e salvati al primo avvio ("precache").
//  - Poi si usano sempre da lì (cache-first): l'app si apre subito, anche offline.
//  - js/config.js fa eccezione (prima la rete, poi la copia salvata): così una modifica ai
//    dati di Supabase vale subito.
//  - Le richieste verso altri siti (Supabase, ecc.) NON passano da qui: non vengono mai messe in cache.
//  - Una nuova versione si installa in attesa e viene attivata solo quando premi "Aggiorna",
//    così non cambia il codice sotto i piedi nel mezzo di un allenamento.
//
// Per pubblicare una nuova versione cambia APP_VERSION in version.js.
// Se aggiungi o togli file dell'app, aggiorna anche l'elenco qui sotto.

importScripts('./version.js');

const CACHE_PREFIX = 'cosimik-lab-';
const CACHE = CACHE_PREFIX + self.APP_VERSION;

// Tutti i file necessari al funzionamento (percorsi relativi a questo file).
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './version.js',
  './css/style.css',
  './icons/icon.svg',
  './icons/logo-mark.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './js/app.js',
  './js/auth.js',
  './js/backup.js',
  './js/catalog.js',
  './js/data.js',
  './js/db.js',
  './js/pwa.js',
  './js/seed.js',
  './js/sync.js',
  './js/syncLabels.js',
  './js/ui.js',
  './js/utils.js',
  './js/views/exerciseInfo.js',
  './js/views/exercises.js',
  './js/views/history.js',
  './js/views/home.js',
  './js/views/login.js',
  './js/views/progress.js',
  './js/views/routines.js',
  './js/views/sessionView.js',
  './js/views/settings.js',
  './js/views/startPicker.js',
  './js/views/workout.js',
];

// Letto dall'utente e modificabile: non deve bloccare l'installazione se manca.
const CONFIG = './js/config.js';

// Foto degli esercizi: si prendono da internet la prima volta e poi si tengono in memoria
// (in una cache a parte, che non viene cancellata quando l'app si aggiorna).
const IMG_CACHE = 'cosimik-img-v1';
const IMG_HOST = 'https://raw.githubusercontent.com';
const IMG_PATH = '/yuhonas/free-exercise-db/';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache: 'reload' = si scarica davvero dalla rete, non dalla cache del browser
    await cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' })));
    try { await cache.add(new Request(CONFIG, { cache: 'reload' })); } catch { /* si prende alla prima richiesta */ }
  })());
});

// La pagina chiede di attivare subito la nuova versione (pulsante "Aggiorna").
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Cancella le copie delle versioni precedenti
    for (const key of await caches.keys()) {
      if (key.startsWith(CACHE_PREFIX) && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Foto degli esercizi (unico sito esterno che si mette in cache)
  if (url.origin === IMG_HOST && url.pathname.startsWith(IMG_PATH) && request.destination === 'image') {
    event.respondWith(imageCacheFirst(request));
    return;
  }
  if (url.origin !== self.location.origin) return; // Supabase e altri siti: solo rete

  // config.js: prima la rete, in mancanza la copia salvata
  if (url.pathname.endsWith('/js/config.js')) {
    event.respondWith(networkFirst(request));
    return;
  }

  // Apertura di una pagina: sempre la pagina principale dell'app
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html').then((cached) => cached || fetch(request)),
    );
    return;
  }

  event.respondWith(cacheFirst(request));
});

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(CACHE);
    cache.put(request, response.clone());
  }
  return response;
}

async function imageCacheFirst(request) {
  const cache = await caches.open(IMG_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  // Solo risposte complete e leggibili (CORS): quelle "opache" occuperebbero molto spazio
  if (response.ok && response.type === 'cors') cache.put(request, response.clone());
  return response;
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request, { cache: 'no-cache' });
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw err;
  }
}
