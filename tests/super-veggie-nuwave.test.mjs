import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('Super Veggie thaws frozen vegetables in the NuWave pan instead of cooking them', async () => {
    const { document, window } = await loadApp(memoryStorage());
    const app = await import('../src/file.js');
    const recipe = app.recipeById('super-veggie');
    const text = [...app.walkSteps(recipe.steps)].map((step) => step.text).join('\n');

    assert.match(text, /Get out the kitchen scale/);
    assert.match(text, /Put the cold, empty Nuwave pan on the scale and tare it to zero/);
    assert.match(text, /Add to Nuwave pan - weigh into the pan on the scale/);
    assert.match(text, /250 g Broccoli - frozen/);
    assert.match(text, /150 g Cauliflower - frozen/);
    assert.match(text, /50 g Shiitake Mushroom - frozen/);
    const weighFrozen = recipe.steps.find((step) => step.text === 'Add to Nuwave pan - weigh into the pan on the scale');
    assert.equal(weighFrozen.children.length, 3);
    assert.deepEqual(weighFrozen.children.map((step) => step.text), [
        '250 g Broccoli - frozen',
        '150 g Cauliflower - frozen',
        '50 g Shiitake Mushroom - frozen',
    ]);
    assert.match(text, /Put the lid on the Nuwave pan, move the pan to the NuWave, and set it to 225°F at 1500W/);
    assert.equal(text.includes('2 tbsp Water'), false);
    assert.equal(text.includes('Confirm the NuWave'), false);
    assert.match(text, /Thaw covered until nothing is icy in the middle, 8-12 min, stirring halfway. Check the broccoli stems/);
    assert.match(text, /grate .* Ginger .* into the drained .* and stir in 1 tbsp Hemp Seed/);
    assert.match(text, /Keep the Hemp Seed unheated/);
    assert.match(text, /Do not drain the vegetables; keep any liquid in the pan/);
    assert.match(text, /Keep the same NuWave setting and warm the garlic and cumin, 1-2 min \(225°, 1500W\)/);
    assert.equal(text.includes('Weigh frozen 250 g Broccoli'), false);
    assert.equal(text.includes('warm the garlic, ginger, and cumin'), false);
    assert.match(text, /Set the lentil pot on the stove, not the NuWave, and bring 45 g Black Lentils to a simmer/);
    assert.match(text, /Simmer the lentils on the stove until al dente, 18-20 min/);
    assert.match(text, /Wait 8 minutes after the lentils start simmering/);
    assert.equal(text.includes('Preheat Nuwave pan'), false);
    assert.equal(/Preheat Nuwave pan to 275/.test(text), false);
    assert.equal(text.includes('700W'), false);
    assert.equal(/tender-crisp|browning|Cook covered until the vegetables/.test(text), false);
    assert.equal(text.includes('Set the NuWave to 215°F'), false);
    assert.ok(text.indexOf('Simmer the lentils on the stove') < text.indexOf('Wait 8 minutes after the lentils start simmering'));
    assert.ok(text.indexOf('Wait 8 minutes after the lentils start simmering') < text.indexOf('Get out the kitchen scale'));
    assert.ok(text.indexOf('Get out the kitchen scale') < text.indexOf('set it to 225°F at 1500W'));
    assert.ok(text.indexOf('Thaw covered until nothing is icy') < text.indexOf('While the vegetables thaw, grate 3 g'));
    assert.ok(text.indexOf('Turn off the NuWave and take the pan off the heat') < text.indexOf('mixture to the pan'));
    assert.match(text, /Off the heat, finish with 1 Lime, 1 tbsp Apple Cider Vinegar, and 1 tbsp Extra Virgin Olive Oil/);
    assert.equal(/Off the heat, finish with .* Hemp Seed/.test(text), false);
    const hempSteps = [...app.walkSteps(recipe.steps)].filter((step) => (step.ingredients || []).some((ing) => ing.name === 'Hemp Seed'));
    assert.equal(hempSteps.length, 2);
    assert.equal(hempSteps.every((step) => step.ingredients.find((ing) => ing.name === 'Hemp Seed').quantity === 1), true);
    assert.equal(hempSteps.some((step) => /warm the garlic|225/.test(step.text)), false);
    assert.equal(/Boil until tender|place in boiling water|steaming is also acceptable/.test(text), false);
    assert.equal(text.includes('vegetable pot'), false);
    assert.equal(text.includes('bullet mixer'), false);

    const stirTimers = recipe.steps.filter((step) => step.periodicStir?.role === 'timer');
    assert.deepEqual(stirTimers.map((step) => [step.durationSeconds, step.temperature, step.wattage]), [
        [240, 225, 1500],
        [480, 225, 1500],
    ]);
    const doneTimer = recipe.steps.find((step) => step.periodicStir?.role === 'done');
    assert.deepEqual([doneTimer.durationSeconds, doneTimer.temperature, doneTimer.wattage], [720, 225, 1500]);
    assert.equal(recipe.steps.some((step) => step.periodicStir?.role === 'stir' && step.periodicStir.index === 2 && recipe.steps[recipe.steps.indexOf(step) + 1]?.periodicStir?.role === 'done'), true);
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
    assert.equal(foods['recipe:super-veggie'].protein.value, 27.383600000000005);
    assert.equal(foods['recipe:super-veggie'].carbs.value, 61.272570000000016);
    assert.equal(foods['recipe:super-veggie'].total_fat.value, 21.5315);
    assert.equal(foods['recipe:super-veggie'].fiber.value, 19.836000000000002);

    const search = document.querySelector('#recipe-search');
    search.value = 'Super Veggie';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    document.querySelector('[data-testid="recipe-super-veggie"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    const cook = document.body.textContent;
    assert.match(cook, /stove/);
    assert.match(cook, /225°/);
    assert.match(cook, /1500W/);
    assert.equal(/Boil until tender/.test(cook), false);
    assert.equal(/Preheat Nuwave pan/.test(cook), false);
    assert.equal(/Set the NuWave to 215/.test(cook), false);
    const timerLabels = [...document.querySelectorAll('.timer-label, .step-timer, [data-testid="cook-timer"]')]
        .map((el) => el.textContent);
    assert.equal(timerLabels.filter((label) => /stirring halfway/.test(label)).length <= 1, true);
});
