import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

function fillSearch(document, window, value) {
    const search = document.querySelector('#nutrition-recipe-search');
    search.value = value;
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
}

test('dairy-milk recipes can swap to macadamia milk by weight and reset like prepared components', async () => {
    const { document, window } = await loadApp(memoryStorage());
    const app = await import('../src/file.js');
    const dairy = [...app.walkSteps(app.recipeById('goodles-noodles').steps)].flatMap((step) => step.ingredients || []);
    assert.equal(dairy.some((ing) => ing.name === 'Low-Fat Milk' && ing.milkSubstitute), true);
    assert.equal([...app.walkSteps(app.recipeById('blueprint-smoothie').steps)].flatMap((step) => step.ingredients || []).some((ing) => ing.milkSubstitute), false);

    document.querySelector('[data-testid="recipe-goodles-noodles"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    const checkbox = document.querySelector('[data-testid="milk-swap-check-goodles-noodles"]');
    assert.ok(checkbox);
    assert.equal(checkbox.checked, false);
    assert.match(document.body.textContent, /Use macadamia milk instead/);
    assert.match(document.body.textContent, /Low-Fat Milk/);

    checkbox.checked = true;
    checkbox.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.match(document.body.textContent, /60 g Macadamia Nut Milk/);
    assert.equal(/¼ cup/.test(document.body.textContent), false);
    assert.equal(/Low-Fat Milk/.test(document.body.textContent), false);

    document.querySelector('[data-testid="back-top"]').click();
    document.querySelector('[data-testid="recipe-goodles-noodles"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    const again = document.querySelector('[data-testid="milk-swap-check-goodles-noodles"]');
    assert.ok(again);
    assert.equal(again.checked, false);
    assert.match(document.body.textContent, /Low-Fat Milk/);

    document.querySelector('[data-testid="back-top"]').click();
    document.querySelector('[data-testid="open-nutrition"]').click();
    fillSearch(document, window, 'Goodles');
    document.querySelector('[data-testid="nutrition-add-recipe-goodles-noodles"]').click();
    const dairyCalories = Number(document.querySelector('[data-testid="nutrition-row-goodles-noodles"] td').textContent);
    const nutritionSwap = document.querySelector('[data-testid="milk-swap-check-goodles-noodles"]');
    assert.ok(nutritionSwap);
    nutritionSwap.checked = true;
    nutritionSwap.dispatchEvent(new window.Event('change', { bubbles: true }));
    const swappedCalories = Number(document.querySelector('[data-testid="nutrition-row-goodles-noodles"] td').textContent);
    assert.notEqual(swappedCalories, dairyCalories);
    document.querySelector('[data-testid="nutrition-toggle-recipe:goodles-noodles"]').click();
    assert.match(document.body.textContent, /60 g Macadamia Nut Milk/);
    assert.equal(/¼ cup/.test(document.body.textContent), false);
});
