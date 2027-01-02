import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

function flipToggle(document, window) {
    const input = document.querySelector('[data-testid="volume-equivalent-toggle"]');
    assert.ok(input);
    input.checked = !input.checked;
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
}

test('volume equivalents stay hidden until the app-wide toggle is on, then persist', async () => {
    const storage = memoryStorage();
    const { document, window } = await loadApp(storage);

    const homeToggle = document.querySelector('[data-testid="volume-equivalent-toggle"]');
    assert.ok(homeToggle);
    assert.equal(homeToggle.checked, false);
    assert.equal(storage.getItem('recipe-show-volume-equivalents'), null);

    document.querySelector('[data-testid="recipe-macadamia-vanilla-coffee"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    const cookOff = document.body.textContent;
    assert.match(cookOff, /237 g Brewed Coffee/);
    assert.match(cookOff, /60 g Macadamia Nut Milk/);
    assert.match(cookOff, /4 g Allulose \(granulated\)/);
    assert.match(cookOff, /1.05 g Vanilla Extract/);
    assert.equal(/≈/.test(cookOff), false);

    flipToggle(document, window);
    assert.equal(storage.getItem('recipe-show-volume-equivalents'), 'true');
    const cookOn = document.body.textContent;
    assert.match(cookOn, /237 g Brewed Coffee \(≈ 1 cup\)/);
    assert.match(cookOn, /60 g Macadamia Nut Milk \(≈ ¼ cup\)/);
    assert.match(cookOn, /4 g Allulose \(granulated\) \(≈ 1 tsp\)/);
    assert.match(cookOn, /1.05 g Vanilla Extract \(≈ ¼ tsp\)/);

    document.querySelector('[data-testid="back-top"]').click();
    document.querySelector('[data-testid="recipe-blueprint-smoothie"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    assert.equal(document.querySelector('[data-testid="volume-equivalent-toggle"]').checked, true);
    assert.match(document.body.textContent, /420 g Macadamia Nut Milk \(≈ 1¾ cups\)/);
    assert.match(document.body.textContent, /70 g Antioxidant Berry Blend \(≈ ½ cup\)/);
    assert.match(document.body.textContent, /31.88 g Kale \(≈ ½ cup\)/);

    document.querySelector('[data-testid="back-top"]').click();
    document.querySelector('[data-testid="recipe-super-veggie"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    assert.match(document.body.textContent, /45 g Black Lentils \(≈ ¼ cup\)/);
    assert.match(document.body.textContent, /3 g Ginger Root/);
    assert.equal(/3 g Ginger Root \(≈/.test(document.body.textContent), false);
    assert.match(document.body.textContent, /250 g Broccoli/);
    assert.equal(/250 g Broccoli \(≈/.test(document.body.textContent), false);

    document.querySelector('[data-testid="back-top"]').click();
    document.querySelector('[data-testid="recipe-goodles-noodles"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    const checkbox = document.querySelector('[data-testid="milk-swap-check-goodles-noodles"]');
    checkbox.checked = true;
    checkbox.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.match(document.body.textContent, /60 g Macadamia Nut Milk \(≈ ¼ cup\)/);

    document.querySelector('[data-testid="back-top"]').click();
    assert.equal(document.querySelector('[data-testid="volume-equivalent-toggle"]').checked, true);
    flipToggle(document, window);
    assert.equal(storage.getItem('recipe-show-volume-equivalents'), 'false');
    document.querySelector('[data-testid="recipe-goodles-noodles"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    const swapOff = document.querySelector('[data-testid="milk-swap-check-goodles-noodles"]');
    swapOff.checked = true;
    swapOff.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.match(document.body.textContent, /60 g Macadamia Nut Milk/);
    assert.equal(/¼ cup/.test(document.body.textContent), false);

    document.querySelector('[data-testid="back-top"]').click();
    document.querySelector('[data-testid="recipe-macadamia-vanilla-coffee"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    assert.equal(/≈/.test(document.body.textContent), false);
    assert.match(document.body.textContent, /60 g Macadamia Nut Milk/);
});
