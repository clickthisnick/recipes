import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTrackerItemsSearch } from '../src/site-logic.js';
import { loadApp, memoryStorage } from './load-app.mjs';

test('a nutrition items link prompts when recipes are selected, and Replace drops those recipes', async () => {
    const storage = memoryStorage({
        'recipe-app-state': JSON.stringify({
            selectedRecipeIds: ['scrambled-eggs'],
            nutritionServings: { 'scrambled-eggs': 2 },
            screen: 'nutrition',
        }),
    });
    const { document, window } = await loadApp(storage, {
        search: '?items=product:grapefruit:0',
    });

    assert.match(document.querySelector('h1').textContent, /Nutrition/);
    assert.ok(document.querySelector('[data-testid="tracker-url-choice"]'));
    assert.deepEqual(
        [...document.querySelectorAll('.nutrition-item-row .nutrition-item-name')].map((cell) => cell.textContent),
        ['Scrambled Eggs (NuWave, Stainless Steel)'],
    );

    document.querySelector('[data-testid="tracker-url-replace"]').click();
    assert.deepEqual(
        [...document.querySelectorAll('.nutrition-item-row .nutrition-item-name')].map((cell) => cell.textContent),
        ['Organic Red Grapefruit Pink (1 unit)'],
    );
    assert.deepEqual(JSON.parse(storage.data['recipe-app-state']).selectedRecipeIds, []);
    assert.deepEqual(parseTrackerItemsSearch(window.location.search).selected, { 'product:grapefruit:0': 1 });
});
