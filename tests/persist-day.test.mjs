import assert from 'node:assert/strict';
import test from 'node:test';
import { localIsoDate } from '../src/site-logic.js';
import { loadApp, memoryStorage } from './load-app.mjs';

test('the nutrition tracker reopens on the saved past day', async () => {
    const today = localIsoDate();
    const yesterdayDate = new Date();
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterday = localIsoDate(yesterdayDate);
    assert.notEqual(yesterday, today);
    const storage = memoryStorage({
        'nutrition-tracker-day': yesterday,
        'nutrition-tracker-logs': JSON.stringify({ [yesterday]: { 'product:almond': 1 } }),
        'recipe-app-state': JSON.stringify({ selectedRecipeIds: [], screen: 'nutrition' }),
    });
    const { document } = await loadApp(storage);
    const input = document.querySelector('[data-testid="tracker-day-input"]');
    assert.ok(input);
    assert.equal(input.value, yesterday);
    assert.match(document.body.textContent, new RegExp(`Nutrition for ${yesterday}`));
});
