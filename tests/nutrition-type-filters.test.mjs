import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

function fillSearch(document, window, value) {
    const search = document.querySelector('#nutrition-recipe-search');
    search.value = value;
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
}

test('nutrition labels bundles, recipes, and ingredients and filters them without dropping search', async () => {
    const { document, window } = await loadApp(memoryStorage(), { search: '?nfilter=recipes' });
    document.querySelector('[data-testid="open-nutrition"]').click();
    assert.equal(document.querySelector('[data-testid="nutrition-filter-recipes"]').getAttribute('aria-pressed'), 'true');

    fillSearch(document, window, 'Blueprint');
    const names = [...document.querySelectorAll('#nutrition-add-recipe-list .suggestion-name')].map((node) => node.textContent);
    assert.ok(names.length > 0);
    assert.equal(names.every((name) => name.includes('Recipe')), true);
    assert.equal(names.some((name) => name.includes('Bundle') || name.includes('Ingredient')), false);

    document.querySelector('[data-testid="nutrition-filter-bundles"]').click();
    assert.match(window.location.search, /nfilter=bundles/);
    fillSearch(document, window, 'Blueprint');
    const bundleNames = [...document.querySelectorAll('#nutrition-add-recipe-list .suggestion-name')].map((node) => node.textContent);
    assert.ok(bundleNames.some((name) => name.includes('Daily Blueprint') && name.includes('Bundle')));
    assert.equal(bundleNames.every((name) => name.includes('Bundle')), true);

    document.querySelector('[data-testid="nutrition-filter-ingredients"]').click();
    fillSearch(document, window, 'lentil');
    const ingredientNames = [...document.querySelectorAll('#nutrition-add-recipe-list .suggestion-name')].map((node) => node.textContent);
    assert.ok(ingredientNames.some((name) => /lentil/i.test(name) && name.includes('Ingredient')));
    assert.equal(ingredientNames.every((name) => name.includes('Ingredient')), true);

    document.querySelector('[data-testid="nutrition-filter-all"]').click();
    assert.equal(/nfilter=/.test(window.location.search), false);
    fillSearch(document, window, 'Blueprint');
    const allNames = [...document.querySelectorAll('#nutrition-add-recipe-list .suggestion-name')].map((node) => node.textContent);
    const firstRecipe = allNames.findIndex((name) => name.includes('Recipe'));
    const firstIngredient = allNames.findIndex((name) => name.includes('Ingredient'));
    const firstBundle = allNames.findIndex((name) => name.includes('Bundle'));
    assert.ok(firstBundle !== -1 && firstRecipe !== -1);
    assert.ok(firstBundle < firstRecipe);
    if (firstIngredient !== -1) assert.ok(firstRecipe < firstIngredient);

    fillSearch(document, window, 'Scrambled');
    document.querySelector('[data-testid="nutrition-add-recipe-scrambled-eggs"]').click();
    document.querySelector('[data-testid="nutrition-filter-ingredients"]').click();
    assert.equal(document.querySelector('[data-testid="nutrition-row-scrambled-eggs"]'), null);
    assert.equal(document.querySelector('[data-testid="nutrition-total-row"]').textContent.includes('Total'), true);
    document.querySelector('[data-testid="nutrition-filter-recipes"]').click();
    const recipeRow = document.querySelector('[data-testid="nutrition-row-scrambled-eggs"]');
    assert.match(recipeRow.textContent, /Recipe/);
    assert.equal(recipeRow.classList.contains('nutrition-type-recipe'), true);
});
