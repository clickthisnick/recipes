import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('Goodles uses reusable parallel stirring timers and cleans up the rubber spatula', async () => {
    const storage = memoryStorage({
        'recipe-app-state': JSON.stringify({ selectedRecipeIds: ['goodles-noodles'], screen: 'cooking' }),
    });
    const { document } = await loadApp(storage);
    const app = await import('../src/file.js');
    const recipe = app.recipeById('goodles-noodles');
    const ingredients = [...app.walkSteps(recipe.steps)].flatMap((step) => step.ingredients || []);
    assert.equal(ingredients.find((ing) => ing.name === 'Unsalted Butter').quantity, 1.5);
    assert.equal(ingredients.find((ing) => ing.name === 'Water').quantity, 30);
    const boil = recipe.steps.find((step) => /Bring water to a boil/.test(step.text));
    assert.equal(boil.durationSeconds, 10 * 60 + 10);
    const timers = recipe.steps.filter((s) => s.periodicStir?.role === 'timer');
    const stirs = recipe.steps.filter((s) => s.periodicStir?.role === 'stir');
    assert.deepEqual(timers.map((s) => s.durationSeconds), [135, 270, 405]);
    const done = recipe.steps.find((s) => s.periodicStir?.role === 'done');
    assert.equal(done.durationSeconds, 540);
    assert.equal(recipe.steps.some((s) => s.periodicStir?.role === 'stir' && s.periodicStir.index === 3 && recipe.steps[recipe.steps.indexOf(s) + 1] === done), true);
    assert.equal(recipe.steps.some((s) => s.type === 'gate'), false);
    const final = recipe.steps.filter((s) => s.text === 'Stir the pot with a rubber spatula').at(-1);
    assert.deepEqual(final.equipment, ['pot', 'rubber spatula']);
    assert.equal(final.ingredients.length, 3);
    for (const [index, stir] of stirs.entries()) {
        assert.deepEqual(stir.equipment, ['pot', 'rubber spatula']);
        assert.equal(recipe.steps[recipe.steps.indexOf(timers[index]) + 1], stir);
    }
    const equipment = new Set([...app.walkSteps(recipe.steps)].flatMap((s) => s.equipment ?? []));
    assert.ok(equipment.has('rubber spatula'));
    const pot = app.e.pot();
    assert.equal(pot.stir().text, 'Stir pot');
    assert.deepEqual(pot.stir().equipment, ['pot']);
    assert.equal(app.e.bowl().stirWithSpatula().text, 'Stir the bowl with a rubber spatula');
    assert.throws(() => pot.cookWithPeriodicStirs('Cook', 60, 0));
    assert.throws(() => pot.cookWithPeriodicStirs('Cook', 0, 2));
    const pan = app.e.pan().cookWithPeriodicStirs('Cook', 120, 2, 350, 700);
    assert.equal(pan[0].temperature, 350);
    assert.equal(pan[2].wattage, 700);
    const oneStir = app.e.pan().cookWithPeriodicStirs('Cook', 120, 1);
    assert.equal(oneStir[0].durationSeconds, 60);
    assert.equal(oneStir.at(-1).periodicStir.role, 'done');
    assert.equal(oneStir.at(-1).durationSeconds, 120);
    assert.equal(oneStir.filter((s) => s.periodicStir.role === 'stir').length, 1);
    const scaled = app.scale(recipe, 2);
    assert.deepEqual(scaled.steps.filter((s) => s.periodicStir).map((s) => s.periodicStir), recipe.steps.filter((s) => s.periodicStir).map((s) => s.periodicStir));
    assert.deepEqual(app.matchStepTools(app.instruction('Use a silicone spatula')), ['spatula']);

    const panel = (s) => typeof s === 'string' ? document.getElementById(s) : document.getElementById(`step-${s.id}`);
    const section = (s) => panel(s).closest('.cook-section')?.dataset.testid;
    const cleaner = () => [...document.querySelectorAll('#app .panel[id^="step-"]')].find((p) => p.textContent.includes('Clean and put away rubber spatula'));
    const click = (s) => {
        const p = typeof s?.click === 'function' ? s : panel(s);
        assert.ok(p);
        p.click();
    };
    const undo = () => document.querySelector('[data-testid="cook-undo"]').click();
    const settle = () => new Promise((r) => setTimeout(r, 0));
    const advance = async (target) => {
        for (let n = 0; n < 30; n++) {
            await settle();
            if (section(target) === 'cook-section-next') return;
            const p = [...document.querySelectorAll('[data-testid="cook-section-next"] .panel[id^="step-"]')]
                .find((el) => !el.hidden && !el.matches('.container-step, .completed, .skipped'));
            assert.ok(p, 'available next step');
            p.classList.remove('step-locked');
            p.click();
            if (p.classList.contains('timer')) { p.click(); p.click(); p.click(); }
        }
        assert.fail('could not advance');
    };
    await settle();
    assert.ok(panel(timers[1]).hidden);
    await advance(timers[0]);
    click(timers[0]);
    for (const timer of timers) assert.equal(section(timer), 'cook-section-timers');
    undo();
    await settle();
    assert.equal(section(timers[0]), 'cook-section-next');
    assert.ok(panel(timers[1]).hidden);
    click(timers[0]);

    for (const [index, timer] of timers.entries()) {
        click(timer); click(timer); click(timer);
        await settle();
        assert.ok(panel(timer).classList.contains('skipped'));
        assert.equal(panel(stirs[index]).hidden, true);
        assert.equal([...document.querySelectorAll('[data-testid="cook-section-next"] .panel')].some((el) => /Stir the pot/.test(el.textContent) && !el.hidden), false);
        if (index === 0) {
            undo();
            await settle();
            assert.equal(section(timer), 'cook-section-timers');
            click(timer); click(timer); click(timer);
            await settle();
        }
        assert.equal(cleaner().closest('.cook-section').dataset.testid, 'cook-section-future');
    }
    const donePanel = panel(done);
    assert.ok(donePanel);
    donePanel.classList.remove('step-locked');
    click(done);
    click(done);
    click(done);
    await settle();
    await advance(final);
    click(final);
    await settle();
    assert.equal(cleaner().closest('.cook-section').dataset.testid, 'cook-section-next');
    cleaner().click();
    undo();
    undo();
    await settle();
    assert.equal(section(final), 'cook-section-next');
    assert.equal(cleaner().closest('.cook-section').dataset.testid, 'cook-section-future');
});
