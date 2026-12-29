import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
async function settle() { for (let i = 0; i < 8; i++) await tick(); }

test('updates activate and reload once, defer while cooking, and never loop', async (t) => {
    const originals = new Map();
    const set = (key, value) => {
        if (!originals.has(key)) originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
        Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    };
    t.after(() => {
        for (const [key, descriptor] of originals) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else delete globalThis[key];
        }
    });

    const { document, window } = parseHTML('<html><body></body></html>');
    let version = 1;
    let reloads = 0;
    let saves = 0;
    let updates = 0;
    let safe = true;
    const requests = [];
    const storage = new Map();
    const workerMessages = [];
    const worker = { postMessage: (message) => workerMessages.push(message) };
    const registration = {
        waiting: worker,
        update: async () => { updates++; },
        addEventListener() {},
    };
    const serviceWorker = new window.EventTarget();
    Object.assign(serviceWorker, {
        register: async (_url, options) => {
            assert.equal(options.updateViaCache, 'none');
            return registration;
        },
    });
    const intervals = [];
    const fakeWindow = new window.EventTarget();
    fakeWindow.setInterval = (fn) => { intervals.push(fn); return intervals.length; };
    Object.defineProperty(document, 'lastModified', { configurable: true, value: 'Tue, 29 Dec 2026 09:00:00 GMT' });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });

    set('document', document);
    set('window', fakeWindow);
    set('navigator', { serviceWorker });
    set('location', { pathname: '/recipes/main.html', href: 'https://example.com/recipes/main.html', reload: () => { reloads++; } });
    set('sessionStorage', { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) });
    set('fetch', async (url, options) => {
        requests.push({ url: String(url), options });
        return new Response(`content ${version}`, {
            headers: { etag: `"${version}"`, 'last-modified': `Tue, 29 Dec 2026 09:0${version - 1}:00 GMT` },
        });
    });

    const load = async (n) => {
        const module = await import(`../src/offline.js?test=${n}`);
        return module.registerOffline({ safe: () => safe, save: () => { saves++; } });
    };

    const apply = await load(1);
    await settle();
    assert.equal(reloads, 0);
    assert.ok(requests.every((r) => r.options.method === 'HEAD' && r.options.cache === 'no-store'));

    safe = false;
    version = 2;
    fakeWindow.dispatchEvent(new window.Event('focus'));
    await settle();
    assert.equal(reloads, 0);
    assert.equal(updates, 0);

    safe = true;
    await apply();
    await settle();
    assert.equal(reloads, 1);
    assert.equal(saves, 1);
    assert.equal(updates, 1);
    assert.deepEqual(workerMessages, ['skipWaiting']);

    fakeWindow.dispatchEvent(new window.Event('focus'));
    document.dispatchEvent(new window.Event('visibilitychange'));
    await apply();
    await settle();
    assert.equal(reloads, 1);

    // A reloaded document may still be stale if a CDN returns mismatched content.
    await load(2);
    await settle();
    fakeWindow.dispatchEvent(new window.Event('focus'));
    await settle();
    assert.equal(reloads, 1);
});

test('Start Cooking has a high-contrast fill, readable font, and stable tap target', () => {
    const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
    const rule = css.match(/\.actions \.action-btn\[data-testid="start-cooking"\]\s*\{([^}]*)\}/)?.[1];
    assert.ok(rule);
    const declaration = (name) => rule.match(new RegExp(`(?:^|;)\\s*${name}:\\s*([^;]+)`))?.[1].trim();
    const background = declaration('background');
    const color = declaration('color');
    const luminance = (hex) => {
        assert.match(hex, /^#[0-9a-f]{6}$/i);
        const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
            .map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
        return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    };
    const contrast = (a, b) => {
        const x = luminance(a), y = luminance(b);
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };
    assert.ok(contrast(background, color) >= 4.5);
    assert.ok(contrast(background, '#111111') >= 4.5);
    assert.equal(declaration('font-size'), '18px');
    assert.ok(parseFloat(declaration('min-height')) >= 44);
    assert.ok(parseFloat(declaration('min-width')) >= 44);
    assert.doesNotMatch(rule, /(?:^|;)\s*(?:padding|margin|width|height|transform|transition)\s*:/);
});
