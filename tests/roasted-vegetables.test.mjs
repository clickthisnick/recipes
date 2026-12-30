import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('roasted vegetables follow preheat, roast, rest, and sheet pan cleanup', async () => {
    const { document, window } = await loadApp(memoryStorage({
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
    assert.deepEqual(spread.equipment, ['bowl', 'sheet pan']);

    window.setTimeout = (fn, ms) => {
        if (!ms) fn();
        return 1;
    };
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    const panels = () => [...document.querySelectorAll('#app .cook-section .panel[id^="step-"]')];
    const section = (panel) => panel.closest('.cook-section')?.getAttribute('data-testid');
    const panel = (prefix) => panels().find((p) => !p.classList.contains('container-step') && p.textContent.trim().startsWith(prefix));
    const bowlCleanup = () => panel('Clean and put away mixing bowl');
    const clickOpen = async (prefix) => {
        const step = panel(prefix);
        assert.ok(step, prefix);
        assert.equal(step.classList.contains('step-locked'), false, prefix);
        step.click();
        if (step.classList.contains('timer')) {
            for (let n = 0; n < 3; n++) step.click();
        }
        await settle();
    };

    assert.equal(section(bowlCleanup()), 'cook-section-future');
    await clickOpen('Preheat oven');
    await clickOpen('Place sheet pan');
    for (const child of ['1 pound Carrots', '8 ounces Baby', '1 Yellow Onion', '1 tbsp Extra', '1 tsp Sea', '2 tsp Rosemary', '2 tsp Thyme']) {
        await clickOpen(child);
    }
    await clickOpen('Mix bowl');
    assert.equal(section(panel('Carefully spread')), 'cook-section-next');
    assert.equal(section(bowlCleanup()), 'cook-section-future');
    assert.equal(bowlCleanup().classList.contains('step-locked'), true);

    await clickOpen('Carefully spread');
    assert.equal(section(bowlCleanup()), 'cook-section-next');
    assert.equal(bowlCleanup().classList.contains('step-locked'), false);

    document.querySelector('[data-testid="cook-undo"]').click();
    await settle();
    assert.equal(section(panel('Carefully spread')), 'cook-section-next');
    assert.equal(section(bowlCleanup()), 'cook-section-future');
    assert.equal(bowlCleanup().classList.contains('step-locked'), true);
    assert.equal(section(panel('Clean and put away the sheet pan')), 'cook-section-future');
});
