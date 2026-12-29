import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('search excludes hidden recipes and counts hidden matches until unhidden', async () => {
    const { document, window } = await loadApp(memoryStorage());
    const toggle = () => document.querySelector('.show-hidden-toggle');
    const shown = (id) => document.querySelector(`[data-testid="recipe-${id}"]`) !== null;
    const search = (value) => {
        const input = document.querySelector('#recipe-search');
        input.value = value;
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
    };
    const hidden = ['ing-black-lentils-induction-130g', 'ing-black-lentils-gas'];

    assert.equal(toggle().textContent, 'Show hidden recipes');
    search('BLACK LENTILS');
    assert.equal(shown('ing-black-lentils-induction'), true);
    for (const id of hidden) assert.equal(shown(id), false);
    assert.equal(toggle().textContent, 'Show hidden recipes (2)');

    toggle().click();
    assert.equal(toggle().textContent, 'Hide hidden recipes');
    assert.equal(shown('ing-black-lentils-induction'), true);
    for (const id of hidden) assert.equal(shown(id), true);

    toggle().click();
    for (const id of hidden) assert.equal(shown(id), false);
    assert.equal(toggle().textContent, 'Show hidden recipes (2)');

    search('Gas Stovetop');
    assert.equal(shown('ing-black-lentils-gas'), false);
    assert.equal(toggle().textContent, 'Show hidden recipes (1)');
    assert.match(document.querySelector('#recipe-list').textContent, /No recipes found/);

    search('scrambled eggs');
    assert.equal(shown('scrambled-eggs'), true);
    assert.equal(toggle().textContent, 'Show hidden recipes');

    search('no such recipe xyz');
    assert.equal(toggle().textContent, 'Show hidden recipes');
    search('');
    assert.equal(toggle().textContent, 'Show hidden recipes');
    for (const id of hidden) assert.equal(shown(id), false);
    toggle().click();
    for (const id of hidden) assert.equal(shown(id), true);
});
