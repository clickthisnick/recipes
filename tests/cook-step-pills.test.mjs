import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('no recipe renders ingredient or equipment pills on Cook-mode steps', async () => {
    const { document } = await loadApp(memoryStorage());
    const app = await import('../src/file.js');
    const source = fs.readFileSync(new URL('../src/file.js', import.meta.url), 'utf8');
    const ids = [...new Set([...source.matchAll(/createRecipe\(\s*'([^']+)'/g)].map((match) => match[1]))];
    assert.ok(ids.length >= 30);

    const assertNoPills = (id) => {
        const steps = [...document.querySelectorAll('#app .panel[id^="step-"]')].filter(
            (panel) => !panel.classList.contains('sound-check-btn') && !panel.classList.contains('container-step'),
        );
        assert.ok(steps.length > 0, `${id} should render cook steps`);
        assert.equal(document.querySelectorAll('.step-ings, .step-ing-pill, .step-ing-more').length, 0, id);
    };
    const click = (id) => {
        const el = document.querySelector(`[data-testid="${id}"]`);
        assert.ok(el, id);
        el.click();
    };

    for (const id of ids) {
        const toggle = document.querySelector('.show-hidden-toggle');
        if (toggle?.textContent === 'Show hidden recipes') toggle.click();
        click(`recipe-${id}`);
        click('start-cooking');
        assertNoPills(id);

        const add = document.querySelector(`[data-testid="cook-add-${id}"]`);
        if (add && add.getAttribute('aria-disabled') !== 'true') {
            add.click();
            assertNoPills(id);
        }
        const remove = document.querySelector(`[data-testid="cook-remove-${id}"]`);
        if (remove && !remove.classList.contains('nutrition-trash-btn')) {
            remove.click();
            assertNoPills(id);
        }

        click('back-top');
        document.querySelector('[data-testid="clear-selection"]')?.click();
    }

    const lentils = app.recipeById('ing-black-lentils-induction');
    for (const scale of [1, 3]) {
        const cook = [...app.walkSteps(lentils.stepsByScale[scale])].find((step) => step.text === 'Cook lentils');
        assert.ok(cook);
        assert.deepEqual(cook.ingredients.map((ing) => ing.name), ['Black Lentils', 'Water']);
        assert.deepEqual(cook.equipment, ['pot']);
    }
    click('recipe-ing-black-lentils-induction');
    click('start-cooking');
    const cookPanel = [...document.querySelectorAll('#app .panel')].find((panel) =>
        panel.textContent.startsWith('Cook lentils'),
    );
    assert.ok(cookPanel.classList.contains('step-locked'), 'Cooking still waits for earlier lentil steps');

    click('back-top');
    document.querySelector('[data-testid="clear-selection"]')?.click();
    click('recipe-nuwave-chicken-thighs');
    click('start-cooking');
    assertNoPills('nuwave-chicken-thighs');
    assert.match(document.getElementById('app').textContent, /Spray 1 spray Avocado Oil on Nuwave pan/);
});
