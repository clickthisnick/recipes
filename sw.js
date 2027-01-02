// Offline shell for the recipe app and kitchen tools. Bump CACHE when the precache list changes.
const CACHE = 'recipes-shell-v3';
const PRECACHE = [
    './',
    './index.html',
    './main.html',
    './dist/main.html',
    './tracker.html',
    './manifest.webmanifest',
    './nutrition-catalog.json',
    './meatTemp.html',
    './waterIntake.html',
    './groceryList.html',
    './expirationCalculator.html',
    './cordSlicer.html',
    './frozenFood.html',
    './eatThis.html',
    './src/file.js',
    './src/app.css',
    './src/site.css',
    './src/site-logic.js',
    './src/webmcp.js',
    './src/offline.js',
    './src/home.js',
    './src/water-intake.js',
    './src/meat-temp.js',
    './src/expiration.js',
    './src/grocery-list.js',
    './src/cord-slicer.js',
    './src/frozen-food.js',
    './src/eat-this.js',
    './src/redirect-dist.js',
    './src/redirect-tracker.js',
    './src/sounds/pager-beep.mp3',
];

self.addEventListener('install', (event) => {
    event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE.map((path) => new Request(path, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()),
    );
});

self.addEventListener('message', (event) => {
    if (event.data === 'skipWaiting') event.waitUntil(self.skipWaiting());
});

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    if (request.cache === 'no-store') return;
    event.respondWith(networkFirst(request));
});

/**
 * Prefer the network so a published update is not trapped, then fall back to the last cached copy.
 * @param {Request} request
 * @returns {Promise<Response>}
 */
async function networkFirst(request) {
    const cache = await caches.open(CACHE);
    try {
        const fresh = request.mode === 'navigate'
            ? await fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' })
            : await fetch(request, { cache: 'no-cache' });
        if (fresh.ok) cache.put(request, fresh.clone());
        return fresh;
    } catch {
        const cached = await cache.match(request, { ignoreSearch: true });
        if (cached) return cached;
        if (request.mode === 'navigate') {
            const fallback = (await cache.match('./main.html')) || (await cache.match('./index.html'));
            if (fallback) return fallback;
        }
        return Response.error();
    }
}
