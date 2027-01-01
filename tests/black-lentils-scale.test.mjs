import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('unified induction black lentils keep the original 1× and 3× batches', async () => {
    const { document } = await loadApp(memoryStorage());
    const { recipeById } = await import('../src/file.js');
    const recipe = recipeById('ing-black-lentils-induction');
    assert.ok(recipe);
    assert.equal(recipeById('ing-black-lentils-induction-195g'), recipe);
    assert.equal(recipe.scalable, true);
    assert.deepEqual(recipe.allowedScales, [1, 3]);
    assert.equal(recipe.defaultScale, 3);
    assert.equal(recipe.stepsByScale?.[1] != null, true);
    assert.equal(recipe.stepsByScale?.[3] != null, true);

    const click = (id) => document.querySelector(`[data-testid="${id}"]`).click();
    const text = () => document.body.textContent;

    assert.equal(document.querySelector('[data-testid="recipe-ing-black-lentils-induction-195g"]'), null);
    const card = document.querySelector('[data-testid="recipe-ing-black-lentils-induction"]');
    assert.match(card.querySelector('.scale-badge').textContent, /3× · Scalable/);

    click('recipe-ing-black-lentils-induction');
    assert.equal(card.querySelector('.count-badge')?.textContent ?? document.querySelector('[data-testid="recipe-ing-black-lentils-induction"]').querySelector('.count-badge')?.textContent, '×3');

    click('go-shopping');
    assert.match(text(), /135g Black Lentils|135 g Black Lentils/);
    assert.match(text(), /18 fl oz Water|18 fl oz/);
    assert.equal(/24 fl oz/.test(text()), false);

    [...document.querySelectorAll('button')].find((button) => /Back/.test(button.textContent)).click();
    click('open-nutrition');
    assert.equal(document.querySelector('[data-testid="nutrition-servings-ing-black-lentils-induction"]').textContent, '×3');
    click('nutrition-remove-ing-black-lentils-induction');
    assert.equal(document.querySelector('[data-testid="nutrition-servings-ing-black-lentils-induction"]').textContent, '×1');
    assert.equal(document.querySelector('[data-testid="nutrition-add-ing-black-lentils-induction"]').getAttribute('aria-disabled'), 'false');
    click('nutrition-add-ing-black-lentils-induction');
    assert.equal(document.querySelector('[data-testid="nutrition-servings-ing-black-lentils-induction"]').textContent, '×3');
    assert.equal(document.querySelector('[data-testid="nutrition-add-ing-black-lentils-induction"]').getAttribute('aria-disabled'), 'true');

    [...document.querySelectorAll('button')].find((button) => /Back/.test(button.textContent)).click();
    click('start-cooking');
    assert.equal(document.querySelector('[data-testid="cook-servings-ing-black-lentils-induction"]').textContent, '×3');
    assert.match(text(), /135g dry lentils/);
    assert.match(text(), /18 fl oz Water|18 fl oz/);
    assert.match(text(), /Set induction stovetop to 215°/);
    assert.match(text(), /Cook lentils/);
    assert.equal([...document.querySelectorAll('.timer-duration-badge')].some((badge) => badge.textContent === '21m'), true);
    assert.equal([...document.querySelectorAll('.timer-duration-badge')].some((badge) => badge.textContent === '24m'), false);
    assert.equal(document.querySelector('[data-testid="cook-add-ing-black-lentils-induction"]').getAttribute('aria-disabled'), 'true');

    click('cook-remove-ing-black-lentils-induction');
    assert.equal(document.querySelector('[data-testid="cook-servings-ing-black-lentils-induction"]').textContent, '×1');
    assert.match(text(), /45g dry lentils/);
    assert.match(text(), /15 fl oz Water|15 fl oz/);
    assert.match(text(), /Set induction stovetop to 215°/);
    assert.equal([...document.querySelectorAll('.timer-duration-badge')].some((badge) => badge.textContent === '21m'), true);
    assert.equal([...document.querySelectorAll('.timer-duration-badge')].some((badge) => badge.textContent === '24m'), false);
    assert.equal(document.querySelector('[data-testid="cook-remove-ing-black-lentils-induction"]').getAttribute('aria-label'), 'Remove Black Lentils (Induction Stovetop)');
    assert.equal(/2×/.test(document.querySelector('[data-testid="cook-servings-ing-black-lentils-induction"]').textContent), false);

    click('cook-add-ing-black-lentils-induction');
    assert.equal(document.querySelector('[data-testid="cook-servings-ing-black-lentils-induction"]').textContent, '×3');
    assert.equal([...document.querySelectorAll('.timer-duration-badge')].some((badge) => badge.textContent === '21m'), true);
    assert.equal([...document.querySelectorAll('.timer-duration-badge')].some((badge) => badge.textContent === '24m'), false);

    [...document.querySelectorAll('button')].find((button) => /Back/.test(button.textContent)).click();
    document.querySelector('[data-testid="clear-selection"]')?.click();
    const smoothie = document.querySelector('[data-testid="recipe-blueprint-smoothie"]');
    smoothie.click();
    smoothie.click();
    document.querySelector('[data-testid="start-cooking"]').click();
    assert.equal(document.querySelector('[data-testid="cook-servings-blueprint-smoothie"]').textContent, '×2');
    document.querySelector('[data-testid="cook-add-blueprint-smoothie"]').click();
    assert.equal(document.querySelector('[data-testid="cook-servings-blueprint-smoothie"]').textContent, '×3');
});
