import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('Super Veggie can skip lentil steps when the lentils are already made', async () => {
    const { document, window } = await loadApp(memoryStorage());
    document.querySelector('[data-testid="recipe-super-veggie"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();

    const checkbox = document.querySelector('[data-testid="prepared-check-super-veggie-lentils"]');
    assert.ok(checkbox);
    assert.equal(checkbox.checked, false);
    assert.match(document.body.textContent, /I already have the lentils made/);
    assert.match(document.body.textContent, /Wait 8 minutes after the lentils start simmering/);
    assert.match(document.body.textContent, /Simmer the lentils on the stove/);

    checkbox.checked = true;
    checkbox.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(document.body.textContent.includes('Wait 8 minutes after the lentils start simmering'), false);
    assert.equal(document.body.textContent.includes('Simmer the lentils on the stove'), false);
    assert.equal(document.body.textContent.includes('Drain 45 g Black Lentils'), false);
    assert.match(document.body.textContent, /grate .* into your already-cooked lentils .* and stir in .* Hemp Seed/);
    assert.match(document.body.textContent, /Add your already-cooked lentils with the ginger and hemp seeds \(about 150 g cooked\) to the pan/);
    assert.match(document.body.textContent, /Get out the kitchen scale/);
    assert.ok(document.querySelector('[data-testid="prepared-check-super-veggie-lentils"]'));

    const step = [...document.querySelectorAll('.panel')].find((panel) => panel.textContent.includes('Preheat') || panel.textContent.includes('Weigh'));
    assert.ok(step);
    step.click();
    assert.equal(document.querySelector('[data-testid="prepared-super-veggie"]'), null);
    assert.match(document.body.textContent, /Add your already-cooked lentils with the ginger and hemp seeds \(about 150 g cooked\) to the pan/);

    document.querySelector('[data-testid="back-top"]').click();
    document.querySelector('[data-testid="recipe-super-veggie"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    const again = document.querySelector('[data-testid="prepared-check-super-veggie-lentils"]');
    assert.ok(again);
    assert.equal(again.checked, false);
    assert.match(document.body.textContent, /Wait 8 minutes after the lentils start simmering/);

    document.querySelector('[data-testid="back-top"]').click();
    document.querySelector('[data-testid="clear-selection"]')?.click();
    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    assert.equal(document.querySelector('.prepared-components'), null);
    assert.equal(document.body.textContent.includes('I already have the'), false);
});
