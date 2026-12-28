import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('Select shows a scalable badge only on recipes that support batch scaling', async () => {
    const { document } = await loadApp(memoryStorage());
    const smoothie = document.querySelector('[data-testid="recipe-blueprint-smoothie"]');
    const eggs = document.querySelector('[data-testid="recipe-scrambled-eggs"]');
    assert.ok(smoothie);
    assert.ok(eggs);

    const badge = smoothie.querySelector('.scale-badge');
    assert.ok(badge, 'Blueprint Smoothie should show the scalable badge');
    assert.equal(badge.classList.contains('scale-badge'), true);
    assert.match(badge.textContent, /Scalable/);
    assert.match(badge.textContent, /Supports batch scaling/);
    assert.equal(eggs.querySelector('.scale-badge'), null);

    smoothie.click();
    smoothie.click();
    const selected = document.querySelector('[data-testid="recipe-blueprint-smoothie"]');
    assert.ok(selected.querySelector('.scale-badge'));
    assert.equal(selected.querySelector('.count-badge')?.textContent, '×2');

    const lentils = document.querySelector('[data-testid="recipe-ing-black-lentils-induction"]');
    assert.ok(lentils);
    assert.equal(document.querySelector('[data-testid="recipe-ing-black-lentils-induction-195g"]'), null);
    assert.match(lentils.querySelector('.scale-badge').textContent, /3× · Scalable/);
    lentils.click();
    assert.equal(document.querySelector('[data-testid="recipe-ing-black-lentils-induction"]').querySelector('.count-badge')?.textContent, '×3');
});
