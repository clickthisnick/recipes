import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('scalable recipes multiply for cooking, while nutrition servings can change on their own', async () => {
    const { document } = await loadApp(memoryStorage());
    const click = (id) => document.querySelector(`[data-testid="${id}"]`).click();

    click('recipe-scrambled-eggs');
    click('recipe-scrambled-eggs');
    click('recipe-blueprint-smoothie');
    click('recipe-blueprint-smoothie');
    click('start-cooking');
    assert.match(document.body.textContent, /3 Eggs/);
    assert.equal(document.body.textContent.includes('6 Eggs'), false);
    assert.match(document.body.textContent, /3½ cups Macadamia Nut Milk/);
    click('cook-add-blueprint-smoothie');
    assert.equal(document.querySelector('[data-testid="cook-servings-blueprint-smoothie"]').textContent, '×3');
    assert.match(document.body.textContent, /5¼ cups Macadamia Nut Milk/);

    [...document.querySelectorAll('button')].find((button) => /Back/.test(button.textContent)).click();
    click('open-nutrition');
    assert.equal(document.querySelector('[data-testid="nutrition-servings-blueprint-smoothie"]').textContent, '×3');
    click('nutrition-remove-blueprint-smoothie');
    click('nutrition-remove-blueprint-smoothie');
    click('nutrition-remove-blueprint-smoothie');
    click('nutrition-remove-blueprint-smoothie');
    click('nutrition-remove-blueprint-smoothie');
    assert.equal(document.querySelector('[data-testid="nutrition-servings-blueprint-smoothie"]').textContent, '×0.5');

    click('nutrition-add-scrambled-eggs');
    click('nutrition-add-scrambled-eggs');
    assert.equal(document.querySelector('[data-testid="nutrition-servings-scrambled-eggs"]').textContent, '×2');

    [...document.querySelectorAll('button')].find((button) => /Back/.test(button.textContent)).click();
    click('start-cooking');
    assert.match(document.body.textContent, /3 Eggs/);
    assert.equal(document.body.textContent.includes('6 Eggs'), false);
    assert.equal(document.querySelector('[data-testid="cook-servings-blueprint-smoothie"]').textContent, '×3');
    assert.match(document.body.textContent, /5¼ cups Macadamia Nut Milk/);
});

