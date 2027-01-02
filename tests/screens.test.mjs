import assert from 'node:assert/strict';
import test from 'node:test';
import { parseHTML } from 'linkedom';

test('the recipe screens render from the select list through cooking', async () => {
    const { document, window } = parseHTML('<!doctype html><html><head></head><body></body></html>');
    globalThis.document = document;
    globalThis.window = window;
    for (const key of [
        'HTMLElement',
        'HTMLButtonElement',
        'HTMLInputElement',
        'HTMLSelectElement',
        'Document',
        'Node',
        'Event',
    ]) {
        if (window[key]) globalThis[key] = window[key];
    }
    window.setTimeout = (fn) => {
        fn();
        return 1;
    };
    window.clearTimeout = () => {};
    window.setInterval = () => 1;
    window.clearInterval = () => {};
    window.location = { origin: 'http://localhost:3000', pathname: '/main.html', search: '', hash: '' };
    globalThis.MutationObserver = class {
        observe() {}
        disconnect() {}
    };
    document.modelContext = {
        registerTool() {
            return Promise.resolve();
        },
    };

    const app = await import('../src/file.js');
    document.dispatchEvent(new window.Event('DOMContentLoaded'));

    assert.equal(document.title, 'Recipes');
    const recipe = document.querySelector('[data-testid="recipe-scrambled-eggs"]');
    assert.ok(recipe);
    recipe.click();
    assert.equal(document.querySelectorAll('.recipe-btn.selected').length, 1);

    const open = (id) => document.querySelector(`[data-testid="${id}"]`).click();
    const back = () =>
        [...document.querySelectorAll('button')].find((button) => /Back/.test(button.textContent)).click();
    const startOver = () => {
        const backBtn = [...document.querySelectorAll('button')].find((button) => /Back/.test(button.textContent));
        if (backBtn) backBtn.click();
        document.querySelector('[data-testid="clear-selection"]')?.click();
        const search = document.querySelector('#recipe-search');
        if (search) {
            search.value = '';
            search.dispatchEvent(new window.Event('input', { bubbles: true }));
        }
    };
    const heading = () => document.querySelector('h1, h2').textContent;

    open('go-shopping');
    assert.match(heading(), /Shopping/);
    startOver();
    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();

    open('open-nutrition');
    assert.match(heading(), /Nutrition/);
    startOver();
    document.querySelector('[data-testid="open-nutrition"]').click();
    assert.match(heading(), /Nutrition/);
    assert.ok(document.querySelector('[data-testid="nutrition-recipe-search"]'));
    assert.ok(document.querySelector('[data-testid="nutrition-main-table"]'));
    startOver();
    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();

    open('open-plan');
    assert.match(heading(), /Day Planner/);
    back();
    assert.match(heading(), /Recipes/);
    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();

    open('start-cooking');
    assert.equal(document.querySelector('#app h1'), null);
    assert.equal(document.title, 'Cooking | Recipes');
    assert.ok(document.querySelectorAll('.panel').length > 1);
    const eggPreheat = [...document.querySelectorAll('.panel')].find((panel) =>
        panel.textContent.includes('Preheat Nuwave pan to 300°'),
    );
    assert.equal(eggPreheat.querySelector('.timer-duration-badge').textContent, '2m');

    startOver();
    document.querySelector('[data-testid="recipe-pan-seared-chicken-sausage"]').click();
    open('start-cooking');
    const sausagePreheat = [...document.querySelectorAll('.panel')].find((panel) =>
        panel.textContent.includes('Preheat Nuwave pan to 350°'),
    );
    assert.equal(sausagePreheat.querySelector('.timer-duration-badge').textContent, '2m');

    startOver();
    document.querySelector('[data-testid="recipe-steakhouse-roasted-vegetables"]').click();
    open('start-cooking');
    const ovenPreheat = [...document.querySelectorAll('.panel')].find((panel) =>
        panel.textContent.includes('Preheat oven to 450°'),
    );
    assert.equal(ovenPreheat.querySelector('.timer-duration-badge').textContent, '15m');

    startOver();
    assert.match(heading(), /Recipes/);
    document.querySelector('[data-testid="recipe-goodles-noodles"]').click();
    open('start-cooking');
    assert.equal(document.querySelector('#app h1'), null);
    assert.equal(document.title, 'Cooking | Recipes');
    const cooking = document.body.textContent;
    assert.match(cooking, /30 ounces Water/);
    assert.match(cooking, /1.5 tbsp Unsalted Butter|1½ tbsp Unsalted Butter/);
    assert.match(cooking, /Bring water to a boil in pot \(575°\) Estimated ~10 min 10 sec/);
    assert.match(cooking, /macaroni only; set the cheese packet aside/);
    assert.match(cooking, /Cook the macaroni, stirring occasionally/);
    const badges = [...document.querySelectorAll('.timer-duration-badge')].map((badge) => badge.textContent);
    assert.ok(badges.includes('10m 10s'));
    assert.ok(badges.includes('9m'));
    assert.equal(cooking.includes('32 ounces'), false);
    assert.equal(cooking.includes('20 ounces'), false);

    startOver();
    document.querySelector('[data-testid="recipe-blueprint-smoothie"]').click();
    open('start-cooking');
    assert.ok(
        document.body.textContent.includes(
            `Write today's date: ${app.formatTodayDate()} on the Macadamia Nut Milk bottle with a Sharpie`,
        ),
    );
    assert.match(document.body.textContent, /420 g Macadamia Nut Milk/);
    assert.equal(/1¾ cups/.test(document.body.textContent), false);
    assert.match(document.body.textContent, /1 inch of headspace/);

    const cookRecipe = (id, query) => {
        startOver();
        if (query) {
            const toggle = document.querySelector('.show-hidden-toggle');
            if (toggle?.textContent.startsWith('Show hidden recipes')) toggle.click();
            const search = document.querySelector('#recipe-search');
            search.value = query;
            search.dispatchEvent(new window.Event('input', { bubbles: true }));
        }
        const button = document.querySelector(`[data-testid="recipe-${id}"]`);
        assert.ok(button, id);
        button.click();
        open('start-cooking');
    };
    const showsLabel = (days, opts) => {
        const label = app.formatUseByLabel(days, opts);
        assert.ok(document.body.textContent.includes(label), label);
        return label;
    };

    const coolsBeforePortion = (portionText) => {
        const cooking = document.body.textContent;
        const coolAt = cooking.indexOf('Let lentils cool before portioning');
        const portionAt = cooking.indexOf(portionText);
        assert.ok(coolAt !== -1 && portionAt !== -1 && coolAt < portionAt, portionText);
        const coolTimer = [...document.querySelectorAll('.panel')].find((panel) =>
            panel.textContent.includes('Let lentils cool before portioning'),
        );
        assert.equal(coolTimer.querySelector('.timer-duration-badge').textContent, '15m');
        const steps = [...document.querySelectorAll('#app .panel[id^="step-"]')].filter(
            (panel) => !panel.classList.contains('sound-check-btn'),
        );
        assert.ok(steps.length > 0);
        for (const step of steps) {
            assert.equal(step.querySelectorAll('.step-ings, .step-ing-pill, .step-ing-more').length, 0, step.textContent);
        }
    };

    cookRecipe('ing-black-lentils-induction');
    const lentilBatch = document.body.textContent;
    const lentilLabel = showsLabel(3);
    coolsBeforePortion('Portion cooked lentils into thirds');
    assert.deepEqual(
        [...document.querySelectorAll('.container-children .panel')].map((panel) => panel.textContent),
        ['135 g Black Lentils', '~18 fl oz Water'],
    );
    assert.match(lentilBatch, /135g Black Lentils|135 g Black Lentils|135g/);
    assert.ok(lentilBatch.indexOf('Portion cooked lentils into thirds') < lentilBatch.indexOf(lentilLabel));
    assert.ok(lentilBatch.indexOf(lentilLabel) < lentilBatch.indexOf('Rinse pot'));
    document.querySelector('[data-testid="cook-remove-ing-black-lentils-induction"]').click();
    coolsBeforePortion('Portion the cooked lentils (about 114g)');
    showsLabel(3);
    assert.deepEqual(
        [...document.querySelectorAll('.container-children .panel')].map((panel) => panel.textContent),
        ['45 g Black Lentils', '~15 fl oz Water'],
    );

    cookRecipe('ing-black-lentils-induction-130g', '90g');
    const half = document.body.textContent;
    const halfLabel = showsLabel(3);
    coolsBeforePortion('Portion cooked lentils in half');
    assert.ok(half.indexOf('Portion cooked lentils in half') < half.indexOf(halfLabel));
    cookRecipe('ing-black-lentils-gas', 'Gas Stovetop');
    coolsBeforePortion('Portion the cooked lentils (about 114g)');
    showsLabel(3);

    cookRecipe('cranberry-sauce-serves-24');
    const cranberry = document.body.textContent;
    const cranberryLabel = showsLabel(10);
    assert.ok(cranberry.indexOf('Portion into containers') < cranberry.indexOf(cranberryLabel));

    cookRecipe('shelf-stable-vanilla-chip-chewy-granola-bars');
    const bars = document.body.textContent;
    const barLabel = showsLabel(14);
    assert.ok(bars.indexOf('Cut into 10 equal bars') < bars.indexOf(barLabel));

    cookRecipe('taco-ames-hot-sauce');
    const sauce = document.body.textContent;
    const sauceLabel = showsLabel(14);
    assert.ok(sauce.indexOf('cap and refrigerate') < sauce.indexOf(sauceLabel));

    cookRecipe('quinoa-falafel');
    const falafel = document.body.textContent;
    const falafelPlan = app.recipeById('quinoa-falafel').steps.map((step) => step.text).join('\n');
    const falafelLabel = showsLabel(4, { freezerMonths: 1 });
    const preheatAt = falafel.indexOf('Preheat oven to 375°');
    const bakeAt = falafel.indexOf('Bake until golden and set');
    assert.ok(preheatAt !== -1 && preheatAt < bakeAt);
    assert.ok(falafel.includes(falafelLabel));
    assert.ok(falafelPlan.indexOf('Bake until golden and set') < falafelPlan.indexOf('Label:'));
    const falafelPreheat = [...document.querySelectorAll('.panel')].find((panel) =>
        panel.textContent.includes('Preheat oven to 375°'),
    );
    assert.equal(falafelPreheat.querySelector('.timer-duration-badge').textContent, '15m');
    const golden = [...document.querySelectorAll('.gate-question')].find((el) =>
        el.textContent.includes('edges golden'),
    );
    assert.equal(golden.querySelector('a'), null);

    const showsTarget = (id, sentence) => {
        cookRecipe(id);
        const gate = [...document.querySelectorAll('.gate-question')].find((el) => el.textContent.includes(sentence));
        assert.ok(gate, sentence);
        const link = gate.querySelector('a');
        assert.equal(link.textContent, 'Meat temperature chart');
        assert.equal(link.target, '_blank');
        assert.ok(link.getAttribute('href') === 'meatTemp.html' || link.href.endsWith('meatTemp.html'));
        link.click();
    };
    showsTarget('pan-seared-chicken-sausage', 'Are the sausages at least 165°F in the center?');
    showsTarget('nuwave-chicken-thighs', 'Is the thickest thigh at least 175°F?');
    showsTarget('nuwave-pork-shoulder', 'Is the pork at 195–205°F in the center?');

    cookRecipe('abbot-pea-protein-spaghetti');
    const simmer = [...document.querySelectorAll('.panel')].find((panel) =>
        panel.textContent.includes('Simmer sauce with sausage'),
    );
    assert.equal(simmer.querySelector('.timer-duration-badge').textContent, '5m');

    startOver();
    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();
    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();
    open('start-cooking');
    assert.match(document.body.textContent, /3 Eggs/);
    assert.equal(document.body.textContent.includes('6 Eggs'), false);
    assert.match(document.body.textContent, /1½ tsp Extra Virgin Olive Oil/);
    back();
    assert.match(heading(), /Recipes/);
    assert.equal(document.querySelectorAll('.recipe-btn.selected').length, 0);

    startOver();
    document.querySelector('[data-testid="recipe-blueprint-smoothie"]').click();
    document.querySelector('[data-testid="recipe-blueprint-smoothie"]').click();
    open('start-cooking');
    assert.match(document.body.textContent, /840 g Macadamia Nut Milk/);
    assert.equal(/3½ cups/.test(document.body.textContent), false);
    document.querySelector('[data-testid="cook-add-blueprint-smoothie"]').click();
    assert.match(document.querySelector('[data-testid="cook-servings-blueprint-smoothie"]').textContent, /×3/);
    back();
});
