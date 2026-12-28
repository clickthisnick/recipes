import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('a cooking URL with no saved recipes falls back to Select', async () => {
    const { document, window } = await loadApp(memoryStorage(), { hash: '#cooking' });
    assert.match(document.querySelector('h1').textContent, /Recipes/);
    assert.equal(window.location.hash, '');
    assert.equal(window.history.state.screen, 'select');
});
