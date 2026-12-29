import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('a stale saved 195g lentils id restores as the unified 3× batch', async () => {
    const { document } = await loadApp(memoryStorage({
        'recipe-app-state': JSON.stringify({
            selectedRecipeIds: ['ing-black-lentils-induction-195g'],
            screen: 'cooking',
        }),
    }));
    assert.equal(document.querySelector('[data-testid="cook-servings-ing-black-lentils-induction"]').textContent, '×3');
    assert.match(document.body.textContent, /Portion cooked lentils into thirds/);
});
