import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('corrupt pantry staple storage falls back to water as a default staple', async () => {
    const storage = memoryStorage({
        'recipe-app-state': JSON.stringify({
            selectedRecipeIds: ['goodles-noodles'],
            screen: 'shopping',
        }),
        'recipe-pantry-staples': '{nope',
    });
    const { document } = await loadApp(storage);
    assert.match(document.querySelector('[data-testid="pantry-staples"]').textContent, /Water/);
});
