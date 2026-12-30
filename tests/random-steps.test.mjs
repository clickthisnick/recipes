import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const BLOOD = 'blueprint-longevity-drink';
const RASP = 'blueprint-longevity-drink-raspberry';
const MIX = 'Mix the glass with the handheld electric mixer until the creatine dissolves';
const CHARGE = 'Charge the handheld electric mixer';
const RINSE = 'Rinse and put away handheld electric mixer';

/** Run a cook scenario in its own process and return the JSON it prints. */
function scenario(body) {
    const script = "import { loadApp, memoryStorage } from './tests/load-app.mjs';\n" +
        "const BLOOD = 'blueprint-longevity-drink'; const RASP = 'blueprint-longevity-drink-raspberry';\n" +
        "const MIX = 'Mix the glass with the handheld electric mixer until the creatine dissolves';\n" +
        "const CHARGE = 'Charge the handheld electric mixer'; const RINSE = 'Rinse and put away handheld electric mixer';\n" +
        "const out = {};\n" + body + "\nprocess.stdout.write(JSON.stringify(out));";
    const raw = execFileSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--input-type=module', '-e', script],
        { cwd: ROOT, encoding: 'utf8' });
    return JSON.parse(raw);
}

const HELPERS = [
    "const panels = (d) => [...d.querySelectorAll('#app .panel[id^=\"step-\"]')];",
    "const byText = (d, t) => panels(d).find((p) => p.textContent.includes(t));",
    "const section = (d, t) => byText(d, t)?.closest('.cook-section')?.dataset.testid;",
    "const headings = (d) => [...d.querySelectorAll('.cook-section > h2')].map((h) => h.textContent);",
    "const badge = (d) => d.querySelector('.cook-time-badge')?.textContent;",
    "const settle = () => new Promise((r) => setTimeout(r, 0));",
    "const saved = () => JSON.parse(globalThis.localStorage.getItem('recipe-app-state'));",
    "const q = (d, id) => d.querySelector('[data-testid=\"' + id + '\"]');",
    "async function restart(d) { q(d, 'cook-restart').click(); q(d, 'cook-restart-confirm').click(); await settle(); }",
    "async function finishAll(d) { for (let n = 0; n < 40; n++) { await settle();",
    "  let p = [...d.querySelectorAll('[data-testid=\"cook-section-next\"] .panel[id^=\"step-\"]')].find((el) => !el.hidden && !el.matches('.container-step, .completed, .skipped, .step-locked'));",
    "  if (!p) { p = [...d.querySelectorAll('[data-testid=\"cook-section-timers\"] .panel[id^=\"step-\"]')].find((el) => !el.hidden); if (!p) return; }",
    "  p.click(); if (p.classList.contains('timer')) { p.click(); p.click(); } } throw new Error('not finished'); }",
    "const cooking = (ids, extra = {}) => memoryStorage({ 'recipe-app-state': JSON.stringify({ selectedRecipeIds: ids, screen: 'cooking', ...extra }) });",
].join('\n');

test('both Blueprint drinks mix with the handheld electric mixer and sometimes ask to charge it', async () => {
    await loadApp(memoryStorage());
    const app = await import('../src/file.js');
    for (const id of [BLOOD, RASP]) {
        const steps = app.recipeById(id).steps;
        const mix = steps.find((s) => s.text === MIX);
        assert.ok(mix, id);
        assert.ok(mix.equipment.includes('handheld electric mixer'), id);
        assert.ok(app.matchStepTools(mix).includes('handheld electric mixer'), id);
        assert.equal(steps.some((s) => /rubber spatula/i.test(s.text)), false, id);
        const charge = steps.find((s) => s.text === CHARGE);
        assert.ok(charge, id);
        assert.equal(charge.oneIn, 10);
        assert.equal(steps.at(-1), charge, id);
    }
    assert.equal(app.e.handheldMixer().name, 'handheld electric mixer');
    assert.equal(app.canonicalTool('Handheld electric mixer'), 'handheld electric mixer');
    assert.equal(app.randomStep(app.instruction('x'), 50).oneIn, 50);
    assert.throws(() => app.randomStep(app.instruction('x'), 0));
    assert.throws(() => app.randomStep(app.instruction('x'), 2.5));
    assert.equal(app.scale(app.recipeById(BLOOD), 2).steps.find((s) => s.text === CHARGE).oneIn, 10);
    app.setCookRandom(null);
});

