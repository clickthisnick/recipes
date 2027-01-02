import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

const css = fs.readFileSync(new URL('../src/app.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// Linkedom has no layout engine; resolve the shared simple class rules here.
// Browser E2E checks the actual rendered dimensions.
function dimensions(el) {
    const result = {};
    const properties = ['width', 'height', 'padding', 'border', 'font-size', 'box-sizing', 'flex'];
    for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selector = match[1].trim();
        if (selector.includes('@')) continue;
        let matches;
        try { matches = el.matches(selector); } catch { continue; }
        if (!matches) continue;
        for (const declaration of match[2].split(';')) {
            const index = declaration.indexOf(':');
            if (index < 0) continue;
            const key = declaration.slice(0, index).trim();
            if (properties.includes(key)) result[key] = declaration.slice(index + 1).trim();
        }
    }
    return result;
}

test('minus and trash buttons use identical dimensions everywhere they swap', async () => {
    const { document } = await loadApp(memoryStorage());
    const el = (id) => document.querySelector(`[data-testid="${id}"]`);
    const id = 'ing-black-lentils-induction';
    el(`recipe-${id}`).click();
    const selectMinus = dimensions(el(`remove-serving-${id}`));
    el(`remove-serving-${id}`).click();
    const selectTrash = dimensions(el(`remove-serving-${id}`));
    assert.equal(selectMinus.width, '52px');
    assert.equal(selectMinus.height, '52px');
    assert.deepEqual(selectTrash, selectMinus);

    el(`recipe-${id}`).click();
    el('start-cooking').click();
    const cookMinus = dimensions(el(`cook-remove-${id}`));
    el(`cook-remove-${id}`).click();
    assert.ok(el(`cook-remove-${id}`).querySelector('svg'));
    assert.equal(cookMinus.width, '44px');
    assert.equal(cookMinus.height, '44px');
    assert.deepEqual(dimensions(el(`cook-remove-${id}`)), cookMinus);

    el('back-top').click();
    el(`recipe-${id}`).click();
    el('open-nutrition').click();
    el(`nutrition-toggle-recipe:${id}`).click();
    const trash = dimensions(el(`nutrition-remove-${id}`));
    el(`nutrition-add-${id}`).click();
    assert.equal(el(`nutrition-remove-${id}`).querySelector('svg'), null);
    assert.deepEqual(dimensions(el(`nutrition-remove-${id}`)), trash);

    const toggle = () => document.querySelector('.nutrition-ingredient-toggle');
    const before = dimensions(toggle());
    toggle().click();
    assert.deepEqual(dimensions(toggle()), before);
});

test('other swapping controls reserve a consistent size', () => {
    const lastRules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    const declarations = (selector, property) => lastRules
        .filter((match) => match[1].trim() === selector)
        .map((match) => match[2])
        .join(';')
        .match(new RegExp(`(?:^|;)\\s*${property}:\\s*([^;]+)`))?.[1].trim();
    assert.equal(declarations('.show-hidden-toggle', 'width'), '210px');
    assert.equal(declarations('.cook-restart-btn', 'min-height'), '44px');
    assert.equal(declarations(':is(.info-step-caret, .prep-info-caret),\n.pantry-staples > summary::before', 'width'), '12px');
});

test('Cook mode uses one body font size for steps, notes, timers, and controls', () => {
    const selector = '#app.cook-screen,\n#app.cook-screen *:not(h1, h2),\n#app.cook-screen *::before,\n#app.cook-screen *::after';
    const index = css.lastIndexOf(selector);
    assert.ok(index >= 0, 'Cook-mode typography rule exists');
    const root = document.getElementById('app');
    assert.match(css.slice(index), /font-size:\s*18px/);
    const before = document.querySelector('.recipe-title-row');
    assert.equal(before, null);

    document.querySelector('[data-testid="back-top"]').click();
    document.querySelector('[data-testid="recipe-ing-black-lentils-induction"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    assert.equal(root.classList.contains('cook-screen'), true);
    for (const el of root.querySelectorAll('.panel, .container-header, .info-step-header, .info-step-note, .timer-duration-badge, .waiting-pill, button, .cook-time-badge')) {
        assert.equal(el.matches('#app.cook-screen *:not(h1, h2)'), true, el.outerHTML);
    }
    assert.equal(root.querySelector('h1'), null);

    document.querySelector('[data-testid="back-top"]').click();
    assert.equal(root.classList.contains('cook-screen'), false);
});
