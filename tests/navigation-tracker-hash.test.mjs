import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('#tracker still opens the nutrition screen', async () => {
    const { document, window } = await loadApp(memoryStorage(), { hash: '#tracker' });
    assert.match(document.querySelector('h1').textContent, /Nutrition/);
    assert.equal(window.location.hash, '#tracker');
});
