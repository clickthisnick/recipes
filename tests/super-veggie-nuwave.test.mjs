import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('Super Veggie cooks frozen vegetables in the NuWave pan instead of boiling them', async () => {
    const { document, window } = await loadApp(memoryStorage());
    const app = await import('../src/file.js');
    const recipe = app.recipeById('super-veggie');
    const text = [...app.walkSteps(recipe.steps)].map((step) => step.text).join('\n');

    assert.match(text, /Weigh frozen 250 g Broccoli, 150 g Cauliflower, and 50 g Shiitake Mushroom/);
    assert.match(text, /Preheat Nuwave pan to 275° \(700W\)/);
    assert.match(text, /700W, about 275°F/);
    assert.match(text, /2 tbsp Water/);
    assert.match(text, /Cook covered until the vegetables are thawed and tender-crisp, 10-12 min, stirring halfway/);
    assert.match(text, /Cook uncovered until the garlic and ginger smell fragrant, 1-2 min \(275°, 700W\)/);
    assert.match(text, /Set the lentil pot on the stove, not the NuWave, and bring 45 g Black Lentils to a simmer/);
    assert.match(text, /Simmer the lentils on the stove until al dente, 18-20 min/);
    assert.match(text, /Wait 8 minutes after the lentils start simmering/);
    assert.equal(text.includes('Set the NuWave to 215°F'), false);
    assert.ok(text.indexOf('Simmer the lentils on the stove') < text.indexOf('Wait 8 minutes after the lentils start simmering'));
    assert.ok(text.indexOf('Wait 8 minutes after the lentils start simmering') < text.indexOf('Preheat Nuwave pan to 275° (700W)'));
    assert.ok(text.indexOf('Turn off the NuWave and take the pan off the heat') < text.indexOf('Drain 45 g Black Lentils'));
    assert.match(text, /Off the heat, finish with 1 Lime, 1 tbsp Apple Cider Vinegar, 1 tbsp Hemp Seed, and 1 tbsp Extra Virgin Olive Oil/);
    assert.equal(/Boil until tender|place in boiling water|steaming is also acceptable/.test(text), false);
    assert.equal(text.includes('vegetable pot'), false);
    assert.equal(text.includes('bullet mixer'), false);

    const stirTimers = recipe.steps.filter((step) => step.periodicStir?.role === 'timer');
    assert.deepEqual(stirTimers.map((step) => [step.durationSeconds, step.temperature, step.wattage]), [
        [360, 275, 700],
        [720, 275, 700],
    ]);
    assert.equal(recipe.steps.filter((step) => step.periodicStir?.role === 'stir').length, 2);

    const ingredients = [...app.walkSteps(recipe.steps)].flatMap((step) => step.ingredients || []);
    const broccoli = ingredients.find((ing) => ing.name === 'Broccoli');
    const cauliflower = ingredients.find((ing) => ing.name === 'Cauliflower');
    const shiitake = ingredients.find((ing) => ing.name === 'Shiitake Mushroom');
    const lentils = ingredients.find((ing) => ing.name === 'Black Lentils');
    assert.equal(broccoli.quantity, 250);
    assert.equal(cauliflower.quantity, 150);
    assert.equal(shiitake.quantity, 50);
    assert.equal(lentils.quantity, 45);
    assert.match(text, /Weigh dry 45 g Black Lentils before cooking/);

    const foods = app.trackerFoods();
    const induction = foods['recipe:ing-black-lentils-induction'];
    assert.equal(induction.calories.value, 150);
    assert.equal(induction.protein.value, 11);
    assert.equal(induction.carbs.value, 26.5);
    assert.equal(induction.total_fat.value, 0.5);
    assert.equal(induction.fiber.value, 5);
    assert.equal(foods['recipe:super-veggie'].calories.value, 496.629);
    assert.equal(foods['recipe:super-veggie'].protein.value, 27.3836);
    assert.equal(foods['recipe:super-veggie'].carbs.value, 61.27257);
    assert.equal(foods['recipe:super-veggie'].total_fat.value, 21.5315);
    assert.equal(foods['recipe:super-veggie'].fiber.value, 19.836000000000002);

    const search = document.querySelector('#recipe-search');
    search.value = 'Super Veggie';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    document.querySelector('[data-testid="recipe-super-veggie"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    const cook = document.body.textContent;
    assert.match(cook, /stove/);
    assert.match(cook, /275°/);
    assert.match(cook, /700W/);
    assert.equal(/Boil until tender/.test(cook), false);
    assert.equal(/Set the NuWave to 215/.test(cook), false);
    const timerLabels = [...document.querySelectorAll('.timer-label, .step-timer, [data-testid="cook-timer"]')]
        .map((el) => el.textContent);
    assert.equal(timerLabels.filter((label) => /stirring halfway/.test(label)).length <= 1, true);
});
