// Register the root service worker so a later kitchen visit can load recipes offline.
/** @param {{ safe: () => boolean, save: () => void }} [options] */
export function registerOffline(options) {
    if (typeof navigator === 'undefined' || typeof location === 'undefined' || !/^https?:/.test(location.href)) return;
    if (location.pathname.endsWith('/dist/main.html')) return;
    const sw = new URL('sw.js', location.href);
    const registration = navigator.serviceWorker?.register(sw, { updateViaCache: 'none' }).catch(() => null)
        ?? Promise.resolve(null);
    if (!options) return;
    const opts = options;

    const root = new URL('../', import.meta.url);
    const core = ['main.html', 'src/file.js', 'src/app.css', 'src/offline.js', 'nutrition-catalog.json'];
    const hash = (/** @type {string} */ text) => {
        let h = 2166136261;
        for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
        return (h >>> 0).toString(36);
    };
    let baseline = '', pending = '', checking = false, activating = false, reloaded = false;
    const loaded = Date.parse(document.lastModified);
    let stale = false;
    const get = (/** @type {string} */ path, /** @type {RequestInit} */ init) => fetch(new URL(path, root), init);

    async function apply() {
        if (!pending || activating || reloaded || !opts.safe()) return;
        activating = true;
        try {
            const version = hash(pending);
            if (sessionStorage.getItem('recipe-update-reloaded') === version) {
                pending = '';
                return;
            }
            const reg = await registration;
            if (reg) {
                await reg.update().catch(() => {});
                reg.waiting?.postMessage('skipWaiting');
            }
            const responses = await Promise.all(core.map((path) => get(path, { cache: 'reload' })));
            if (responses.some((response) => !response.ok) || !opts.safe()) return;
            opts.save();
            sessionStorage.setItem('recipe-update-reloaded', version);
            reloaded = true;
            location.reload();
        } catch {
            /* Retry later if offline or storage is unavailable. */
        } finally {
            if (!reloaded) activating = false;
        }
    }

    async function check() {
        if (checking || reloaded) return;
        checking = true;
        try {
            const versions = await Promise.all(core.map(async (path) => {
                const response = await get(path, { method: 'HEAD', cache: 'no-store' });
                if (!response.ok) throw new Error();
                const modified = response.headers.get('last-modified');
                const etag = response.headers.get('etag');
                if (path === 'main.html' && !baseline && Date.parse(modified || '') > loaded) stale = true;
                return etag || modified || hash(await (await get(path, { cache: 'no-store' })).text());
            }));
            const current = versions.join('|');
            if (!baseline) {
                baseline = current;
                if (stale) pending = current;
            }
            if (current !== baseline) pending = current;
            await apply();
        } catch {
            /* Retry later if offline or storage is unavailable. */
        } finally {
            checking = false;
        }
    }

    registration.then((reg) => {
        reg?.addEventListener('updatefound', () => {
            const worker = reg.installing;
            worker?.addEventListener('statechange', () => {
                if (worker.state === 'installed' || worker.state === 'activated') check();
            });
        });
    });
    navigator.serviceWorker?.addEventListener('controllerchange', check);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
    });
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    window.addEventListener('pageshow', (event) => { if (event.persisted) check(); });
    window.setInterval(() => {
        if (document.visibilityState === 'visible') check();
    }, 60000);
    check();
    return apply;
}
