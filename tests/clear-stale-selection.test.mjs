import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('tapping a new recipe replaces the previous selection unless multi-select is on', async () => {
    const { document } = await loadApp(memoryStorage());
    document.querySelector('[data-testid="recipe-super-veggie"]').click();
    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();
    const selected = [...document.querySelectorAll('.recipe-btn.selected')];
    assert.equal(selected.length, 1);
    assert.match(selected[0].textContent, /Scrambled Eggs/);
    assert.equal(selected[0].getAttribute('aria-pressed'), 'true');
    assert.match(document.querySelector('[data-testid="selection-bar"]').textContent, /1 selected ·/);
    document.querySelector('[data-testid="start-cooking"]').click();
    assert.match(document.body.textContent, /Scrambled Eggs/);
    assert.equal(document.body.textContent.includes('Super Veggie'), false);

    document.querySelector('[data-testid="cook-more-actions"]').click();
    document.querySelector('[data-testid="cook-restart"]').click();
    document.querySelector('[data-testid="cook-restart-confirm"]').click();
    assert.match(document.body.textContent, /Scrambled Eggs/);

    document.querySelector('[data-testid="back-top"]').click();
    assert.equal(document.querySelectorAll('.recipe-btn.selected').length, 0);

    document.querySelector('[data-testid="recipe-super-veggie"]').click();
    document.querySelector('[data-testid="select-multiple"]').click();
    assert.equal(document.querySelector('[data-testid="select-multiple"]').getAttribute('aria-pressed'), 'true');
    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();
    assert.equal(document.querySelectorAll('.recipe-btn.selected').length, 2);
    assert.match(document.querySelector('[data-testid="selection-count"]').textContent, /2 selected/);
    document.querySelector('[data-testid="clear-selection"]').click();
    assert.equal(document.querySelectorAll('.recipe-btn.selected').length, 0);
});
