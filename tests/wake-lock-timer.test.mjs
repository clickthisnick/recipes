import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('a running cooking timer keeps the wake lock after leaving Cook mode', async () => {
    const locks = [];
    const { document } = await loadApp(memoryStorage(), {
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
        },
    });

    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    const timer = [...document.querySelectorAll('.panel')].find(
        (panel) =>
            panel.querySelector('.timer-duration-badge') &&
            !panel.classList.contains('step-locked') &&
            !panel.classList.contains('sound-check-btn'),
    );
    assert.ok(timer);
    timer.click();
    await Promise.resolve();
    await Promise.resolve();
    const releasesBefore = locks.filter((entry) => entry === 'release').length;
    document.querySelector('[data-testid="back-top"]').click();
    await Promise.resolve();
    assert.match(document.querySelector('h1').textContent, /Recipes/);
    assert.equal(locks.filter((entry) => entry === 'release').length, releasesBefore);
});
