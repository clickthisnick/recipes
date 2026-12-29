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
    for (let n = 0; n < 40; n++) {
        if (document.querySelector('[data-testid="cook-section-next"]')?.contains(clean)) break;
        const p = [...el('cook-section-next').querySelectorAll('.panel[id^="step-"]')].find((p) =>
            !p.hidden && !p.matches('.container-step, .completed, .skipped') && !p.textContent.startsWith('Clean and put away'));
        assert.ok(p, 'An available step should lead to cleaning the pot');
        p.click();
        if (p.classList.contains('timer')) {
            for (let k = 0; k < 3; k++) p.click();
        }
        await settle();
    }
    assert.equal(section(clean), 'cook-section-next');
    assert.equal(document.querySelectorAll('.cook-cleanup-area, #cook-wash').length, 0);

    el('cook-undo').click();
    clean = panel('Rinse pot');
    assert.equal(section(clean), 'cook-section-future');

    let strain = panel('Strain ');
    if (strain.classList.contains('timer') || !strain.textContent.startsWith('Strain ')) {
        throw new Error('Expected straining to be restored');
    }
    strain.click();
    await settle();
    assert.equal(section(clean), 'cook-section-next');
    clean.click();
    assert.equal(clean.hidden, true);

    // Unchecking the prerequisite also clears a cleanup step that depended on it.
    strain.click();
    await settle();
    clean = panel('Rinse pot');
    strain = panel('Strain ');
    assert.equal(section(clean), 'cook-section-future');
    assert.equal(clean.hidden, false);
    assert.equal(clean.classList.contains('completed'), false);
    strain.click();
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
        assert.deepEqual([...document.querySelectorAll('.cook-section > h2')].map((h) => h.textContent),
            ['Next steps', 'Timers', 'Future steps']);
        for (const p of panels().filter((p) => /^(Clean and put away|Rinse pot and wipe dry)/.test(p.textContent.trim()))) {
            assert.ok(section(p), `${recipeId}: ${p.textContent}`);
            assert.equal(section(p), 'cook-section-future', `${recipeId}: ${p.textContent}`);
        }
    }
    assert.equal(checked, ids.length, `Checked ${checked} recipes`);
});