test('random steps are included with probability 1/N, with N chosen per step', () => {
    const out = scenario(HELPERS + "\n" + [
        "const { document: d } = await loadApp(cooking([BLOOD, RASP]));",
        "const app = await import('./src/file.js');",
        "const charges = [BLOOD, RASP].map((id) => app.recipeById(id).steps.find((s) => s.text === CHARGE));",
        "const shown = () => charges.map((s) => !!d.getElementById('step-' + s.id));",
        "const rolls = [0.05, 0.5, 0.0999, 0.1, 0.9, 0.0];",
        "let calls = 0;",
        "app.setCookRandom(() => { calls++; return rolls.shift(); });",
        "out.seq = [];",
        "for (let n = 0; n < 3; n++) { await restart(d); out.seq.push(shown()); }",
        "out.calls = calls;",
        "charges[0].oneIn = 50; charges[1].oneIn = 2;",
        "const more = [0.019, 0.02, 0.49, 0.5];",
        "app.setCookRandom(() => more.shift());",
        "out.perStep = [];",
        "for (let n = 0; n < 2; n++) { await restart(d); out.perStep.push(shown()); }",
        "charges[0].oneIn = 1; app.setCookRandom(() => 0.999999); await restart(d); out.oneInOne = shown()[0];",
    ].join('\n'));
    assert.deepEqual(out.seq, [[true, false], [true, false], [false, true]]);
    assert.equal(out.calls, 6);
    // 1 in 50 needs a roll under 0.02; 1 in 2 needs a roll under 0.5.
    assert.deepEqual(out.perStep, [[true, true], [false, false]]);
    assert.equal(out.oneInOne, true);
});

test('the roll is saved with the session, survives Undo, and Restart rolls again', () => {
    const out = scenario(HELPERS + "\n" + [
        "const { document: d } = await loadApp(cooking([BLOOD]));",
        "const app = await import('./src/file.js');",
        "app.setCookRandom(() => 0.01); await restart(d);",
        "out.initial = !!byText(d, CHARGE); out.rolls = saved().randomStepRolls;",
        "app.setCookRandom(() => 0.99);",
        "byText(d, 'Add 1 scoop Blueprint Collagen Peptides').click(); await settle();",
        "q(d, 'cook-undo').click(); await settle();",
        "out.afterUndo = !!byText(d, CHARGE); out.rollsAfterUndo = saved().randomStepRolls;",
        "await restart(d);",
        "out.afterRestart = !!byText(d, CHARGE); out.rollsAfterRestart = saved().randomStepRolls;",
        "app.setCookRandom(() => 0.01); await restart(d); out.restartAgain = !!byText(d, CHARGE);",
    ].join('\n'));
    assert.equal(out.initial, true);
    assert.deepEqual(Object.values(out.rolls), [true]);
    assert.equal(out.afterUndo, true);
    assert.deepEqual(out.rollsAfterUndo, out.rolls);
    assert.equal(out.afterRestart, false);
    assert.deepEqual(Object.values(out.rollsAfterRestart), [false]);
    assert.equal(out.restartAgain, true);
});

