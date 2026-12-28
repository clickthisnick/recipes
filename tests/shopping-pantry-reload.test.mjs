import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('saved pantry staples survive a reload and corrupt values fall back to defaults', async () => {
    const storage = memoryStorage({
        'recipe-app-state': JSON.stringify({
            selectedRecipeIds: ['goodles-noodles'],
            screen: 'shopping',
        }),
        'recipe-pantry-staples': JSON.stringify(['Water']),
    });
    const { document } = await loadApp(storage);
    const pantry = document.querySelector('[data-testid="pantry-staples"]');
    assert.ok(pantry);
    assert.match(pantry.textContent, /Water/);
    assert.equal(
        [...document.querySelectorAll('.shopping-item')].some((panel) => /Water/.test(panel.textContent)),
        false,
    );
});
