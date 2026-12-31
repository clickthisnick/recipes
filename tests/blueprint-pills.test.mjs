import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { loadApp, memoryStorage } from './load-app.mjs';

const PILL_PRODUCTS = [
    ['product:essentialCapsules:0', 'Blueprint Essential Capsules (1 unit)', 0, 0],
    ['product:advancedAntioxidants:0', 'Blueprint Advanced Antioxidants (1 unit)', 0, 0],
    ['product:omega3:0', 'Blueprint Omega-3 (1 unit)', 6, 0.675],
    ['product:ashwagandhaRhodiola:0', 'Blueprint Ashwagandha Rhodiola (1 unit)', 0, 0],
    ['product:essentialMicrobiome:0', 'Blueprint Essential Microbiome (1 unit)', 0, 0],
];

test('Blueprint pills are five products and one recipe', async () => {
    const { document } = await loadApp(memoryStorage());
    const app = await import('../src/file.js');
    const recipe = app.recipeById('blueprint-pills');
    assert.equal(recipe.name, 'Blueprint Pills');
    assert.equal(recipe.steps.length, 1);
    assert.match(recipe.steps[0].text, /2 Essential Capsules/);
    assert.match(recipe.steps[0].text, /1 Advanced Antioxidants/);
    assert.match(recipe.steps[0].text, /2 Omega-3/);
    assert.match(recipe.steps[0].text, /400 mg EPA \+ 400 mg DHA/);
    assert.match(recipe.steps[0].text, /1 Ashwagandha \+ Rhodiola/);
    assert.match(recipe.steps[0].text, /1 Essential Microbiome/);
    assert.deepEqual(
        recipe.steps[0].ingredients.map((ing) => [ing.name, ing.quantity]),
        [
            ['Essential Capsules', 2],
            ['Advanced Antioxidants', 1],
            ['Omega-3', 2],
            ['Ashwagandha + Rhodiola', 1],
            ['Essential Microbiome', 1],
        ],
    );
    assert.ok(document.querySelector('[data-testid="recipe-blueprint-pills"]'));

    const foods = app.trackerFoods();
    for (const [key, name, calories, fat] of PILL_PRODUCTS) {
        assert.equal(foods[key].name, name);
        assert.equal(foods[key].calories.value, calories);
        assert.equal(foods[key].total_fat.value, fat);
    }
    assert.equal(foods['recipe:blueprint-pills'].calories.value, 12);
    assert.equal(foods['recipe:blueprint-pills'].total_fat.value, 1.35);

    const catalog = JSON.parse(readFileSync(new URL('../nutrition-catalog.json', import.meta.url), 'utf8'));
    const keys = new Set(catalog.items.map((item) => item.key));
    for (const [key] of PILL_PRODUCTS) assert.equal(keys.has(key), true, key);
    assert.equal(keys.has('recipe:blueprint-pills'), true);
    const omega = catalog.items.find((item) => item.key === 'recipe:blueprint-pills');
    assert.equal(omega.calories, 12);
    assert.equal(omega.fat, 1.4);
});
