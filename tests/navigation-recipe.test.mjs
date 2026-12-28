import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('a ?recipe= link still opens cooking and keeps the recipe query', async () => {
    const { document, window } = await loadApp(memoryStorage(), { search: '?recipe=scrambled-eggs' });
    assert.match(document.querySelector('h1').textContent, /Cooking/);
    assert.equal(window.location.search, '?recipe=scrambled-eggs');
    assert.equal(window.location.hash, '#cooking');
});
