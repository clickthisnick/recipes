import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveTrackerFood } from '../src/site-logic.js';
import { loadApp, memoryStorage } from './load-app.mjs';

test('vanilla protein, Blueprint micronutrients, and Super Veggie show in nutrition', async () => {
    const { document, window } = await loadApp(memoryStorage());
    const app = await import('../src/file.js');
    const foods = app.trackerFoods();

    assert.equal(foods.blueprint_bananna_protein, undefined);
    const vanilla = foods.blueprint_vanilla_metabolic_protein;
    assert.equal(vanilla.name, 'Blueprint Vanilla Metabolic Protein (With Water)');
    assert.equal(vanilla.calories.value, 290);
    assert.equal(vanilla.protein.value, 30);
    assert.equal(vanilla.carbs.value, 25);
    assert.equal(vanilla.fiber.value, 8);
    assert.equal(vanilla.total_fat.value, 9);
    assert.equal(vanilla.sugar.value, 6);
    assert.equal(vanilla.sodium.value, 190);
    assert.equal(vanilla.vitaminD.value, 7.4);
    assert.equal(vanilla.iron.value, 10.2);
    assert.equal(vanilla.magnesium.value, 275);
    assert.equal(resolveTrackerFood(foods, 'blueprint_bananna_protein')?.key, 'blueprint_vanilla_metabolic_protein');

    assert.equal(foods['product:essentialCapsules:0'].vitaminD.value, 25);
    assert.equal(foods['product:essentialCapsules:0'].zinc.value, 7.5);
    assert.equal(foods['product:advancedAntioxidants:0'].vitaminK1.value, 1500);
    assert.equal(foods['product:omega3:0'].epa.value, 200);
    assert.equal(foods['product:omega3:0'].dha.value, 200);
    assert.equal(foods['product:ashwagandhaRhodiola:0'].rhodiola.value, 300);
    assert.equal(foods['product:essentialMicrobiome:0'].butyrate.value, 300);
    assert.equal(foods['product:longevityMix:1'].vitaminC.value, 250);
    assert.equal(foods['product:longevityMix:1'].creatineMg.value, 3000);
    assert.equal(foods['product:creatine:0'].creatineMg.value, 5000);
    assert.equal(foods['recipe:blueprint-pills'].epa.value, 400);
    assert.equal(foods['recipe:blueprint-pills'].vitaminD.value, 50);
    assert.equal(foods['recipe:blueprint-longevity-drink-raspberry'].vitaminC.value, 308.685);

    const recipe = app.recipeById('super-veggie');
    assert.equal(recipe.name, 'Super Veggie');
    assert.match(recipe.steps.map((step) => step.text).join('\n'), /45 g Black Lentils/);
    const recipeSearch = document.querySelector('#recipe-search');
    recipeSearch.value = 'Super Veggie';
    recipeSearch.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.ok(document.querySelector('[data-testid="recipe-super-veggie"]'));
    const superVeggie = foods['recipe:super-veggie'];
    assert.ok(superVeggie.calories.value > 500 && superVeggie.calories.value < 540);
    assert.ok(superVeggie.protein.value > 26 && superVeggie.protein.value < 29);
    assert.ok(superVeggie.fiber.value > 17 && superVeggie.fiber.value < 20);

    document.querySelector('[data-testid="open-nutrition"]').click();
    const search = document.querySelector('#nutrition-recipe-search');
    search.value = 'vanilla metabolic';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    const add = document.querySelector('[data-testid="tracker-add-blueprint_vanilla_metabolic_protein"]');
    assert.ok(add);
    add.click();
    const advanced = document.querySelector('[data-testid="nutrition-advanced"]');
    advanced.open = true;
    assert.match(document.querySelector('[data-testid="nutrition-micro-vitaminD"]').textContent, /7\.4 mcg/);
    assert.match(document.body.textContent, /Blueprint Vanilla Metabolic Protein/);
});
