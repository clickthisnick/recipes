import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

function fillSearch(document, window, value) {
    const search = document.querySelector('#nutrition-recipe-search');
    search.value = value;
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
}

test('Nutrition recipe, bundle, and staple groups expand and collapse from the header', async () => {
    const { document, window } = await loadApp(memoryStorage());
    const app = await import('../src/file.js');
    document.querySelector('[data-testid="open-nutrition"]').click();

    fillSearch(document, window, 'Blueprint Pills');
    document.querySelector('[data-testid="nutrition-add-recipe-blueprint-pills"]').click();
    const pillsToggle = () => document.querySelector('[data-testid="nutrition-toggle-recipe:blueprint-pills"]');
    assert.equal(pillsToggle().getAttribute('aria-expanded'), 'false');
    assert.equal(pillsToggle().querySelector('.nutrition-group-chevron').textContent, '▸');
    assert.equal(document.querySelector('[data-testid^="nutrition-group-ing-blueprint-pills-"]'), null);
    assert.ok(document.querySelector('[data-testid="nutrition-total-row"]'));
    pillsToggle().click();
    assert.equal(pillsToggle().getAttribute('aria-expanded'), 'true');
    assert.equal(pillsToggle().querySelector('.nutrition-group-chevron').textContent, '▾');
    assert.ok(document.querySelector('[data-testid^="nutrition-group-ing-blueprint-pills-"]'));
    pillsToggle().click();
    assert.equal(document.querySelector('[data-testid^="nutrition-group-ing-blueprint-pills-"]'), null);
    document.querySelector('[data-testid="nutrition-toggle-recipe:blueprint-pills"] .nutrition-type-badge').click();
    assert.ok(document.querySelector('[data-testid^="nutrition-group-ing-blueprint-pills-"]'));

    fillSearch(document, window, 'Nutty Pudding');
    document.querySelector('[data-testid="nutrition-add-recipe-protein-nutmix-oliveoil"]').click();
    assert.equal(document.querySelector('[data-testid^="nutrition-group-ing-protein-nutmix-oliveoil-"]'), null);
    document.querySelector('[data-testid="nutrition-toggle-recipe:protein-nutmix-oliveoil"]').click();
    assert.ok(document.querySelector('[data-testid^="nutrition-group-ing-protein-nutmix-oliveoil-"]'));

    fillSearch(document, window, 'avocado');
    document.querySelector('[data-testid="tracker-add-avocado_with_olives"]').click();
    assert.equal(document.querySelector('[data-testid^="nutrition-group-ing-avocado_with_olives-"]'), null);
    document.querySelector('[data-testid="nutrition-toggle-staple:avocado_with_olives"]').click();
    const avocadoParts = [...document.querySelectorAll('[data-testid^="nutrition-group-ing-avocado_with_olives-"]')];
    assert.equal(avocadoParts.length, 2);
    assert.match(document.body.textContent, /Medium Avocado/);
    assert.match(document.body.textContent, /4 Kalamata Olives/);
    const before = document.querySelector('[data-testid="nutrition-row-avocado_with_olives"]').textContent;
    document.querySelector('[data-testid="nutrition-exclude-avocado_with_olives-medium_avocado"]').click();
    assert.match(document.querySelector('[data-testid="nutrition-row-avocado_with_olives"]').textContent, /Modified/);
    document.querySelector('[data-testid="nutrition-restore-avocado_with_olives-medium_avocado"]').click();
    assert.equal(document.querySelector('[data-testid="nutrition-row-avocado_with_olives"]').textContent, before);

    const missing = [];
    for (const food of Object.values(app.trackerFoods())) {
        if (food.kind !== 'recipe') continue;
        const id = food.key.slice('recipe:'.length);
        const recipe = app.recipeById(id);
        if (!recipe || recipe.hidden) continue;
        fillSearch(document, window, recipe.name);
        const add = document.querySelector(`[data-testid="nutrition-add-recipe-${id}"]`);
        if (!add) {
            missing.push(`${id}: not addable`);
            continue;
        }
        if (document.querySelector(`[data-testid="nutrition-row-${id}"]`)) continue;
        add.click();
        if (document.querySelector(`[data-testid^="nutrition-group-ing-${id}-"]`)) {
            missing.push(`${id}: started expanded`);
            continue;
        }
        document.querySelector(`[data-testid="nutrition-toggle-recipe:${id}"]`)?.click();
        if (!document.querySelector(`[data-testid^="nutrition-group-ing-${id}-"]`)) missing.push(id);
    }
    assert.deepEqual(missing, []);

    assert.equal(app.recipeById('blueprint-longevity-drink').name, 'Morning Blueprint Vitamin Mix');
    assert.equal(app.recipeById('blueprint-longevity-drink-raspberry').name, 'Blueprint Longevity Drink (Raspberry Longevity Mix)');

    const advanced = document.querySelector('[data-testid="nutrition-advanced"]');
    assert.equal(advanced.open, false);
    assert.ok(document.querySelector('[data-testid="nutrition-total-row"]'));
});
