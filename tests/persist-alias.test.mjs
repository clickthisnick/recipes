import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('the old nuwave smoothie id restores as two Blueprint Smoothie servings', async () => {
    const storage = memoryStorage({
        'recipe-app-state': JSON.stringify({
            selectedRecipeIds: ['blueprint-smoothie-nuwave'],
            nutritionServings: { 'blueprint-smoothie': 0.5 },
            screen: 'cooking',
        }),
    });
    const { document } = await loadApp(storage);
    assert.match(document.body.textContent, /840 g Macadamia Nut Milk \(= 3½ cups\)/);
    assert.equal(document.querySelector('[data-testid="cook-servings-blueprint-smoothie"]').textContent, '×2');
});
