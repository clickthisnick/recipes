import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('roasted vegetables follow preheat, roast, rest, and sheet pan cleanup', async () => {
    const { document } = await loadApp(memoryStorage({
        'recipe-app-state': JSON.stringify({ selectedRecipeIds: ['steakhouse-roasted-vegetables'], screen: 'cooking' }),
    }));
    const { recipeById } = await import('../src/file.js');
    const steps = recipeById('steakhouse-roasted-vegetables').steps;
    const find = (text) => {
        const step = steps.find((s) => s.text.startsWith(text));
        assert.ok(step, text);
        return step;
    };
    const preheat = find('Preheat oven');
    const spread = find('Carefully spread');
    const first = find('Roast - do not move');
    const flip = find('Flip ');
    const second = find('Roast until');
    const rest = find('Rest vegetables');
    const clean = find('Clean and put away the sheet pan');
    assert.ok(first.waitForIds.includes(preheat.id));
    assert.ok(first.waitForIds.includes(spread.id));
    assert.ok(flip.waitForIds.includes(first.id));
    assert.ok(second.waitForIds.includes(flip.id));
    assert.ok(rest.waitForIds.includes(second.id));
    assert.ok(clean.waitForIds.includes(rest.id));
    assert.deepEqual(clean.equipment, ['sheet pan']);
    const cleanupTexts = [...document.querySelectorAll('#app .panel[id^="step-"]')]
        .map((p) => p.textContent.replace('⏳ waiting…', '')).filter((t) => t.startsWith('Clean and put away'));
    assert.deepEqual(cleanupTexts.sort(), ['Clean and put away mixing bowl', 'Clean and put away the sheet pan']);
});
