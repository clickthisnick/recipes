import assert from 'node:assert/strict';
import test from 'node:test';
import {
    TRACKER_LOGS_KEY,
    TRACKER_SELECTION_KEY,
    localIsoDate,
    parseTrackerItemsSearch,
} from '../src/site-logic.js';
import { loadApp, memoryStorage } from './load-app.mjs';

function itemNames(document) {
    return [...document.querySelectorAll('.nutrition-item-row .nutrition-item-name')].map((cell) => cell.textContent);
}

test('nutrition Replace keeps only the URL items, including when recipes were already selected', async () => {
    const today = localIsoDate();
    const storage = memoryStorage({
        [TRACKER_LOGS_KEY]: JSON.stringify({ [today]: { 'product:almond': 2 } }),
        [TRACKER_SELECTION_KEY]: JSON.stringify({ 'product:almond': 2 }),
        'recipe-app-state': JSON.stringify({
            selectedRecipeIds: ['scrambled-eggs'],
            nutritionServings: { 'scrambled-eggs': 2 },
            screen: 'nutrition',
        }),
    });
    const { document, window } = await loadApp(storage, {
        search: '?items=product:grapefruit:0*3',
        hash: '#nutrition',
    });

    assert.ok(document.querySelector('[data-testid="tracker-url-choice"]'));
    assert.deepEqual(itemNames(document), [
        'Scrambled Eggs (NuWave, Stainless Steel)',
        'Almonds (1 handful)',
    ]);

    document.querySelector('[data-testid="tracker-url-replace"]').click();

    assert.equal(document.querySelector('[data-testid="tracker-url-choice"]'), null);
    assert.deepEqual(itemNames(document), ['Organic Red Grapefruit Pink (1 unit)']);
    assert.equal(document.querySelector('[data-testid="tracker-qty-product:grapefruit:0"]').textContent, '×3');
    assert.equal(document.querySelector('[data-testid="nutrition-row-scrambled-eggs"]'), null);
    assert.equal(document.querySelector('[data-testid="nutrition-row-product:almond"]'), null);
    assert.deepEqual(JSON.parse(storage.data[TRACKER_SELECTION_KEY]), { 'product:grapefruit:0': 3 });
    assert.deepEqual(JSON.parse(storage.data['recipe-app-state']).selectedRecipeIds, []);
    assert.deepEqual(parseTrackerItemsSearch(window.location.search).selected, { 'product:grapefruit:0': 3 });
});
