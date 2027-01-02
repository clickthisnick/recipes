import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('lowest quantity turns minus into a trash button that removes the recipe', async () => {
    const { document } = await loadApp(memoryStorage());
    const app = await import('../src/file.js');
    const el = (id) => document.querySelector(`[data-testid="${id}"]`);
    const click = (id) => {
        const target = el(id);
        assert.ok(target, id);
        target.click();
    };
    const trash = (control, recipe) => {
        const button = el(control);
        assert.ok(button, control);
        assert.equal(button.classList.contains('nutrition-trash-btn'), true, control);
        assert.ok(button.querySelector('svg'), control);
        assert.equal(button.getAttribute('aria-label'), `Remove ${app.recipeById(recipe).name}`);
        assert.notEqual(button.getAttribute('aria-disabled'), 'true');
    };
    const minus = (control) => {
        const button = el(control);
        assert.ok(button, control);
        assert.equal(button.classList.contains('nutrition-trash-btn'), false, control);
        assert.equal(button.querySelector('svg'), null, control);
        assert.ok(button.textContent.startsWith('−'), control);
    };

    minus('remove-serving-scrambled-eggs');
    for (const id of ['scrambled-eggs', 'blueprint-smoothie', 'ing-black-lentils-induction']) {
        click(`recipe-${id}`);
        if (id === 'ing-black-lentils-induction') {
            minus(`remove-serving-${id}`);
            click(`remove-serving-${id}`);
        }
        trash(`remove-serving-${id}`, id);
        click(`remove-serving-${id}`);
        assert.equal(app.getServings(id), 0);
        minus('remove-serving-' + id);
    }

    const smoothie = 'blueprint-smoothie';
    const lentils = 'ing-black-lentils-induction';
    click(`recipe-${smoothie}`);
    click(`recipe-${smoothie}`);
    click('select-multiple');
    click(`recipe-${lentils}`);
    click('start-cooking');
    minus(`cook-remove-${smoothie}`);
    click(`cook-remove-${smoothie}`);
    trash(`cook-remove-${smoothie}`, smoothie);
    click(`cook-remove-${smoothie}`);
    assert.equal(app.getServings(smoothie), 0);
    assert.equal(app.getServings(lentils), 3);

    minus(`cook-remove-${lentils}`);
    click(`cook-remove-${lentils}`);
    trash(`cook-remove-${lentils}`, lentils);
    click(`cook-add-${lentils}`);
    minus(`cook-remove-${lentils}`);
    click(`cook-remove-${lentils}`);
    click(`cook-remove-${lentils}`);
    assert.equal(app.getServings(lentils), 0);
    assert.equal(document.querySelector('h1')?.textContent, 'Recipes');

    click(`recipe-${lentils}`);
    click(`remove-serving-${lentils}`);
    click('open-nutrition');
    trash(`nutrition-remove-${lentils}`, lentils);
    click(`nutrition-remove-${lentils}`);
    assert.equal(app.getServings(lentils), 0);
});

test('nutrition ingredient exclusion uses trash and restores the ingredient with plus', () => {
    const click = (selector) => {
        const target = document.querySelector(selector);
        assert.ok(target, selector);
        target.click();
    };
    click('[data-testid="back-top"]');
    document.querySelector('[data-testid="clear-selection"]')?.click();
    click('[data-testid="recipe-scrambled-eggs"]');
    click('[data-testid="open-nutrition"]');
    click('[data-testid="nutrition-toggle-recipe:scrambled-eggs"]');

    const toggle = () => [...document.querySelectorAll('.nutrition-group-ingredient')].find((row) => {
        const kcal = Number((row.querySelector('.nutrition-group-kcal')?.textContent ?? '').replace(/[^\d.]/g, ''));
        return kcal > 0;
    })?.querySelector('.nutrition-ingredient-toggle');
    assert.ok(toggle());
    assert.ok(toggle().classList.contains('nutrition-trash-btn'));
    assert.ok(toggle().querySelector('svg'));
    assert.match(toggle().textContent, /Remove .* from /);
    const calories = Number(document.querySelector('[data-testid="nutrition-total-row"] td').textContent);

    toggle().click();
    assert.ok(document.querySelector('.nutrition-group-removed'));
    assert.match(document.querySelector('[data-testid^="nutrition-row-"]').textContent, /Modified/);
    assert.ok(Number(document.querySelector('[data-testid="nutrition-total-row"] td').textContent) < calories);

    document.querySelector('.nutrition-restore-btn').click();
    assert.ok(toggle().querySelector('svg'));
    assert.equal(Number(document.querySelector('[data-testid="nutrition-total-row"] td').textContent), calories);

    click('[data-testid="back-top"]');
    click('[data-testid="go-shopping"]');
    assert.equal(
        [...document.querySelectorAll('#app button')].some((button) => /^[−-](\s|$)/.test(button.firstChild?.textContent?.trim() ?? '')),
        false,
        'Shopping has no additional minus controls that remove items',
    );
});
