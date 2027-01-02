import assert from 'node:assert/strict';
import test from 'node:test';
import { e, matchStepTools, recipeById, walkSteps } from '../src/file.js';

test('recipes use shared stirring steps while preserving cooking times and heat', () => {
    const abbot = recipeById('abbot-pea-protein-spaghetti');
    const abbotTimers = abbot.steps.filter((s) => s.periodicStir?.role === 'timer');
    assert.deepEqual(abbotTimers.map((s) => s.durationSeconds), [280, 560]);
    assert.equal(abbot.steps.find((s) => s.periodicStir?.role === 'done').durationSeconds, 840);
    for (const timer of abbotTimers) assert.match(timer.text, /^Cook spaghetti \(7°\)/);

    const nuwave = recipeById('spaghetti-nuwave-pan');
    const nuwaveTimers = nuwave.steps.filter((s) => s.periodicStir?.role === 'timer');
    assert.deepEqual(nuwaveTimers.map((s) => [s.durationSeconds, s.temperature, s.wattage]),
        [156, 312, 468, 624].map((seconds) => [seconds, 575, 1500]));
    assert.deepEqual(
        [nuwave.steps.find((s) => s.periodicStir?.role === 'done').durationSeconds, 575, 1500],
        [780, 575, 1500],
    );
    const tongs = nuwave.steps.filter((s) => s.periodicStir?.role === 'stir');
    assert.equal(tongs.length, 4);
    for (const stir of tongs) {
        assert.equal(stir.text, 'Stir the Nuwave pan with tongs');
        assert.deepEqual(stir.equipment, ['Nuwave pan', 'tongs']);
        assert.ok(matchStepTools(stir).includes('tongs'));
        assert.equal(matchStepTools(stir).includes('rubber spatula'), false);
    }

    const expected = {
        'abbot-pea-protein-spaghetti': ['Stir the pot with a rubber spatula', 'Stir the pot with a rubber spatula'],
        'quinoa-falafel': ['Stir the small bowl with a rubber spatula into a smooth paste', 'Stir the mixing bowl with a rubber spatula into a textured dough'],
        'blue-zones-basil-pesto-veggie-bowl': ['Stir the bowl with a rubber spatula'],
    };
    for (const [id, texts] of Object.entries(expected)) {
        const steps = [...walkSteps(recipeById(id).steps)].filter((s) => s.text.startsWith('Stir the '));
        assert.deepEqual(steps.map((s) => s.text), texts, id);
        for (const step of steps) assert.ok(step.equipment.includes('rubber spatula'), id);
    }

    const pot = e.pot();
    const extra = e.bowl();
    const steps = pot.cookWithPeriodicStirs('Cook', 120, 2, 200, [extra], e.tongs());
    assert.equal(steps[1].text, 'Stir the pot with tongs');
    assert.deepEqual(steps[0].equipment, ['pot', 'bowl']);
    const pan = e.pan().cookWithPeriodicStirs('Cook', 120, 2, 300, 700, [extra], e.tongs());
    assert.deepEqual(pan[0].equipment, ['Nuwave pan', 'bowl']);
    assert.equal(pan[1].text, 'Stir the Nuwave pan with tongs');
    assert.equal(pot.stirWithSpatula({ utensil: e.pan() }).text, 'Stir the pot with a Nuwave pan');
});
