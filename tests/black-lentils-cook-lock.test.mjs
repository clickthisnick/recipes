import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

const { document } = await loadApp(memoryStorage());

function titleRow() {
    return document.querySelector('.recipe-title-row[data-recipe-id="ing-black-lentils-induction"]');
}

function firstOpenStep() {
    return [...document.querySelectorAll('#app .panel[id^="step-"]')].find(
        (panel) =>
            !panel.classList.contains('sound-check-btn') &&
            !panel.classList.contains('step-locked') &&
            !panel.hidden &&
            !panel.classList.contains('container-step'),
    );
}

test('Black Lentils at default 3× hides the cook stepper after a step starts and keeps ×3', () => {
    document.querySelector('[data-testid="recipe-ing-black-lentils-induction"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    assert.equal(document.querySelector('[data-testid="cook-servings-ing-black-lentils-induction"]').textContent, '×3');
    assert.ok(titleRow().querySelector('[data-testid="cook-remove-ing-black-lentils-induction"]'));
    assert.equal(document.querySelector('[data-testid="cook-add-ing-black-lentils-induction"]').getAttribute('aria-disabled'), 'true');

    const step = firstOpenStep();
    assert.ok(step, 'Black Lentils should show a cook step');
    step.click();

    const row = titleRow();
    assert.equal(row.querySelector('.nutrition-serving-controls'), null);
    assert.equal(row.querySelector('[data-testid="cook-remove-ing-black-lentils-induction"]'), null);
    assert.equal(row.querySelector('[data-testid="cook-add-ing-black-lentils-induction"]'), null);
    const badge = row.querySelector('.cook-scale-badge');
    assert.ok(badge);
    assert.equal(badge.textContent, '×3');
    assert.equal(badge.tagName, 'SPAN');
    assert.equal(document.querySelector('[data-testid="cook-servings-ing-black-lentils-induction"]').textContent, '×3');
});

test('Black Lentils scaled down to 1× explicitly shows ×1 on Select and in Cook mode', () => {
    const click = (id) => document.querySelector(`[data-testid="${id}"]`).click();
    const id = 'ing-black-lentils-induction';
    click('back-top');
    document.querySelector('[data-testid="clear-selection"]')?.click();

    click(`recipe-${id}`);
    click(`remove-serving-${id}`);
    assert.equal(document.querySelector(`[data-testid="recipe-${id}"] .count-badge`)?.textContent, '×1');
    click('start-cooking');
    assert.equal(titleRow().querySelector('.nutrition-serving-count')?.textContent, '×1');
    click(`cook-add-${id}`);
    assert.equal(titleRow().querySelector('.nutrition-serving-count')?.textContent, '×3');
    click(`cook-remove-${id}`);
    assert.equal(titleRow().querySelector('.nutrition-serving-count')?.textContent, '×1');

    firstOpenStep().click();
    let row = titleRow();
    assert.equal(row.querySelector('.nutrition-serving-controls'), null);
    assert.equal(row.querySelector('.cook-scale-badge')?.textContent, '×1');

    click('cook-undo');
    assert.equal(titleRow().querySelector('.nutrition-serving-count')?.textContent, '×1');
    assert.equal(titleRow().querySelector('.cook-scale-badge'), null);

    click('back-top');
    document.querySelector('[data-testid="clear-selection"]')?.click();
    assert.equal(document.querySelector(`[data-testid="recipe-${id}"] .count-badge`), null);

    click('recipe-blueprint-smoothie');
    assert.equal(document.querySelector('[data-testid="recipe-blueprint-smoothie"] .count-badge'), null);
    click('start-cooking');
    assert.equal(document.querySelector('[data-testid="cook-servings-blueprint-smoothie"]').textContent, '×1');
    firstOpenStep().click();
    row = document.querySelector('.recipe-title-row[data-recipe-id="blueprint-smoothie"]');
    assert.equal(row.querySelector('.cook-scale-badge'), null);
});
