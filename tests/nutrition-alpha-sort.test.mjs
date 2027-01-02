import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

function fillSearch(document, window, value) {
    const search = document.querySelector('#nutrition-recipe-search');
    search.value = value;
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function names(document) {
    return [...document.querySelectorAll('.nutrition-main-table .nutrition-item-row .nutrition-item-name')].map((cell) => cell.textContent);
}

function sorted(list) {
    return [...list].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

test('Nutrition lists each section alphabetically, including ?items= foods and expanded ingredients', async () => {
    const { document, window } = await loadApp(memoryStorage(), {
        search: '?items=product:grapefruit:0*1,recipe:super-veggie*1,avocado_with_olives*1',
        hash: '#nutrition',
    });
    assert.match(document.querySelector('h1').textContent, /Nutrition/);
    const listed = names(document);
    assert.deepEqual(listed, [
        'Medium Avocado + 4 Kalamata Olives',
        'Super Veggie',
        listed.find((name) => /Grapefruit/i.test(name)),
    ]);
    assert.equal(document.querySelector('[data-testid="nutrition-toggle-recipe:super-veggie"]').getAttribute('aria-expanded'), 'false');
    assert.equal(document.querySelector('[data-testid^="nutrition-group-ing-super-veggie-"]'), null);
    assert.equal(document.querySelector('[data-testid="nutrition-advanced"]').open, false);
    assert.ok(document.querySelector('[data-testid="nutrition-total-row"]'));

    document.querySelector('[data-testid="nutrition-toggle-recipe:super-veggie"]').click();
    const ingredientNames = [...document.querySelectorAll('[data-testid^="nutrition-group-ing-super-veggie-"]')]
        .map((row) => row.getAttribute('data-testid').slice('nutrition-group-ing-super-veggie-'.length));
    assert.ok(ingredientNames.length > 1);
    assert.deepEqual(ingredientNames, sorted(ingredientNames));

    document.querySelector('[data-testid="nutrition-toggle-staple:avocado_with_olives"]').click();
    const stapleParts = [...document.querySelectorAll('[data-testid^="nutrition-group-ing-avocado_with_olives-"] .nutrition-group-ingredient-name')]
        .map((node) => node.textContent);
    assert.deepEqual(stapleParts, sorted(stapleParts));

    fillSearch(document, window, 'Blueprint');
    document.querySelector('[data-testid="nutrition-add-bundle-daily-blueprint"]').click();
    const afterBundle = names(document);
    const bundleIndex = afterBundle.findIndex((name) => name.includes('Daily Blueprint'));
    const recipeIndex = afterBundle.findIndex((name) => name.includes('Super Veggie'));
    assert.ok(bundleIndex !== -1 && recipeIndex !== -1 && bundleIndex < recipeIndex);
    assert.equal(document.querySelector('[data-testid="nutrition-row-blueprint-smoothie"]'), null);
    document.querySelector('[data-testid="nutrition-toggle-bundle:daily-blueprint"]').click();
    const nested = [...document.querySelectorAll('.nutrition-type-recipe .nutrition-item-name')]
        .map((cell) => cell.textContent)
        .filter((name) => name !== 'Super Veggie');
    assert.ok(nested.length > 1);
    assert.deepEqual(nested, sorted(nested));
});
