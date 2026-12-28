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

test('Black Lentils scaled to 1× before starting hides the stepper with no extra badge', () => {
    document.querySelector('[data-testid="back-top"]')?.click();
    document.querySelector('[data-testid="clear-selection"]')?.click();
    document.querySelector('[data-testid="recipe-ing-black-lentils-induction"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    document.querySelector('[data-testid="cook-remove-ing-black-lentils-induction"]').click();
    assert.equal(document.querySelector('[data-testid="cook-servings-ing-black-lentils-induction"]').textContent, '×1');

    firstOpenStep().click();
    const row = titleRow();
    assert.equal(row.querySelector('.nutrition-serving-controls'), null);
    assert.equal(row.querySelector('.cook-scale-badge'), null);
    assert.equal(document.querySelector('[data-testid="cook-servings-ing-black-lentils-induction"]'), null);
    assert.equal(row.querySelector('[data-testid="cook-add-ing-black-lentils-induction"]'), null);
});
