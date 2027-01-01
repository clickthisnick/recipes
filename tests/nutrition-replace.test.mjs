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

function itemNames(document) {
    return [...document.querySelectorAll('.nutrition-item-row .nutrition-item-name')].map((cell) => cell.textContent);
}

function fillSearch(document, window, value) {
    const search = document.querySelector('#nutrition-recipe-search');
    search.value = value;
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
}

test('nutrition Replace swaps the log and replaceState keeps ?items= aligned', async () => {
    const today = localIsoDate();
    const storage = memoryStorage({
        [TRACKER_LOGS_KEY]: JSON.stringify({ [today]: { 'product:almond': 1 } }),
        [TRACKER_SELECTION_KEY]: JSON.stringify({ 'product:almond': 1 }),
    });
    const { document, window } = await loadApp(storage, {
        search: '?items=product:grapefruit:0',
        hash: '#nutrition',
    });

    assert.match(document.querySelector('h1').textContent, /Nutrition/);
    assert.ok(document.querySelector('[data-testid="tracker-url-choice"]'));
    assert.deepEqual(itemNames(document), ['Almonds (1 handful)']);
    assert.deepEqual(parseTrackerItemsSearch(window.location.search).selected, { 'product:grapefruit:0': 1 });

    document.querySelector('[data-testid="tracker-url-replace"]').click();

    assert.equal(document.querySelector('[data-testid="tracker-url-choice"]'), null);
    assert.deepEqual(itemNames(document), ['Organic Red Grapefruit Pink (1 unit)']);
    assert.deepEqual(JSON.parse(storage.data[TRACKER_SELECTION_KEY]), { 'product:grapefruit:0': 1 });
    assert.deepEqual(parseTrackerItemsSearch(window.location.search).selected, { 'product:grapefruit:0': 1 });
    assert.equal(window.location.hash, '#nutrition');

    fillSearch(document, window, 'almond');
    document.querySelector('[data-testid="tracker-add-product:almond"]').click();
    assert.deepEqual(itemNames(document).sort(), [
        'Almonds (1 handful)',
        'Organic Red Grapefruit Pink (1 unit)',
    ]);

    const urlItems = parseTrackerItemsSearch(window.location.search).selected;
    assert.deepEqual(urlItems, { 'product:almond': 1, 'product:grapefruit:0': 1 });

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
