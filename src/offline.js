// Register the root service worker so a later kitchen visit can load recipes offline.
export function registerOffline() {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker || typeof location === 'undefined') return;
    if (location.pathname.endsWith('/dist/main.html')) return;
    const sw = new URL('sw.js', location.href);
    navigator.serviceWorker.register(sw).catch(() => {});
}
