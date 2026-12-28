import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('nutrition can log a recipe without opening cooking, and trash at ×1 removes it', async () => {
    const { document, window } = await loadApp(memoryStorage());
    document.querySelector('[data-testid="open-nutrition"]').click();
    const search = document.querySelector('#nutrition-recipe-search');
    search.value = 'Scrambled';
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    const add = [...document.querySelectorAll('.suggestion-add-btn')].find((button) =>
        button.parentElement.textContent.includes('Scrambled Eggs'),
    );
    assert.ok(add);
    add.click();
    assert.equal(document.querySelector('[data-testid="nutrition-servings-scrambled-eggs"]').textContent, '×1');
    const trash = document.querySelector('[data-testid="nutrition-remove-scrambled-eggs"]');
    assert.equal(trash.getAttribute('aria-label'), 'Remove Scrambled Eggs (NuWave, Stainless Steel)');
    assert.ok(trash.querySelector('svg'));
    trash.click();
    assert.equal(document.querySelector('[data-testid="nutrition-row-scrambled-eggs"]'), null);
});
