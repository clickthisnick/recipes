import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

const { document } = await loadApp(memoryStorage());

function startOver() {
    document.querySelector('[data-testid="back-top"]')?.click();
    document.querySelector('[data-testid="clear-selection"]')?.click();
}

function openSmoothie(servings = 1) {
    startOver();
    for (let n = 0; n < servings; n++) {
        document.querySelector('[data-testid="recipe-blueprint-smoothie"]').click();
    }
    document.querySelector('[data-testid="start-cooking"]').click();
}

function titleRow() {
    return document.querySelector('.recipe-title-row[data-recipe-id="blueprint-smoothie"]');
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

test('scalable cooking shows the serving stepper before any step is clicked', () => {
    openSmoothie();
    const row = titleRow();
    assert.ok(row);
    assert.equal(document.querySelector('[data-testid="cook-servings-blueprint-smoothie"]').textContent, '×1');
    assert.ok(row.querySelector('[data-testid="cook-remove-blueprint-smoothie"]'));
    assert.ok(row.querySelector('[data-testid="cook-add-blueprint-smoothie"]'));
    assert.equal(row.querySelector('.cook-scale-badge'), null);
});

test('completing a cook step hides the stepper and keeps a static ×2 badge when scaled', () => {
    openSmoothie();
    document.querySelector('[data-testid="cook-add-blueprint-smoothie"]').click();
    assert.equal(document.querySelector('[data-testid="cook-servings-blueprint-smoothie"]').textContent, '×2');

    const step = firstOpenStep();
    assert.ok(step, 'Blueprint Smoothie should show a cook step');
    step.click();

    const row = titleRow();
    assert.equal(row.querySelector('[data-testid="cook-remove-blueprint-smoothie"]'), null);
    assert.equal(row.querySelector('[data-testid="cook-add-blueprint-smoothie"]'), null);
    assert.equal(row.querySelector('.nutrition-serving-controls'), null);
    const badge = row.querySelector('.cook-scale-badge');
    assert.ok(badge);
    assert.equal(badge.textContent, '×2');
    assert.equal(badge.tagName, 'SPAN');
    assert.equal(document.querySelector('[data-testid="cook-servings-blueprint-smoothie"]').textContent, '×2');
});

test('completing a cook step at ×1 hides the stepper and shows no extra title badge', () => {
    openSmoothie();
    firstOpenStep().click();
    const row = titleRow();
    assert.equal(row.querySelector('.nutrition-serving-controls'), null);
    assert.equal(row.querySelector('.cook-scale-badge'), null);
    assert.equal(document.querySelector('[data-testid="cook-servings-blueprint-smoothie"]'), null);
    assert.equal(row.querySelector('[data-testid="cook-add-blueprint-smoothie"]'), null);
});

test('Undo back to zero completed steps restores the serving stepper', () => {
    openSmoothie();
    document.querySelector('[data-testid="cook-add-blueprint-smoothie"]').click();
    firstOpenStep().click();
    assert.equal(titleRow().querySelector('.nutrition-serving-controls'), null);

    document.querySelector('[data-testid="cook-undo"]').click();
    const row = titleRow();
    assert.ok(row.querySelector('[data-testid="cook-remove-blueprint-smoothie"]'));
    assert.ok(row.querySelector('[data-testid="cook-add-blueprint-smoothie"]'));
    assert.equal(document.querySelector('[data-testid="cook-servings-blueprint-smoothie"]').textContent, '×2');
    assert.equal(row.querySelector('.cook-scale-badge'), null);
});

test('clicking a child step in a group hides the serving stepper', () => {
    openSmoothie();
    const group = [...document.querySelectorAll('.container-step')].find((panel) =>
        /Add to bullet mixer/i.test(panel.querySelector('.container-header')?.textContent ?? ''),
    );
    assert.ok(group, 'ADD TO BULLET MIXER group should render');
    const child = [...group.querySelectorAll('.container-children .panel')].find(
        (panel) => !panel.classList.contains('step-locked'),
    );
    assert.ok(child);
    child.click();
    assert.equal(titleRow().querySelector('.nutrition-serving-controls'), null);
    assert.equal(titleRow().querySelector('[data-testid="cook-add-blueprint-smoothie"]'), null);
});
