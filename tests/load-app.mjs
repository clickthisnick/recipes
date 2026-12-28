import { parseHTML } from 'linkedom';

export function memoryStorage(seed = {}) {
    const data = { ...seed };
    return {
        data,
        getItem(key) {
            return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
        },
        setItem(key, value) {
            data[key] = String(value);
        },
        removeItem(key) {
            delete data[key];
        },
    };
}

/** @param {Location | { origin: string, pathname: string, search: string, hash: string }} location */
function applyHistoryUrl(location, url) {
    if (!url) return;
    const parsed = new URL(url, location.origin || 'http://localhost:3000');
    location.pathname = parsed.pathname;
    location.search = parsed.search;
    location.hash = parsed.hash;
}

/**
 * @param {Window} window
 * @param {{ origin: string, pathname: string, search: string, hash: string }} location
 */
export function installHistory(window, location) {
    const stack = [{ state: null, url: `${location.pathname}${location.search}${location.hash}` }];
    let index = 0;
    const firePopState = () => {
        const event = new window.Event('popstate');
        Object.defineProperty(event, 'state', { configurable: true, value: stack[index].state });
        window.dispatchEvent(event);
    };
    return {
        get state() {
            return stack[index].state;
        },
        pushState(state, _title, url) {
            stack.splice(index + 1);
            stack.push({ state, url: url || stack[index].url });
            index += 1;
            applyHistoryUrl(location, url);
        },
        replaceState(state, _title, url) {
            stack[index] = { state, url: url || stack[index].url };
            applyHistoryUrl(location, url);
        },
        back() {
            if (index === 0) return;
            index -= 1;
            applyHistoryUrl(location, stack[index].url);
            firePopState();
        },
        forward() {
            if (index >= stack.length - 1) return;
            index += 1;
            applyHistoryUrl(location, stack[index].url);
            firePopState();
        },
    };
}

/**
 * @param {ReturnType<typeof memoryStorage>} storage
 * @param {{ search?: string, hash?: string, setup?: (env: { document: Document, window: Window }) => void }} [options]
 */
export async function loadApp(storage, options = {}) {
    const { document, window } = parseHTML('<!doctype html><html><head></head><body></body></html>');
    globalThis.document = document;
    globalThis.window = window;
    globalThis.localStorage = storage;
    for (const key of [
        'HTMLElement',
        'HTMLButtonElement',
        'HTMLInputElement',
        'HTMLSelectElement',
        'Document',
        'Node',
        'Event',
    ]) {
        if (window[key]) globalThis[key] = window[key];
    }
    window.setTimeout = (fn, ms) => {
        if (!ms) fn();
        return 1;
    };
    window.clearTimeout = () => {};
    window.setInterval = () => 1;
    window.clearInterval = () => {};
    window.location = {
        origin: 'http://localhost:3000',
        pathname: '/main.html',
        search: options.search ?? '',
        hash: options.hash ?? '',
    };
    window.history = installHistory(window, window.location);
    globalThis.location = window.location;
    globalThis.history = window.history;
    globalThis.MutationObserver = class {
        observe() {}
        disconnect() {}
    };
    document.modelContext = {
        registerTool() {
            return Promise.resolve();
        },
    };
    options.setup?.({ document, window });
    await import('../src/file.js');
    document.dispatchEvent(new window.Event('DOMContentLoaded'));
    return { document, window };
}
