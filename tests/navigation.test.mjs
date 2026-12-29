import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

function heading(document) {
    return document.querySelector('h1')?.textContent ?? '';
}

function href(window) {
    return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

test('in-app navigation writes the screen into the URL and Back/Forward restore it', async () => {
    const { document, window } = await loadApp(memoryStorage());
    assert.match(heading(document), /Recipes/);
    assert.equal(window.location.hash, '');

    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();
    document.querySelector('[data-testid="open-plan"]').click();
    assert.match(heading(document), /Day Planner/);
    assert.equal(window.location.hash, '#plan');
    assert.equal(window.history.state.screen, 'plan');

    window.history.back();
    assert.match(heading(document), /Recipes/);
    assert.equal(window.location.hash, '');

    window.history.forward();
    assert.match(heading(document), /Day Planner/);
    assert.equal(window.location.hash, '#plan');

    document.querySelector('[data-testid="back-top"]').click();
    assert.match(heading(document), /Recipes/);
    assert.equal(window.location.hash, '');

    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();
    document.querySelector('[data-testid="go-shopping"]').click();
    assert.match(heading(document), /Shopping/);
    assert.equal(window.location.hash, '#shopping');

    document.querySelector('[data-testid="back-top"]').click();
    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    assert.equal(document.querySelector('#app h1'), null);
    assert.equal(document.title, 'Cooking | Recipes');
    assert.equal(window.location.hash, '#cooking');

    document.querySelector('[data-testid="back-top"]').click();
    document.querySelector('[data-testid="open-nutrition"]').click();
    assert.match(heading(document), /Nutrition/);
    assert.equal(window.location.hash, '#nutrition');

    document.querySelector('[data-testid="back-top"]').click();
    document.querySelector('[data-testid="add-ingredient"]').click();
    assert.match(heading(document), /Add an ingredient/);
    assert.equal(window.location.hash, '#add-ingredient');
    assert.match(href(window), /#add-ingredient/);
});
