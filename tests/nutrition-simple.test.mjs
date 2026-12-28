import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

function headers(table) {
    return [...table.querySelectorAll('thead th')].map((cell) => cell.textContent);
}

function totalCells(document) {
    return [...document.querySelector('[data-testid="nutrition-total-row"]').querySelectorAll('td')].map(
        (cell) => cell.textContent,
    );
}

test('nutrition shows a four-metric table, collapsed advanced metrics, and add/search servings', async () => {
    const { document, window } = await loadApp(memoryStorage());
    document.querySelector('[data-testid="open-nutrition"]').click();

    const table = document.querySelector('[data-testid="nutrition-main-table"]');
    assert.ok(table);
    assert.deepEqual(headers(table), ['Item', 'Calories', 'Protein', 'Carbs', 'Fat']);
    assert.equal(document.querySelector('[data-testid="nutrition-total-row"]').textContent.includes('Total'), true);
    assert.deepEqual(totalCells(document), ['0', '0', '0', '0']);

    const advanced = document.querySelector('[data-testid="nutrition-advanced"]');
    assert.ok(advanced);
    assert.equal(advanced.open, false);
    assert.match(advanced.querySelector('summary').textContent, /Advanced metrics/);
    advanced.open = true;
    advanced.dispatchEvent(new window.Event('toggle'));
    assert.equal(advanced.open, true);
    assert.match(advanced.textContent, /Fiber/);
    assert.match(advanced.textContent, /Sodium/);
    assert.match(advanced.textContent, /% DV/);

    const fillSearch = (value) => {
        const search = document.querySelector('#nutrition-recipe-search');
        search.value = value;
        search.dispatchEvent(new window.Event('input', { bubbles: true }));
    };
    fillSearch('Scrambled');
    document.querySelector('[data-testid="nutrition-add-recipe-scrambled-eggs"]').click();
    const eggs = [...document.querySelector('[data-testid="nutrition-row-scrambled-eggs"]').querySelectorAll('td')].map(
        (cell) => cell.textContent,
    );
    assert.ok(Number(eggs[0]) > 0);
    assert.deepEqual(totalCells(document), eggs);

    document.querySelector('[data-testid="nutrition-add-scrambled-eggs"]').click();
    assert.equal(document.querySelector('[data-testid="nutrition-servings-scrambled-eggs"]').textContent, '×2');
    const scaled = [...document.querySelector('[data-testid="nutrition-row-scrambled-eggs"]').querySelectorAll('td')].map(
        (cell) => Number(cell.textContent),
    );
    assert.ok(scaled[0] > Number(eggs[0]));

    fillSearch('almond');
    const almondAdd = document.querySelector('[data-testid="tracker-add-product:almond"]');
    assert.ok(almondAdd);
    almondAdd.click();
    assert.ok(document.querySelector('[data-testid="nutrition-row-product:almond"]'));
    const withAlmond = totalCells(document).map(Number);
    assert.ok(withAlmond[0] > scaled[0]);

    document.querySelector('[data-testid="tracker-plus-product:almond"]').click();
    document.querySelector('[data-testid="tracker-minus-product:almond"]').click();
    document.querySelector('[data-testid="tracker-minus-product:almond"]').click();
    assert.equal(document.querySelector('[data-testid="nutrition-row-product:almond"]'), null);

    document.querySelector('[data-testid="nutrition-remove-scrambled-eggs"]').click();
    document.querySelector('[data-testid="nutrition-remove-scrambled-eggs"]').click();
    assert.equal(document.querySelector('[data-testid="nutrition-row-scrambled-eggs"]'), null);
    assert.deepEqual(totalCells(document), ['0', '0', '0', '0']);
    assert.equal(document.querySelector('[data-testid="nutrition-advanced"]').open, true);

    fillSearch('Sea Salt');
    const saltAdd = document.querySelector('[data-testid="nutrition-add-ingredient-seaSalt"]');
    assert.ok(saltAdd);
    saltAdd.click();
    assert.match(document.querySelector('[data-testid="nutrition-main-table"]').textContent, /Sea Salt/);
});
