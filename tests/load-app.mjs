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

export async function loadApp(storage) {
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
    window.setTimeout = (fn) => {
        fn();
        return 1;
    };
    window.clearTimeout = () => {};
    window.setInterval = () => 1;
    window.clearInterval = () => {};
    window.location = { origin: 'http://localhost:3000', pathname: '/main.html', search: '', hash: '' };
    window.history = {
        state: null,
        replaceState(state) {
            this.state = state;
        },
        pushState(state) {
            this.state = state;
        },
    };
    globalThis.MutationObserver = class {
        observe() {}
        disconnect() {}
    };
    document.modelContext = {
        registerTool() {
            return Promise.resolve();
        },
    };
    await import('../src/file.js');
    document.dispatchEvent(new window.Event('DOMContentLoaded'));
    return { document, window };
}
