import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('Brazil nuts and pepitas expose USDA macros and micronutrients', async () => {
    const { document, window } = await loadApp(memoryStorage());
    const app = await import('../src/file.js');
    const foods = app.trackerFoods();

    const nut = foods['product:brazilNut:0'];
    assert.equal(nut.calories.value, 32.95);
    assert.equal(nut.protein.value, 0.715);
    assert.equal(nut.selenium.value, 96);
    assert.equal(nut.magnesium.value, 18.8);
    assert.equal(nut.choline.value, 1.44);

    const pepitas = foods['product:pumpkinSeed'];
    assert.equal(pepitas.calories.value, 45.0694);
    assert.equal(pepitas.selenium.value, 0.7579);
    assert.equal(pepitas.magnesium.value, 47.73);
    assert.equal(pepitas.choline.value, 5.0794);

    document.querySelector('[data-testid="open-nutrition"]').click();
    const search = document.querySelector('#nutrition-recipe-search');
    search.value = 'brazil nuts';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    const addNut = document.querySelector('[data-testid="tracker-add-brazilNut"]')
        || document.querySelector('[data-testid="tracker-add-product:brazilNut"]')
        || document.querySelector('[data-testid="tracker-add-product:brazilNut:0"]');
    assert.ok(addNut, 'brazil nut add button');
    addNut.click();
    const advanced = document.querySelector('[data-testid="nutrition-advanced"]');
    advanced.open = true;
    assert.match(document.querySelector('[data-testid="nutrition-micro-selenium"]').textContent, /96 mcg/);
    assert.match(document.querySelector('[data-testid="nutrition-micro-magnesium"]').textContent, /18\.8 mg/);
    assert.match(document.querySelector('[data-testid="nutrition-micro-choline"]').textContent, /1\.4 mg/);
});
