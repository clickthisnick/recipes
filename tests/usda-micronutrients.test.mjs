import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('USDA and label micronutrients sum into Super Veggie advanced metrics', async () => {
    const { document, window } = await loadApp(memoryStorage());
    const app = await import('../src/file.js');
    const foods = app.trackerFoods();

    const broccoli = foods['product:broccoli'];
    assert.equal(broccoli.calories.value, 26);
    assert.equal(broccoli.potassium.value, 212);
    assert.equal(broccoli.folate.value, 67);
    assert.equal(broccoli.vitaminK1.value, 81.1);
    assert.equal(broccoli.vitaminA.value, 52);
    assert.equal(broccoli.choline.value, 14.9);

    const lentils = foods['product:blackLentils:0'];
    assert.equal(lentils.calories.value, 600);
    assert.equal(lentils.protein.value, 44);
    assert.equal(lentils.folate.value, 862.2);
    assert.equal(lentils.potassium.value, 1218.6);

    const honeycrisp = foods['product:apple:0'];
    assert.equal(honeycrisp.calories.value, 17.02);
    assert.equal(honeycrisp.potassium.value, 27.7825);
    assert.equal(honeycrisp.vitaminC, undefined);

    const bowl = foods['product:blueZonesBasilPestoVeggieBowl:0'];
    assert.equal(bowl.calories.value, 320);
    assert.equal(bowl.potassium.value, 540);
    assert.equal(bowl.calcium.value, 80);
    assert.equal(bowl.iron.value, 2.6);

    const yogurt = foods['product:greekYogurtDrink:0'];
    assert.equal(yogurt.calories.value, 160);
    assert.equal(yogurt.calcium.value, 320);
    assert.equal(yogurt.potassium.value, 420);

    const recipe = app.recipeById('super-veggie');
    assert.equal(recipe.name, 'Super Veggie');
    const superVeggie = foods['recipe:super-veggie'];
    assert.ok(superVeggie.calories.value > 480 && superVeggie.calories.value < 540);
    assert.ok(superVeggie.potassium.value > 1000);
    assert.ok(superVeggie.vitaminC.value > 200);
    assert.ok(superVeggie.vitaminK1.value > 200);
    assert.ok(superVeggie.folate.value > 200);
    assert.ok(superVeggie.vitaminA.value > 50);
    assert.ok(superVeggie.choline.value > 50);

    const recipeSearch = document.querySelector('#recipe-search');
    recipeSearch.value = 'Super Veggie';
    recipeSearch.dispatchEvent(new window.Event('input', { bubbles: true }));
    document.querySelector('[data-testid="recipe-super-veggie"]').click();
    document.querySelector('[data-testid="open-nutrition"]').click();
    const advanced = document.querySelector('[data-testid="nutrition-advanced"]');
    advanced.open = true;
    assert.match(document.querySelector('[data-testid="nutrition-micro-potassium"]').textContent, /mg/);
    assert.match(document.querySelector('[data-testid="nutrition-micro-vitaminC"]').textContent, /mg/);
    assert.match(document.querySelector('[data-testid="nutrition-micro-vitaminK1"]').textContent, /mcg/);
    assert.match(document.querySelector('[data-testid="nutrition-micro-folate"]').textContent, /mcg/);
    assert.match(document.querySelector('[data-testid="nutrition-micro-vitaminA"]').textContent, /mcg/);
    assert.match(document.querySelector('[data-testid="nutrition-micro-choline"]').textContent, /mg/);
    assert.match(document.querySelector('[data-testid="nutrition-micro-magnesium"]').textContent, /mg/);
});
