import assert from 'node:assert/strict';
import test from 'node:test';
import {
    TRACKER_LOGS_KEY,
    TRACKER_SELECTION_KEY,
    localIsoDate,
    parseTrackerItemsSearch,
    resolveTrackerLoad,
} from '../src/site-logic.js';
import { loadApp, memoryStorage } from './load-app.mjs';

test('nutrition Merge writes the combined foods back into ?items=', async () => {
    const today = localIsoDate();
    const storage = memoryStorage({
        [TRACKER_LOGS_KEY]: JSON.stringify({ [today]: { 'product:almond': 1 } }),
        [TRACKER_SELECTION_KEY]: JSON.stringify({ 'product:almond': 1 }),
    });
    const { document, window } = await loadApp(storage, {
        search: '?items=product:grapefruit:0',
        hash: '#nutrition',
    });

    document.querySelector('[data-testid="tracker-url-merge"]').click();
    assert.equal(document.querySelector('[data-testid="tracker-url-choice"]'), null);
    assert.deepEqual(
        [...document.querySelectorAll('.nutrition-item-row .nutrition-item-name')].map((cell) => cell.textContent).sort(),
        ['Almonds (1 handful)', 'Organic Red Grapefruit Pink (1 unit)'],
    );
    assert.deepEqual(parseTrackerItemsSearch(window.location.search).selected, {
        'product:almond': 1,
        'product:grapefruit:0': 1,
    });

    const { trackerFoods } = await import('../src/file.js');
    const reloaded = resolveTrackerLoad({
        search: window.location.search,
        storage,
        foods: trackerFoods(),
        day: today,
    });
    assert.equal(reloaded.pendingUrl, null);
    assert.deepEqual(reloaded.selected, { 'product:almond': 1, 'product:grapefruit:0': 1 });
});
