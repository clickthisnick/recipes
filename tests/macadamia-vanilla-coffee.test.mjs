import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('Macadamia Vanilla Coffee is one vegan serving with coffee, milk, vanilla, and allulose', async () => {
    const { document, window } = await loadApp(memoryStorage());
    const app = await import('../src/file.js');
    const recipe = app.recipeById('macadamia-vanilla-coffee');
    assert.ok(recipe);
    const text = [...app.walkSteps(recipe.steps)].map((step) => step.text).join('\n');
    assert.match(text, /Brew 8 fl oz Brewed Coffee/);
    assert.match(text, /1 tsp Allulose \(granulated\)/);
    assert.match(text, /¼ tsp Vanilla Extract|0.25 tsp Vanilla Extract/);
    assert.match(text, /60 g Macadamia Nut Milk \(= ¼ cup\)/);
    assert.match(text, /until the allulose dissolves/);
    assert.match(text, /Optional: warm or froth/);
    assert.equal(/medication|rosuvastatin|statin/i.test(text), false);

    const ingredients = [...app.walkSteps(recipe.steps)].flatMap((step) => step.ingredients || []);
    assert.equal(ingredients.find((ing) => ing.name === 'Brewed Coffee').quantity, 8);
    assert.equal(ingredients.find((ing) => ing.name === 'Macadamia Nut Milk').quantity, 60);
    assert.equal(ingredients.find((ing) => ing.name === 'Macadamia Nut Milk').unit.name, 'g');
    assert.equal(ingredients.find((ing) => ing.name === 'Vanilla Extract').quantity, 0.25);
    assert.equal(ingredients.find((ing) => ing.name === 'Allulose (granulated)').quantity, 1);

    const food = app.trackerFoods()['recipe:macadamia-vanilla-coffee'];
    assert.ok(food.calories.value > 13 && food.calories.value < 15);
    assert.ok(food.carbs.value > 4 && food.carbs.value < 4.5);
    assert.equal(food.sugar?.value ?? 0, 0);

    const search = document.querySelector('#recipe-search');
    search.value = 'Macadamia Vanilla Coffee';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    document.querySelector('[data-testid="recipe-macadamia-vanilla-coffee"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    const cook = document.body.textContent;
    assert.match(cook, /Brew 8 fl oz Brewed Coffee/);
    assert.match(cook, /allulose dissolves/);
    assert.match(cook, /Macadamia Nut Milk/);
});
