import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { loadApp, memoryStorage } from './load-app.mjs';

test('utensil cleanup across recipes follows its last use and respects Undo', async () => {
    const storage = memoryStorage();
    const { document, window } = await loadApp(storage);
    const app = await import('../src/file.js');
    const el = (id) => document.querySelector(`[data-testid="${id}"]`);
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    const source = readFileSync(new URL('../src/file.js', import.meta.url), 'utf8');
    const ids = [...new Set([...source.matchAll(/createRecipe\(\s*'([^']+)'/g)].map((m) => m[1]))];
    assert.ok(ids.length > 10);

    const id = 'ing-black-lentils-induction';
    el(`recipe-${id}`).click();
    el('start-cooking').click();
    const panels = () => [...document.querySelectorAll('#app .cook-section .panel[id^="step-"]')];
    const panel = (prefix) => panels().find((p) => !p.classList.contains('container-step') && p.textContent.trim().startsWith(prefix));
    const section = (p) => p.closest('.cook-section')?.getAttribute('data-testid');

    assert.equal(document.getElementById('cook-wash'), null);
    let clean = panel('Rinse pot');
    assert.ok(clean);
    assert.equal(section(clean), 'cook-section-future');
    assert.equal(panels().filter((p) => p.textContent.trim() === 'Clean and put away pot').length, 0);

    window.setTimeout = (fn, ms) => {
        if (!ms) fn();
        return 1;
    };
    const finishAvailable = (p) => {
        p.click();
        if (p.classList.contains('timer')) {
            for (let k = 0; k < 3; k++) p.click();
        }
    };
    for (let n = 0; n < 40; n++) {
        if (document.getElementById(panel('Strain ')?.id)?.classList.contains('completed')) break;
        const p = [...el('cook-section-next').querySelectorAll('.panel[id^="step-"]')].find((p) =>
            !p.hidden && !p.matches('.container-step, .completed, .skipped') && !p.textContent.startsWith('Clean and put away'));
        assert.ok(p, 'An available step should lead to straining');
        finishAvailable(p);
        await settle();
    }
    const strainId = panel('Strain ').id;
    const assertBlocked = () => {
        for (const name of ['Rinse pot', 'Clean and put away strainer']) {
            assert.equal(section(panel(name)), 'cook-section-future');
        }
    };
    assertBlocked();
    const coolId = panel('Let lentils cool').id;
    document.getElementById(coolId).click();
    assertBlocked();
    // Undo while another timer is running preserves that timer.
    const other = [...el('cook-section-next').querySelectorAll('.panel[id^="step-"]')]
        .find((p) => !p.hidden && !p.matches('.container-step, .completed, .skipped, .cook-feedback'));
    if (other) {
        other.click();
        el('cook-undo').click();
        assert.ok(document.getElementById(coolId).classList.contains('timer'));
    }
    let cool = document.getElementById(coolId);
    for (let k = 0; k < 3; k++) cool.click();
    assert.equal(cool.classList.contains('skipped'), true);
    clean = panel('Rinse pot');
    assert.equal(section(clean), 'cook-section-next');
    assert.equal(section(panel('Clean and put away strainer')), 'cook-section-next');
    assert.equal(document.querySelectorAll('.cook-cleanup-area, #cook-wash').length, 0);

    el('cook-undo').click();
    cool = document.getElementById(coolId);
    assert.equal(cool.classList.contains('timer'), true);
    assertBlocked();
    for (let k = 0; k < 3; k++) cool.click();
    clean = panel('Rinse pot');
    clean.click();
    assert.equal(clean.hidden, true);

    // Unchecking an earlier prerequisite also clears cleanup that depended on it.
    document.getElementById(strainId).click();
    await settle();
    clean = panel('Rinse pot');
    assert.equal(section(clean), 'cook-section-future');
    assert.equal(clean.hidden, false);
    assert.equal(clean.classList.contains('completed'), false);
    document.getElementById(strainId).click();
    clean.click();
    el('cook-undo').click();
    assert.equal(section(panel('Rinse pot')), 'cook-section-next');
    el('cook-undo').click();
    assert.equal(section(panel('Rinse pot')), 'cook-section-future');

    // Every recipe renders its cleanup in the three ordinary sections.
    let checked = 0;
    for (const recipeId of ids) {
        el('back-top').click();
        el('clear-selection')?.click();
        const recipe = app.recipeById(recipeId);
        assert.ok(recipe, recipeId);
        // A visible toggle makes hidden recipes selectable.
        if (!document.querySelector(`[data-testid="recipe-${recipeId}"]`)) {
            const toggle = document.querySelector('.show-hidden-toggle');
            if (toggle && !toggle.classList.contains('active')) {
                if (!document.querySelector('[data-show]')) toggle.click();
            }
        }
        const button = document.querySelector(`[data-testid="recipe-${recipeId}"]`);
        if (!button) continue;
        button.click();
        el('start-cooking').click();
        checked++;
        assert.equal(document.getElementById('cook-wash'), null);
        assert.deepEqual([...document.querySelectorAll('.cook-section > h2')].map((h) => h.textContent.replace(/ \(\d+\)$/, '')),
            ['Next steps', 'Timers', 'Future steps', 'Completed']);
        for (const p of panels().filter((p) => /^(Clean and put away|Rinse pot and wipe dry)/.test(p.textContent.trim()))) {
            assert.ok(section(p), `${recipeId}: ${p.textContent}`);
            assert.equal(section(p), 'cook-section-future', `${recipeId}: ${p.textContent}`);
        }
    }
    assert.equal(checked, ids.length, `Checked ${checked} recipes`);
});
