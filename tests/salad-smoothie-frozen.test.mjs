import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('bean salad shreds whole carrots and the smoothie uses frozen produce', async () => {
    const { document, window } = await loadApp(memoryStorage());
    const app = await import('../src/file.js');

    const salad = app.recipeById('asian-dense-bean-salad');
    const saladText = salad.steps.map((step) => step.text).join('\n');
    assert.match(saladText, /Peel and shred whole carrots/);
    const carrotStep = salad.steps.find((step) => /whole, shredded/.test(step.text) || (step.ingredients || []).some((ing) => ing.name === 'Carrots' && ing.quantity === 1));
    const carrots = [...salad.steps].flatMap((step) => step.ingredients || []).find((ing) => ing.name === 'Carrots');
    assert.equal(carrots.quantity, 1);
    assert.equal(carrots.unit.name, 'cup');
    assert.equal(carrots.defaultBrand, 'CAL ORGANIC');
    assert.ok(carrotStep);

    const smoothie = app.recipeById('blueprint-smoothie');
    const smoothieText = smoothie.steps.map((step) => step.text).join('\n');
    assert.match(smoothieText, /frozen ½ cup Kale/);
    assert.match(smoothieText, /frozen ¼ cup Spinach/);
    assert.match(smoothieText, /keep 3 Cherries, ½ cup Antioxidant Berry Blend, ½ cup Kale, and ¼ cup Spinach frozen/);
    assert.match(smoothieText, /Pat 1 Celery dry/);
    assert.equal(smoothieText.includes('Pat ½ cup Kale'), false);

    const foods = app.trackerFoods();
    const recipe = foods['recipe:blueprint-smoothie'];
    assert.equal(recipe.calories.value, 559.0199467225);
    assert.equal(recipe.protein.value, 12.472524655);
    assert.equal(recipe.carbs.value, 54.1033328925);
    assert.equal(recipe.total_fat.value, 35.52170409);
    assert.equal(recipe.fiber.value, 15.105024655);

    const search = document.querySelector('#recipe-search');
    search.value = 'Asian Dense Bean Salad';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    document.querySelector('[data-testid="recipe-asian-dense-bean-salad"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    assert.match(document.body.textContent, /Peel and shred whole carrots/);
});
