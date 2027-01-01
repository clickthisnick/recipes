import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

function totalCalories(document) {
    return Number(document.querySelector('[data-testid="nutrition-total-row"]').querySelector('td').textContent);
}

function fillSearch(document, window, value) {
    const search = document.querySelector('#nutrition-recipe-search');
    search.value = value;
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
}

test('nutrition stepper moves by 1×, shows trash at ×1, minus at ×2+, and trash removes the row', async () => {
    const { document, window } = await loadApp(memoryStorage());
    document.querySelector('[data-testid="open-nutrition"]').click();
    fillSearch(document, window, 'Scrambled');
    document.querySelector('[data-testid="nutrition-add-recipe-scrambled-eggs"]').click();

    const servings = () => document.querySelector('[data-testid="nutrition-servings-scrambled-eggs"]').textContent;
    const left = () => document.querySelector('[data-testid="nutrition-remove-scrambled-eggs"]');
    assert.equal(servings(), '×1');
    assert.equal(left().textContent.trim(), '');
    assert.ok(left().querySelector('svg'));
    assert.equal(left().getAttribute('aria-label'), 'Remove Scrambled Eggs (NuWave, Stainless Steel)');
    assert.equal(document.querySelector('[data-testid="nutrition-drop-scrambled-eggs"]'), null);
    assert.equal([...document.querySelectorAll('button')].some((button) => button.textContent.trim() === 'Remove'), false);

    const one = totalCalories(document);
    assert.ok(one > 0);
    document.querySelector('[data-testid="nutrition-add-scrambled-eggs"]').click();
    assert.equal(servings(), '×2');
    assert.equal(left().textContent.includes('−'), true);
    assert.equal(left().querySelector('svg'), null);
    const two = totalCalories(document);
    assert.ok(two > one);

    document.querySelector('[data-testid="nutrition-add-scrambled-eggs"]').click();
    assert.equal(servings(), '×3');
    assert.ok(totalCalories(document) > two);

    document.querySelector('[data-testid="nutrition-remove-scrambled-eggs"]').click();
    assert.equal(servings(), '×2');
    document.querySelector('[data-testid="nutrition-remove-scrambled-eggs"]').click();
    assert.equal(servings(), '×1');
    assert.ok(left().querySelector('svg'));

    left().click();
    assert.equal(document.querySelector('[data-testid="nutrition-row-scrambled-eggs"]'), null);
    assert.equal(totalCalories(document), 0);

    fillSearch(document, window, 'almond');
    document.querySelector('[data-testid="tracker-add-product:almond"]').click();

    const qty = () => document.querySelector('[data-testid="tracker-qty-product:almond"]').textContent;
    const almondLeft = () => document.querySelector('[data-testid="tracker-minus-product:almond"]');
    assert.equal(qty(), '×1');
    assert.ok(almondLeft().querySelector('svg'));
    const almondName = document.querySelector('[data-testid="nutrition-row-product:almond"] .nutrition-item-name').textContent;
    assert.equal(almondLeft().getAttribute('aria-label'), `Remove ${almondName}`);
    assert.equal(document.querySelector('[data-testid="tracker-remove-product:almond"]'), null);

    const almondOne = totalCalories(document);
    document.querySelector('[data-testid="tracker-plus-product:almond"]').click();
    assert.equal(qty(), '×2');
    assert.equal(almondLeft().textContent.includes('−'), true);
    assert.ok(totalCalories(document) > almondOne);

    almondLeft().click();
    assert.equal(qty(), '×1');
    assert.ok(almondLeft().querySelector('svg'));
    almondLeft().click();
    assert.equal(document.querySelector('[data-testid="nutrition-row-product:almond"]'), null);
    assert.equal(totalCalories(document), 0);
});
