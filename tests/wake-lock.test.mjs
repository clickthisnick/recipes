import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

const COOK_IDLE_MS = 30 * 60 * 1000;

test('Cook mode holds the wake lock automatically and releases it after 30 idle minutes', async () => {
    const locks = [];
    let now = 1_700_000_000_000;
    const realNow = Date.now;
    Date.now = () => now;
    /** @type {{ id: number, fn: () => void, ms: number }[]} */
    const pending = [];
    let nextTimer = 1;

    const { document, window } = await loadApp(memoryStorage(), {
        setup({ window }) {
            const wakeLock = {
                request: async () => {
                    locks.push('request');
                    return {
                        release: async () => {
                            locks.push('release');
                        },
                        addEventListener() {},
                    };
                },
            };
            Object.defineProperty(window.navigator, 'wakeLock', { configurable: true, value: wakeLock });
            Object.defineProperty(globalThis.navigator, 'wakeLock', { configurable: true, value: wakeLock });
            window.setTimeout = (fn, ms = 0) => {
                const id = nextTimer++;
                pending.push({ id, fn, ms });
                return id;
            };
            window.clearTimeout = (id) => {
                const index = pending.findIndex((timer) => timer.id === id);
                if (index >= 0) pending.splice(index, 1);
            };
        },
    });

    try {
        document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();
        document.querySelector('[data-testid="start-cooking"]').click();
        await Promise.resolve();
        await Promise.resolve();
        assert.ok(locks.includes('request'));
        assert.equal(
            [...document.querySelectorAll('button')].some((btn) => /Keep awake|Voice alerts/.test(btn.textContent)),
            false,
        );

        const idle = pending.find((timer) => timer.ms === COOK_IDLE_MS);
        assert.ok(idle, 'Cook mode should schedule the 30-minute idle timeout');

        now += COOK_IDLE_MS;
        idle.fn();
        await Promise.resolve();
        assert.ok(locks.includes('release'), 'idle Cook mode should release the wake lock');

        window.dispatchEvent(new window.Event('pointerdown'));
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(locks.filter((entry) => entry === 'request').length >= 2, true);

        const refreshed = pending.find((timer) => timer.ms === COOK_IDLE_MS);
        assert.ok(refreshed, 'activity should reset the 30-minute idle timeout');

        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
        document.dispatchEvent(new window.Event('visibilitychange'));
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
        document.dispatchEvent(new window.Event('visibilitychange'));
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(locks.filter((entry) => entry === 'request').length >= 3, true);

        document.querySelector('[data-testid="back-top"]').click();
        await Promise.resolve();
        assert.match(document.querySelector('h1').textContent, /Recipes/);
        assert.ok(locks.includes('release'));
    } finally {
        Date.now = realNow;
    }
});
