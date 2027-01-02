import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

function fillSearch(document, window, value) {
    const search = document.querySelector('#nutrition-recipe-search');
    search.value = value;
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
}

test('nutrition groups a recipe, marks edits, and resets without changing the recipe', async () => {
    const { document, window } = await loadApp(memoryStorage());
    document.querySelector('[data-testid="open-nutrition"]').click();
    fillSearch(document, window, 'Super Veggie');
    document.querySelector('[data-testid="nutrition-add-recipe-super-veggie"]').click();

    const header = document.querySelector('[data-testid="nutrition-row-super-veggie"]');
    assert.ok(header);
    assert.match(header.textContent, /Super Veggie/);
    assert.match(header.textContent, /Recipe/);
    assert.equal(document.querySelector('[data-testid="nutrition-toggle-recipe:super-veggie"]').getAttribute('aria-expanded'), 'false');
    assert.equal(document.querySelector('[data-testid^="nutrition-group-ing-super-veggie-"]'), null);
    document.querySelector('[data-testid="nutrition-toggle-recipe:super-veggie"]').click();
    const ingredient = document.querySelector('[data-testid^="nutrition-group-ing-super-veggie-"]');
    assert.ok(ingredient);
    const before = document.querySelector('[data-testid="nutrition-total-row"]').textContent;

    document.querySelector('[data-testid^="nutrition-exclude-super-veggie-"]').click();
    assert.match(document.querySelector('[data-testid="nutrition-row-super-veggie"]').textContent, /Modified/);
    assert.ok(document.querySelector('.nutrition-group-removed'));
    assert.ok(document.querySelector('[data-testid^="nutrition-restore-super-veggie-"]'));
    assert.notEqual(document.querySelector('[data-testid="nutrition-total-row"]').textContent, before);

    document.querySelector('[data-testid="nutrition-add-to-super-veggie"]').click();
    assert.match(document.querySelector('[data-testid="nutrition-add-target"]').textContent, /Super Veggie/);
    fillSearch(document, window, 'Almonds');
    const almond = document.querySelector('[data-testid^="tracker-add-"]');
    assert.ok(almond);
    almond.click();
    assert.ok(document.querySelector('.nutrition-group-added'));
    assert.match(document.body.textContent, /Added/);

    document.querySelector('[data-testid="nutrition-reset-super-veggie"]').click();
    const dialog = document.querySelector('[data-testid="nutrition-reset-dialog"]');
    assert.ok(dialog);
    dialog.returnValue = 'reset';
    dialog.dispatchEvent(new window.Event('close'));
    assert.equal(document.querySelector('[data-testid="nutrition-row-super-veggie"]').textContent.includes('Modified'), false);
    assert.equal(document.querySelector('[data-testid="nutrition-total-row"]').textContent, before);

    fillSearch(document, window, 'Daily Blueprint');
    document.querySelector('[data-testid="nutrition-add-bundle-daily-blueprint"]').click();
    const bundleHeader = document.querySelector('[data-testid="nutrition-row-bundle-daily-blueprint"]');
    assert.ok(bundleHeader);
    assert.match(bundleHeader.textContent, /Daily Blueprint/);
    assert.match(bundleHeader.textContent, /Bundle/);
    assert.equal(document.querySelector('[data-testid="nutrition-toggle-bundle:daily-blueprint"]').getAttribute('aria-expanded'), 'false');
    assert.equal(document.querySelector('[data-testid="nutrition-row-blueprint-smoothie"]'), null);
    document.querySelector('[data-testid="nutrition-toggle-bundle:daily-blueprint"]').click();
    assert.ok(document.querySelector('[data-testid="nutrition-row-blueprint-smoothie"]'));
    assert.equal(document.querySelector('[data-testid^="nutrition-group-ing-blueprint-smoothie-"]'), null);
    document.querySelector('[data-testid="nutrition-toggle-recipe:blueprint-smoothie"]').click();
    assert.ok(document.querySelector('[data-testid^="nutrition-group-ing-blueprint-smoothie-"]'));
});
