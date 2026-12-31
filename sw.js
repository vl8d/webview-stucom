/* ============================================================
   SERVICE WORKER — examens blancs et fiches hors ligne
   -----------------------------------------------------------
   NOUVEAU COURS : ajouter ses pages dans PAGES ci-dessous, sinon elles
   ne seront disponibles hors ligne qu'après une première visite.

   - Pages, CSS et moteurs : réseau d'abord (une correction de question
     est visible tout de suite), copie locale si le réseau échoue ou
     met plus de 3 s.
   - Firebase et polices : copie locale d'abord (fichiers figés).
   - Le reste du site (notes, mindmap, api) a besoin du réseau : on n'y
     touche pas, à part une page explicative si on est hors ligne.
   ============================================================ */
'use strict';

const CACHE = 'stucom-v1';
const TIMEOUT_MS = 3000;
const OFFLINE_PAGE = '/hors-ligne.html';

const PAGES = [
    '/',
    '/bac2/examen-blanc/',
    '/bac2/examen-blanc/institutions-politiques-publiques/',
    '/bac2/examen-blanc/philosophie-medias-communication/',
    '/bac2/examen-blanc/philosophie-medias-communication/fiches.html',
    '/bac2/examen-blanc/vocabulaire-neerlandais/',
    '/bac2/examen-blanc/vocabulaire-neerlandais/flashcards/',
    '/bac2/examen-blanc/vocabulaire-neerlandais/quiz/',
    '/bac2/droit/fiches.html',
    '/bac2/droit/fiches3.html',
    '/bac2/droit/fiches-liens.html',
    '/bac2/droit/quizz.html',
    '/bac3/e-marketing/',
    '/bac3/e-marketing/fiches.html',
    '/bac3/ethique-ia/',
    '/bac3/ethique-ia/fiches.html'
];

const FILES = [
    OFFLINE_PAGE,
    '/manifest.json',
    '/assets/auth.js',
    '/assets/pwa.js',
    '/assets/quiz-engine.css',
    '/assets/quiz-engine.js',
    '/assets/flashcard-engine.js',
    '/assets/vendor/firebase-app.js',
    '/assets/vendor/firebase-auth.js',
    '/assets/vendor/firebase-firestore.js',
    '/assets/fonts/fonts.css',
    '/assets/fonts/bebasneue-1.woff2',
    '/assets/fonts/bebasneue-2.woff2',
    '/assets/fonts/dmmono-1.woff2',
    '/assets/fonts/dmmono-2.woff2',
    '/assets/fonts/dmmono-3.woff2',
    '/assets/fonts/dmmono-4.woff2',
    '/assets/fonts/dmsans-1.woff2',
    '/assets/fonts/dmsans-2.woff2',
    '/assets/icons/icon-192.png'
];

const PRECACHE = PAGES.concat(FILES);
const FROZEN = /^\/assets\/(vendor|fonts|icons)\//;
const ONLINE_ONLY = /^\/(api|mindmap|emark-budg|bac1\/notes)(\/|$)/;

// Une même page a plusieurs adresses selon l'hébergeur : /x/index.html = /x/,
// et Azure sert /x/fiches.html sous /x/fiches/.
function keysFor(pathname) {
    const p = pathname.replace(/\/index\.html$/, '/');
    if (p === '/') return [p];
    if (p.endsWith('/')) return [p, p.slice(0, -1) + '.html'];
    if (!/\.[a-z0-9]+$/i.test(p)) return [p + '/', p + '.html'];
    return [p];
}

async function fromCache(pathname) {
    const cache = await caches.open(CACHE);
    for (const key of keysFor(pathname)) {
        const hit = await cache.match(key);
        if (hit) return hit;
    }
    return undefined;
}

async function store(key, response) {
    // Le navigateur refuse une réponse « redirigée » pour une navigation :
    // on en garde une copie neutre.
    const clean = response.redirected
        ? new Response(await response.blob(), { status: response.status, headers: response.headers })
        : response;
    await (await caches.open(CACHE)).put(key, clean);
}

// Télécharge la liste complète. Un fichier en échec n'empêche pas les autres ;
// il sera retenté au prochain passage.
async function download() {
    await Promise.all(PRECACHE.map(async path => {
        try {
            const res = await fetch(path, { cache: 'no-cache' });
            if (res.ok) await store(path, res);
        } catch (e) { /* hors ligne : on garde la copie existante */ }
    }));
    return status();
}

async function status() {
    const cache = await caches.open(CACHE);
    const hits = await Promise.all(PRECACHE.map(path => cache.match(path)));
    return { ready: hits.filter(Boolean).length, total: PRECACHE.length };
}

self.addEventListener('install', event => {
    event.waitUntil(download().then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        for (const name of await caches.keys()) {
            if (name.startsWith('stucom-') && name !== CACHE) await caches.delete(name);
        }
        await self.clients.claim();
    })());
});

// Messages de assets/pwa.js : 'status' ou 'refresh', réponse { ready, total }.
self.addEventListener('message', event => {
    const job = event.data === 'refresh' ? download() : event.data === 'status' ? status() : null;
    if (!job) return;
    event.waitUntil(job.then(result => event.ports[0] && event.ports[0].postMessage(result)));
});

async function networkFirst(event, pathname) {
    const network = fetch(event.request).then(res => {
        if (res.ok) event.waitUntil(store(keysFor(pathname)[0], res.clone()).catch(() => {}));
        return res;
    });
    network.catch(() => {}); // peut échouer après que la copie locale a été servie
    event.waitUntil(network.catch(() => {}));

    const cached = await fromCache(pathname);
    if (!cached) return network;
    const timeout = new Promise(resolve => setTimeout(() => resolve(cached), TIMEOUT_MS));
    return Promise.race([network.catch(() => cached), timeout]);
}

async function respond(event, pathname) {
    try {
        if (ONLINE_ONLY.test(pathname)) return await fetch(event.request);
        if (FROZEN.test(pathname)) {
            const cached = await fromCache(pathname);
            if (cached) return cached;
        }
        return await networkFirst(event, pathname);
    } catch (e) {
        const fallback = event.request.mode === 'navigate' && await fromCache(OFFLINE_PAGE);
        return fallback || Response.error();
    }
}

self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);
    if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
    if (ONLINE_ONLY.test(url.pathname) && event.request.mode !== 'navigate') return;
    event.respondWith(respond(event, url.pathname));
});
