import assert from 'node:assert/strict';
import test from 'node:test';
import { localIsoDate } from '../src/site-logic.js';
import { loadApp, memoryStorage } from './load-app.mjs';

test('the nutrition page opens on today even if a past tracker day was saved', async () => {
    const today = localIsoDate();
    const yesterdayDate = new Date();
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterday = localIsoDate(yesterdayDate);
    assert.notEqual(yesterday, today);
    const storage = memoryStorage({
        'nutrition-tracker-day': yesterday,
        'nutrition-tracker-logs': JSON.stringify({
            [yesterday]: { 'product:almond': 1 },
            [today]: { 'product:grapefruit:0': 1 },
        }),
        'recipe-app-state': JSON.stringify({ selectedRecipeIds: [], screen: 'nutrition' }),
    });
    const { document } = await loadApp(storage);
    assert.match(document.querySelector('h1').textContent, /Nutrition/);
    const table = document.querySelector('[data-testid="nutrition-main-table"]');
    assert.ok(table);
    assert.match(table.textContent, /Grapefruit/);
    assert.equal(table.textContent.includes('Almonds'), false);
    assert.equal(document.querySelector('[data-testid="tracker-day-input"]'), null);
});