test('a saved roll is reused after a reload instead of rolling again', () => {
    const ids = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e',
        "import { recipeById } from './src/file.js'; process.stdout.write(JSON.stringify(recipeById(ID).steps.map((x) => [x.id, x.text])));".replace('ID', JSON.stringify(BLOOD))],
    { cwd: ROOT, encoding: 'utf8' }));
    const chargeId = ids.find(([, text]) => text === CHARGE)[0];
    for (const included of [true, false]) {
        const out = scenario(HELPERS + "\n" + [
            "let rolls = 0; Math.random = () => { rolls++; return " + (included ? '0.99' : '0.0') + "; };",
            "const { document: d } = await loadApp(cooking([BLOOD], { randomStepRolls: { " + JSON.stringify(String(chargeId)) + ": " + included + " } }));",
            "out.shown = !!byText(d, CHARGE); out.rolls = rolls; out.saved = saved().randomStepRolls;",
            "const rinse = byText(d, RINSE); out.rinse = !!rinse;",
        ].join('\n'));
        assert.equal(out.shown, included, String(included));
        assert.equal(out.rolls, 0, 'reload must not roll again');
        assert.deepEqual(out.saved, { [chargeId]: included });
        assert.equal(out.rinse, true);
    }
});

test('an excluded random step does not block dependents, progress, time, or All done', () => {
    const results = {};
    for (const included of [true, false]) {
        results[included] = scenario(HELPERS + "\n" + [
            "const store = cooking([RASP]);",
            "const { document: d } = await loadApp(store);",
            "const app = await import('./src/file.js');",
            "const recipe = app.recipeById(RASP);",
            "const charge = recipe.steps.find((s) => s.text === CHARGE);",
            "const follower = app.instruction('Put the mixer away in the drawer'); follower.waitFor(charge); follower.recipeId = recipe.id;",
            "recipe.steps.push(follower);",
            "const timed = app.randomStep(app.timerStep('Timed random', 600), 10); timed.recipeId = recipe.id; recipe.steps.push(timed);",
            "app.setCookRandom(() => " + (included ? '0.01' : '0.99') + ");",
            "await restart(d);",
            "out.charge = !!byText(d, CHARGE); out.timed = !!byText(d, 'Timed random');",
            "out.badge = badge(d); out.future = headings(d).find((t) => t.startsWith('Future'));",
            "byText(d, 'Add 1 scoop Blueprint Longevity Mix').click(); await settle();",
            "byText(d, 'Add 1 scoop Blueprint Collagen').click(); await settle();",
            "byText(d, 'Add 1 scoop (5g)').click(); await settle();",
            "byText(d, MIX).click(); await settle();",
            "out.followerAfterMix = section(d, 'Put the mixer away in the drawer');",
            "out.rinseAfterMix = section(d, RINSE);",
            "await finishAll(d); await settle();",
            "out.allDone = !!d.querySelector('.cook-all-done');",
            "out.completed = headings(d).find((t) => t.startsWith('Completed'));",
            "out.completedTexts = [...d.querySelectorAll('.cook-completed-step')].map((p) => p.textContent);",
            "out.spatulaCleanup = panels(d).some((p) => /spatula/.test(p.textContent));",
        ].join('\n').replace('MIX', JSON.stringify(MIX)).replaceAll('RINSE', JSON.stringify(RINSE)).replaceAll('CHARGE', JSON.stringify(CHARGE)));
    }
    const on = results.true;
    const off = results.false;
    assert.equal(on.charge, true);
    assert.equal(on.timed, true);
    assert.equal(on.badge, '~10 min');
    assert.equal(on.followerAfterMix, 'cook-section-future');
    assert.equal(on.allDone, true);
    assert.equal(on.completed, 'Completed (8)');

    assert.equal(off.charge, false);
    assert.equal(off.timed, false);
    assert.equal(off.badge, '~0 min');
    // The follower waited on the excluded charge step; it now waits on what the charge step waited on.
    assert.equal(off.followerAfterMix, 'cook-section-next');
    assert.equal(off.rinseAfterMix, 'cook-section-next');
    assert.equal(off.allDone, true);
    assert.equal(off.completed, 'Completed (6)');
    assert.ok(off.completedTexts.some((t) => t.includes(RINSE)));
    assert.equal(off.completedTexts.some((t) => t.includes(CHARGE)), false);
    assert.equal(on.spatulaCleanup || off.spatulaCleanup, false);
});
