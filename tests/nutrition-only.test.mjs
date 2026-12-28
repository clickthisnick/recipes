import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('nutrition can log a recipe without opening cooking, including a half serving', async () => {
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
    document.querySelector('[data-testid="nutrition-remove-scrambled-eggs"]').click();
    assert.equal(document.querySelector('[data-testid="nutrition-servings-scrambled-eggs"]').textContent, '×0.5');
    document.querySelector('[data-testid="log-recipe-scrambled-eggs"]').click();
    assert.match(document.body.textContent, /Scrambled Eggs/);
});
