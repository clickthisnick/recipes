import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('Macadamia Vanilla Coffee is one vegan serving weighed in grams, with no water', async () => {
    const { document, window } = await loadApp(memoryStorage());
    const app = await import('../src/file.js');
    const recipe = app.recipeById('macadamia-vanilla-coffee');
    assert.ok(recipe);
    const text = [...app.walkSteps(recipe.steps)].map((step) => step.text).join('\n');
    assert.match(text, /237 g Brewed Coffee/);
    assert.match(text, /4 g Allulose \(granulated\)/);
    assert.match(text, /1.05 g Vanilla Extract/);
    assert.match(text, /60 g Macadamia Nut Milk/);
    assert.match(text, /weigh into the glass on the scale/);
    assert.match(text, /until the allulose dissolves/);
    assert.match(text, /Optional: warm or froth/);
    assert.equal(/\bwater\b/i.test(text), false);
    assert.equal(/fl oz|¼ cup|1 tsp|tsp Vanilla/i.test(text), false);
    assert.equal(/medication|rosuvastatin|statin/i.test(text), false);

    const ingredients = [...app.walkSteps(recipe.steps)].flatMap((step) => step.ingredients || []);
    assert.equal(ingredients.some((ing) => ing.name === 'Water'), false);
    assert.equal(ingredients.find((ing) => ing.name === 'Brewed Coffee').quantity, 237);
    assert.equal(ingredients.find((ing) => ing.name === 'Brewed Coffee').unit.name, 'g');
    assert.equal(ingredients.find((ing) => ing.name === 'Macadamia Nut Milk').quantity, 60);
    assert.equal(ingredients.find((ing) => ing.name === 'Macadamia Nut Milk').unit.name, 'g');
    assert.equal(ingredients.find((ing) => ing.name === 'Vanilla Extract').quantity, 1.05);
    assert.equal(ingredients.find((ing) => ing.name === 'Allulose (granulated)').quantity, 4);

    const food = app.trackerFoods()['recipe:macadamia-vanilla-coffee'];
    assert.ok(Math.abs(food.calories.value - 13.97) < 0.02);
    assert.ok(food.carbs.value > 4 && food.carbs.value < 4.5);
    assert.equal(food.sugar?.value ?? 0, 0);

    const search = document.querySelector('#recipe-search');
    search.value = 'Macadamia Vanilla Coffee';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    document.querySelector('[data-testid="recipe-macadamia-vanilla-coffee"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    const cook = document.body.textContent;
    assert.match(cook, /237 g Brewed Coffee/);
    assert.match(cook, /weigh into the glass on the scale/);
    assert.match(cook, /allulose dissolves/);
    assert.match(cook, /60 g Macadamia Nut Milk/);
    assert.equal(/≈|¼ cup/.test(cook), false);
    assert.equal(/\bwater\b/i.test(cook), false);
});
