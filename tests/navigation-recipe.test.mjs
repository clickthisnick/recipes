import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('a ?recipe= link still opens cooking and keeps the recipe query', async () => {
    const { document, window } = await loadApp(memoryStorage(), { search: '?recipe=scrambled-eggs' });
    assert.equal(document.querySelector('#app h1'), null);
    assert.equal(document.title, 'Cooking | Recipes');
    assert.equal(window.location.search, '?recipe=scrambled-eggs');
    assert.equal(window.location.hash, '#cooking');
});
