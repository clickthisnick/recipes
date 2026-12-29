import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

function backs(document) {
    return {
        top: document.querySelector('[data-testid="back-top"]'),
        bottom: document.querySelector('[data-testid="back-bottom"]'),
    };
}

function assertRecipeBacks(document) {
    const { top, bottom } = backs(document);
    assert.ok(top, 'top Back button');
    assert.ok(bottom, 'bottom Back button');
    assert.match(top.textContent, /Back/);
    assert.match(bottom.textContent, /Back/);
    const buttons = [...document.querySelectorAll('button')];
    assert.ok(buttons.indexOf(top) < buttons.indexOf(bottom));
    const app = document.querySelector('#app');
    if (app.classList.contains('cook-screen')) {
        const topBar = document.querySelector('[data-testid="cook-top-bar"]');
        const bottomBar = document.querySelector('[data-testid="cook-bottom-bar"]');
        assert.equal(app.querySelector('h1'), null);
        assert.equal(app.firstElementChild, topBar);
        assert.equal(topBar.contains(top), true);
        assert.equal(app.lastElementChild, bottomBar);
        assert.equal(bottomBar.contains(bottom), true);
    } else {
        const heading = app.querySelector('h1');
        assert.equal(app.firstElementChild, heading);
        assert.equal(heading.nextElementSibling, top);
        assert.equal(app.lastElementChild, bottom);
    }
}

test('recipe views keep a working Back button at the top and the bottom', async () => {
    const { document } = await loadApp(memoryStorage());
    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();

    document.querySelector('[data-testid="start-cooking"]').click();
    assert.equal(document.querySelector('#app h1'), null);
    assert.equal(document.title, 'Cooking | Recipes');
    assertRecipeBacks(document);
    document.querySelector('[data-testid="back-top"]').click();
    assert.match(document.querySelector('h1').textContent, /Recipes/);

    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    document.querySelector('[data-testid="back-bottom"]').click();
    assert.match(document.querySelector('h1').textContent, /Recipes/);

    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();
    document.querySelector('[data-testid="go-shopping"]').click();
    assert.match(document.querySelector('h1').textContent, /Shopping/);
    assertRecipeBacks(document);
    document.querySelector('[data-testid="back-bottom"]').click();
    assert.match(document.querySelector('h1').textContent, /Recipes/);

    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();
    document.querySelector('[data-testid="open-nutrition"]').click();
    assert.match(document.querySelector('h1').textContent, /Nutrition/);
    assertRecipeBacks(document);
    document.querySelector('[data-testid="back-top"]').click();
    assert.match(document.querySelector('h1').textContent, /Recipes/);

    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();
    document.querySelector('[data-testid="open-plan"]').click();
    assert.match(document.querySelector('h1').textContent, /Day Planner/);
    assertRecipeBacks(document);
    document.querySelector('[data-testid="back-top"]').click();
    assert.match(document.querySelector('h1').textContent, /Recipes/);

    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();
    const prep = document.querySelector('[data-testid="open-prep"]');
    if (prep) {
        prep.click();
        assert.match(document.querySelector('h1').textContent, /Prep/);
        assertRecipeBacks(document);
        document.querySelector('[data-testid="back-bottom"]').click();
        assert.match(document.querySelector('h1').textContent, /Recipes/);
        document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();
    }

    document.querySelector('[data-testid="add-ingredient"]').click();
    assert.match(document.querySelector('h1').textContent, /Add an ingredient/);
    assertRecipeBacks(document);
    document.querySelector('[data-testid="back-top"]').click();
    assert.match(document.querySelector('h1').textContent, /Recipes/);
});
