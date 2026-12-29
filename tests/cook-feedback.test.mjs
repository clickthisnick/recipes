import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('estimated values generate checks, save by recipe and scale, and support Undo', async () => {
    const storage = memoryStorage({
        'recipe-app-state': JSON.stringify({ selectedRecipeIds: ['ing-black-lentils-induction'], nutritionServings: { 'ing-black-lentils-induction': 1 }, screen: 'cooking' }),
    });
    const { document } = await loadApp(storage);
    const app = await import('../src/file.js');
    const id = 'ing-black-lentils-induction';
    const recipe = app.recipeById(id);
    for (const steps of [recipe.stepsByScale[1], recipe.stepsByScale[3],
        app.recipeById('ing-black-lentils-induction-130g').steps, app.recipeById('ing-black-lentils-gas').steps]) {
        const strain = steps.find((s) => s.text.startsWith('Strain '));
        const lid = steps.find((s) => s.text.startsWith('Place the lid'));
        if (lid) {
            assert.equal(lid.text, "Place the lid on the pot, slid slightly to one side so there's a small gap (about a finger's width) at the edge for steam to escape.");
            assert.equal(lid.equipment.length, 1);
            assert.equal(lid.equipment[0], strain.equipment[0]);
        }
        const checks = steps.filter((s) => s.type === 'feedback');
        assert.equal(checks.length, 1);
        assert.equal(steps[steps.indexOf(strain) + 1], checks[0]);
        assert.equal(checks[0].text, 'Check estimates');
        assert.deepEqual(checks[0].waitForIds, [strain.id]);
        assert.deepEqual(checks[0].estimateQuestions.map((q) => q.question), ['Check: leftover water?', 'Lentils done?']);
    }
    for (const steps of [recipe.stepsByScale[1], recipe.stepsByScale[3], app.recipeById('ing-black-lentils-induction-130g').steps]) {
        assert.equal(steps.filter((s) => s.text.startsWith("Place the lid on the pot, slid slightly")).length, 1);
        assert.equal(steps.some((s) => s.text === 'Place lid fully on pot'), false);
    }
    assert.equal(app.recipeById('scrambled-eggs').steps.some((s) => s.type === 'feedback'), false);

    const drain = app.instruction('Drain rice');
    const custom = app.createRecipe('custom-estimate', 'Custom estimate', [
        app.Timer.set(5, 'm', 'Cook rice', { estimate: true, checkAfter: drain }), drain,
    ]);
    assert.deepEqual(custom.steps.map((s) => s.type), ['timer', 'instruction', 'feedback']);
    assert.deepEqual(custom.steps[2].estimateQuestions.map((q) => q.question), ['Rice done?']);

    const steps = recipe.stepsByScale[1];
    const check = steps.find((s) => s.type === 'feedback');
    const panel = () => document.getElementById(`step-${check.id}`);
    const settle = () => new Promise((r) => setTimeout(r, 0));
    const water = [...document.querySelectorAll('.container-children .panel')].find((p) => p.textContent.includes('Water'));
    assert.equal(water.textContent, '~15 fl oz Water');
    const cook = steps.find((s) => s.text === 'Cook lentils');
    assert.match(document.getElementById(`step-${cook.id}`).textContent, /Cook lentils \(est\.\)/);
    panel().querySelector('button').click();
    assert.equal(storage.getItem('recipe-cook-feedback'), null);

    for (let n = 0; n < 30 && panel().closest('.cook-section').dataset.testid !== 'cook-section-next'; n++) {
        let moved = false;
        for (const p of document.querySelectorAll('[data-testid="cook-section-next"] .panel[id^="step-"]')) {
            if (p.hidden || p.matches('.container-step, .completed, .skipped, .step-locked')) continue;
            p.click();
            if (p.classList.contains('timer')) { p.click(); p.click(); p.click(); }
            moved = true;
            break;
        }
        await settle();
        assert.ok(moved);
    }
    const choose = (text) => [...panel().querySelectorAll('button')].find((b) => b.textContent === text).click();
    panel().click();
    assert.equal(panel().classList.contains('completed'), false);
    choose('A lot');
    assert.equal(panel().classList.contains('completed'), false);
    choose('Just right');
    assert.equal(panel().classList.contains('completed'), true);
    const saved = JSON.parse(storage.getItem('recipe-cook-feedback'));
    assert.deepEqual(Object.keys(saved), [`${id}:1`]);
    assert.deepEqual(saved[`${id}:1`].answers.map((a) => a.answer), ['A lot', 'Just right']);
    assert.ok(!Number.isNaN(Date.parse(saved[`${id}:1`].date)));

    const el = (key) => document.querySelector(`[data-testid="${key}"]`);
    el('cook-restart').click();
    el('cook-restart-confirm').click();
    assert.equal(el('cook-feedback-last').textContent, 'Last time: a lot of leftover water, just right');

    // Answer again, then undo to restore the previous result.
    for (let n = 0; n < 30 && panel().closest('.cook-section').dataset.testid !== 'cook-section-next'; n++) {
        const p = [...document.querySelectorAll('[data-testid="cook-section-next"] .panel[id^="step-"]')]
            .find((p) => !p.hidden && !p.matches('.container-step, .completed, .skipped, .step-locked'));
        assert.ok(p);
        p.click();
        if (p.classList.contains('timer')) { p.click(); p.click(); p.click(); }
        await settle();
    }
    choose('None');
    choose('Mushy');
    assert.equal(JSON.parse(storage.getItem('recipe-cook-feedback'))[`${id}:1`].answers[0].answer, 'None');
    el('cook-undo').click();
    assert.equal(panel().closest('.cook-section').dataset.testid, 'cook-section-next');
    assert.deepEqual(JSON.parse(storage.getItem('recipe-cook-feedback')), saved);
});
