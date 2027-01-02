import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('scalable recipes multiply for cooking, while nutrition servings can change on their own', async () => {
    const { document } = await loadApp(memoryStorage());
    const click = (id) => document.querySelector(`[data-testid="${id}"]`).click();

    click('recipe-scrambled-eggs');
    click('recipe-scrambled-eggs');
    click('select-multiple');
    click('recipe-blueprint-smoothie');
    click('recipe-blueprint-smoothie');
    click('start-cooking');
    assert.match(document.body.textContent, /3 Eggs/);
    assert.equal(document.body.textContent.includes('6 Eggs'), false);
    assert.match(document.body.textContent, /840 g Macadamia Nut Milk/);
    assert.equal(/3½ cups/.test(document.body.textContent), false);
    click('cook-add-blueprint-smoothie');
    assert.equal(document.querySelector('[data-testid="cook-servings-blueprint-smoothie"]').textContent, '×3');
    assert.match(document.body.textContent, /1260 g Macadamia Nut Milk/);
    assert.equal(/5¼ cups/.test(document.body.textContent), false);

    [...document.querySelectorAll('button')].find((button) => /Back/.test(button.textContent)).click();
    assert.equal(document.querySelectorAll('.recipe-btn.selected').length, 0);
    click('recipe-blueprint-smoothie');
    click('open-nutrition');
    const smoothieServings = document.querySelector('[data-testid="nutrition-servings-blueprint-smoothie"]').textContent;
    click('nutrition-add-blueprint-smoothie');
    assert.notEqual(document.querySelector('[data-testid="nutrition-servings-blueprint-smoothie"]').textContent, smoothieServings);
    click('nutrition-remove-blueprint-smoothie');
    assert.equal(document.querySelector('[data-testid="nutrition-servings-blueprint-smoothie"]').textContent, smoothieServings);

    [...document.querySelectorAll('button')].find((button) => /Back/.test(button.textContent)).click();
    click('recipe-scrambled-eggs');
    click('select-multiple');
    click('recipe-blueprint-smoothie');
    click('recipe-blueprint-smoothie');
    click('start-cooking');
    assert.match(document.body.textContent, /3 Eggs/);
    assert.equal(document.body.textContent.includes('6 Eggs'), false);
    assert.match(document.body.textContent, /840 g Macadamia Nut Milk/);
    assert.equal(/3½ cups/.test(document.body.textContent), false);
});

