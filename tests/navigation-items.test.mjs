import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('?items= still opens nutrition and keeps the items query', async () => {
    const { document, window } = await loadApp(memoryStorage(), {
        search: '?items=raspberry_bar',
    });
    assert.match(document.querySelector('h1').textContent, /Nutrition/);
    assert.equal(window.location.search, '?items=product:macadamiaBar:0');
    assert.equal(window.location.hash, '#nutrition');
});
