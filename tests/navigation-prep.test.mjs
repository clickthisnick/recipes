import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('opening #prep restores Prep when a recipe with prep steps is saved', async () => {
    const { document, window } = await loadApp(
        memoryStorage({
            'recipe-app-state': JSON.stringify({
                selectedRecipeIds: ['scrambled-eggs'],
                screen: 'select',
            }),
        }),
        { hash: '#prep' },
    );
    assert.match(document.querySelector('h1').textContent, /Prep/);
    assert.equal(window.location.hash, '#prep');
});
