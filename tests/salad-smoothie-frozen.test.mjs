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
    assert.match(smoothieText, /Weigh frozen 31\.88 g Kale, 28\.33 g Spinach, 70 g Antioxidant Berry Blend, and 28 g Cherry/);
    assert.match(smoothieText, /frozen 31\.88 g Kale/);
    assert.match(smoothieText, /frozen 28\.33 g Spinach/);
    assert.match(smoothieText, /keep 28 g Cherry, 70 g Antioxidant Berry Blend, 31\.88 g Kale, and 28\.33 g Spinach frozen/);
    assert.match(smoothieText, /Pat 1 Celery dry/);
    assert.equal(smoothieText.includes('½ cup Kale'), false);
    assert.equal(smoothieText.includes('3 Cherries'), false);

    const kale = [...smoothie.steps].flatMap((step) => step.ingredients || []).find((ing) => ing.name === 'Kale');
    const spinach = [...smoothie.steps].flatMap((step) => step.ingredients || []).find((ing) => ing.name === 'Spinach');
    const berries = [...smoothie.steps].flatMap((step) => step.ingredients || []).find((ing) => ing.name === 'Antioxidant Berry Blend');
    const cherries = [...smoothie.steps].flatMap((step) => step.ingredients || []).find((ing) => ing.name === 'Cherry');
    assert.equal(kale.unit.name, 'g');
    assert.equal(kale.quantity, 31.875);
    assert.equal(spinach.unit.name, 'g');
    assert.equal(spinach.quantity, 85 / 3);
    assert.equal(berries.quantity, 70);
    assert.equal(cherries.quantity, 28);
    assert.equal(app.convertWithDensity(31.875, 'g', 'cup', kale.conversions), 0.5);
    assert.ok(Math.abs(app.convertWithDensity(85 / 3, 'g', 'cup', spinach.conversions) - 0.25) < 1e-12);
    assert.equal(app.convertWithDensity(70, 'g', 'cup', berries.conversions), 0.5);
    assert.ok(Math.abs(app.convertWithDensity(28, 'g', 'cup', cherries.conversions) - 0.2) < 1e-12);

    const veggie = app.recipeById('super-veggie');
    const veggieText = [...app.walkSteps(veggie.steps)].map((step) => step.text).join('\n');
    assert.match(veggieText, /Add to Nuwave pan - weigh into the pan on the scale/);
    assert.match(veggieText, /250 g Broccoli - frozen/);
    assert.match(veggieText, /150 g Cauliflower - frozen/);
    assert.match(veggieText, /50 g Shiitake Mushroom - frozen/);
    const broccoli = [...app.walkSteps(veggie.steps)].flatMap((step) => step.ingredients || []).find((ing) => ing.name === 'Broccoli');
    const cauliflower = [...app.walkSteps(veggie.steps)].flatMap((step) => step.ingredients || []).find((ing) => ing.name === 'Cauliflower');
    const shiitake = [...app.walkSteps(veggie.steps)].flatMap((step) => step.ingredients || []).find((ing) => ing.name === 'Shiitake Mushroom');
    assert.equal(broccoli.quantity, 250);
    assert.equal(cauliflower.quantity, 150);
    assert.equal(shiitake.quantity, 50);
    assert.equal(broccoli.unit.name, 'g');

    const edamame = [...salad.steps].flatMap((step) => step.ingredients || []).find((ing) => ing.name === 'Shelled Edamame');
    assert.equal(edamame.quantity, 1);
    assert.equal(edamame.unit.name, 'cup');

    const foods = app.trackerFoods();
    const recipe = foods['recipe:blueprint-smoothie'];
    assert.equal(recipe.calories.value, 560.1259728664625);
    assert.equal(recipe.protein.value, 12.61652475744232);
    assert.equal(recipe.carbs.value, 53.60237689377238);
    assert.equal(recipe.total_fat.value, 35.79948265793439);
    assert.equal(recipe.fiber.value, 14.993276738174885);
    const superVeggie = foods['recipe:super-veggie'];
    assert.equal(superVeggie.calories.value, 496.629);
    assert.equal(superVeggie.protein.value, 27.383600000000005);
    assert.equal(superVeggie.carbs.value, 61.272570000000016);
    assert.equal(superVeggie.total_fat.value, 21.5315);
    assert.equal(superVeggie.fiber.value, 19.836000000000002);

    const search = document.querySelector('#recipe-search');
    search.value = 'Asian Dense Bean Salad';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    document.querySelector('[data-testid="recipe-asian-dense-bean-salad"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    assert.match(document.body.textContent, /Peel and shred whole carrots/);
});
