import assert from 'node:assert/strict';
import test from 'node:test';
import {
    Timer,
    cleanup,
    convertUnits,
    convertWithDensity,
    createRecipe,
    e,
    formatIngredient,
    donenessTemps,
    formatTodayDate,
    formatUseByLabel,
    generateCleanupLabels,
    getSelectedRecipes,
    getServings,
    i,
    info,
    instruction,
    isHhmm,
    normalizePlanConfig,
    prep,
    prepOnly,
    recipeById,
    scale,
    schedulePlan,
    subscribeAndSavePercent,
    time,
    timerStep,
    u,
    useByLabel,
    walkSteps,
} from '../src/file.js';

test('clock strings and plan config keep only blocks the planner can use', () => {
    assert.equal(isHhmm('23:59'), true);
    assert.equal(isHhmm('24:00'), false);
    assert.equal(isHhmm('7:00'), false);
    assert.equal(isHhmm(700), false);
    const fallback = normalizePlanConfig(null);
    assert.equal(fallback.blocks.length, 5);
    assert.equal(normalizePlanConfig({ caloriesCutoff: '08:00' }).blocks.length, 5);
    const dropped = normalizePlanConfig({
        blocks: [null, { id: 'bad', start: '01:00', end: '02:00', type: 'nope' }],
        caloriesCutoff: '99:00',
    });
    assert.equal(dropped.blocks[0].start, '07:00');
    assert.equal(dropped.caloriesCutoff, '14:00');
});

test('subscribe and save uses the highest tier and units convert within a cluster', () => {
    assert.equal(subscribeAndSavePercent({}), undefined);
    assert.equal(subscribeAndSavePercent({ subscribeAndSave10: true }), 10);
    assert.equal(subscribeAndSavePercent({ subscribeAndSave5: true }), 5);
    assert.equal(convertUnits(2, 'cup', 'cup'), 2);
    assert.equal(time.hours(1), 3600);
    assert.equal(convertWithDensity(1, 'cup', 'g', { tbsp: { to: { name: 'cup' }, factor: 1 / 16 } }), null);
});

test('ingredient text covers unnamed units and counted items', () => {
    assert.equal(formatIngredient({ name: 'Pinch' }), 'Pinch');
    assert.equal(formatIngredient({ name: 'Egg', quantity: 2, unit: u.unit }), '2 Eggs');
    assert.equal(formatIngredient({ name: 'Egg', quantity: 1, unit: u.unit }), '1 Egg');
    assert.equal(formatIngredient({ name: 'Cherry', quantity: 3, unit: u.unit }), '3 Cherries');
    assert.equal(
        formatIngredient({ name: 'Chicken Thighs (Boneless Skinless)', quantity: 2, unit: u.unit }),
        '2 Chicken Thighs (Boneless Skinless)',
    );
    assert.equal(formatIngredient({ name: 'Water', quantity: 7.111111111111111, unit: u.cup }), '7.11 cups Water');
    assert.equal(formatIngredient({ name: 'Water', quantity: 3, unit: u.cup }), '3 cups Water');
});

test('step builders chain dependencies and date labels land after the last use', () => {
    const first = instruction('crack');
    const second = instruction('whisk').waitFor(first);
    second.startWhen(first);
    assert.deepEqual(second.waitForIds, [first.id]);
    assert.deepEqual(second.startWhenIds, [first.id]);
    assert.equal(prep('soak').prep, true);
    assert.equal(prepOnly('portion').prepOnly, true);
    assert.equal(Timer.set(1, 'h', 'rest').durationSeconds, 3600);
    assert.equal(Timer.gate('set?', 30, 's').type, 'gate');
    assert.match(cleanup('pan').text, /pan/);
    assert.equal(info('note', { linkRecipeId: 'scrambled-eggs' }).type, 'info');
    const milk = i.macadamiaNutMilk(1, u.cup);
    milk.requiresDateLabel = true;
    assert.match(generateCleanupLabels([milk], { [milk.name]: 'Label the jar' })[0].text, /Label the jar/);
    const heat = timerStep('heat milk', 60, { ingredients: [milk], equipment: ['pan'] });
    const recipe = createRecipe('label-test', 'Label test', [heat]);
    assert.equal(recipe.steps.length, 2);
    assert.equal(
        recipe.steps[1].text,
        `Write today's date: ${formatTodayDate()} on the Macadamia Nut Milk bottle with a Sharpie`,
    );
    assert.deepEqual(
        [...walkSteps(recipe.steps)].map((step) => step.type),
        ['timer', 'instruction'],
    );
});

test('formatTodayDate prints the local calendar date', () => {
    assert.equal(formatTodayDate(new Date(2026, 10, 28, 12)), 'Sat, Nov 28, 2026');
    assert.equal(formatTodayDate(new Date(2026, 0, 1, 0, 30)), 'Thu, Jan 1, 2026');
});

test('a use-by label is today plus fridge life, read when the step is shown', () => {
    const saturday = new Date(2026, 10, 28, 12);
    assert.equal(formatUseByLabel(3, { now: saturday }), 'Label: made Sat, Nov 28, 2026, use by Tue, Dec 1, 2026');
    assert.equal(
        formatUseByLabel(4, { freezerMonths: 1, now: saturday }),
        'Label: made Sat, Nov 28, 2026, use by Wed, Dec 2, 2026 in the fridge or Mon, Dec 28, 2026 in the freezer',
    );
    const monthEnd = new Date(2026, 0, 31, 12);
    assert.equal(
        formatUseByLabel(4, { freezerMonths: 1, now: monthEnd }),
        `Label: made ${formatTodayDate(monthEnd)}, use by ${formatTodayDate(new Date(2026, 1, 4, 12))} in the fridge or ${formatTodayDate(new Date(2026, 1, 28, 12))} in the freezer`,
    );

    const RealDate = Date;
    let now = Date.UTC(2026, 10, 28, 15);
    class ClockDate extends RealDate {
        /** @param {...unknown} args */
        constructor(...args) {
            super(...(args.length === 0 ? [now] : args));
        }

        /** @returns {number} */
        static now() {
            return now;
        }
    }
    globalThis.Date = ClockDate;
    try {
        const step = useByLabel(3);
        assert.equal(step.text, 'Label: made Sat, Nov 28, 2026, use by Tue, Dec 1, 2026');
        now = Date.UTC(2026, 10, 29, 15);
        assert.equal(step.text, 'Label: made Sun, Nov 29, 2026, use by Wed, Dec 2, 2026');
    } finally {
        globalThis.Date = RealDate;
    }
});

test('a doneness gate cites the shared table and links the meat chart', () => {
    assert.equal(donenessTemps.chicken, '165°F');
    assert.equal(donenessTemps.chickenThighs, '175°F');
    assert.equal(donenessTemps.porkShoulder, '195–205°F');
    const gate = Timer.gate('Are the sausages at least {temp} in the center?', 2, 'm', { doneness: 'chicken' });
    assert.equal(gate.text, 'Are the sausages at least 165°F in the center?');
    assert.equal(gate.href, 'meatTemp.html');
    assert.equal(gate.doneness, 'chicken');
    assert.equal(
        Timer.gate('Is the thickest thigh at least {temp}?', 2, 'm', { doneness: 'chickenThighs' }).text,
        'Is the thickest thigh at least 175°F?',
    );
    assert.equal(
        Timer.gate('Is the pork at {temp} in the center?', 15, 'm', { doneness: 'porkShoulder' }).text,
        'Is the pork at 195–205°F in the center?',
    );
    assert.equal(Timer.gate('set?', 30, 's').href, undefined);
    assert.throws(() => Timer.gate('Ready?', 1, 'm', { doneness: 'tofu' }), /Unknown doneness target/);
    assert.throws(() => Timer.gate('Ready?', 1, 'm', { doneness: 'chicken' }), /missing \{temp\}/);
});

test('a date label reads today when the step is shown', () => {
    const saturday = Date.UTC(2026, 10, 28, 15);
    const sunday = Date.UTC(2026, 10, 29, 15);
    const RealDate = Date;
    let now = saturday;
    class ClockDate extends RealDate {
        /** @param {...unknown} args */
        constructor(...args) {
            super(...(args.length === 0 ? [now] : args));
        }

        /** @returns {number} */
        static now() {
            return now;
        }
    }
    globalThis.Date = ClockDate;
    try {
        const milk = i.macadamiaNutMilk(1, u.cup);
        const step = generateCleanupLabels([milk])[0];
        assert.equal(
            step.text,
            "Write today's date: Sat, Nov 28, 2026 on the Macadamia Nut Milk bottle with a Sharpie",
        );
        now = sunday;
        assert.equal(
            step.text,
            "Write today's date: Sun, Nov 29, 2026 on the Macadamia Nut Milk bottle with a Sharpie",
        );
    } finally {
        globalThis.Date = RealDate;
    }
});

test('the NuWave pan preheats in 2 minutes and other appliances stay at 15', () => {
    const pan = e.pan();
    const step = pan.preheat(350);
    assert.equal(pan.targetTemp, 350);
    assert.equal(step.text, 'Preheat Nuwave pan to 350° (700W)');
    assert.equal(step.durationSeconds, time.minutes(2));
    assert.equal(e.pan().preheat(300).durationSeconds, time.minutes(2));
    assert.equal(e.pan().preheat(400).durationSeconds, time.minutes(2));
    assert.equal(e.oven().preheat(450).durationSeconds, time.minutes(15));
    assert.equal(e.pot().preheat(215).durationSeconds, time.minutes(15));
    assert.equal(e.toasterOven().preheat(350).durationSeconds, time.minutes(15));
});

test('an empty selection reports no servings', () => {
    assert.equal(getServings('not-selected'), 0);
    assert.deepEqual(getSelectedRecipes(), []);
});

test('a recipe with nowhere to sit stays unscheduled', () => {
    const result = schedulePlan(
        {
            blocks: [{ id: 'away', start: '08:00', end: '12:00', type: 'away' }],
            caloriesCutoff: '14:00',
        },
        [{ recipe: { id: 'lunch', name: 'Lunch', steps: [], portable: false, planMinutes: 20 }, count: 1 }],
    );
    assert.deepEqual(result.scheduled, []);
    assert.equal(result.unscheduled.length, 1);
    const zero = schedulePlan(
        {
            blocks: [{ id: 'home', start: '08:00', end: '09:00', type: 'home' }],
            caloriesCutoff: '14:00',
        },
        [{ recipe: { id: 'note', name: 'Note', steps: [], portable: false }, count: 2 }],
    );
    assert.equal(zero.scheduled.length, 1);
    assert.equal(zero.scheduled[0].count, 2);
});

test('pot boilWater times a real timer from heat and ounces', () => {
    const pot = e.pot();
    const calibrated = pot.boilWater(575, 21);
    assert.equal(calibrated.type, 'timer');
    assert.equal(calibrated.durationSeconds, 7 * 60);
    assert.deepEqual(calibrated.equipment, ['pot']);
    assert.equal(calibrated.text, 'Bring water to a boil in pot (575°) ~7 min');
    assert.equal(calibrated.text.includes('Estimated'), false);

    const goodles = pot.boilWater(575, 20);
    assert.equal(goodles.durationSeconds, 6 * 60 + 40);
    assert.equal(goodles.text, 'Bring water to a boil in pot (575°) Estimated ~6 min 40 sec');

    const moreWater = pot.boilWater(575, 32);
    assert.equal(moreWater.durationSeconds, 10 * 60 + 40);
    assert.equal(moreWater.text, 'Bring water to a boil in pot (575°) Estimated ~10 min 40 sec');

    const cooler = pot.boilWater(450, 21);
    assert.equal(cooler.durationSeconds, 9 * 60 + 18);
    assert.equal(cooler.text, 'Bring water to a boil in pot (450°) Estimated ~9 min 18 sec');

    const labeled = e.pot('6-quart pot').boilWater(575, 48);
    assert.equal(labeled.durationSeconds, 16 * 60);
    assert.equal(labeled.text, 'Bring water to a boil in 6-quart pot (575°) Estimated ~16 min');

    const longBoil = pot.boilWater(213, 200);
    assert.ok(longBoil.durationSeconds > 3600);
    assert.match(longBoil.text, /Estimated ~\d+ hr /);

    const fewSeconds = pot.boilWater(575, 0.05);
    assert.equal(fewSeconds.durationSeconds, 1);
    assert.match(fewSeconds.text, /Estimated ~1 sec/);

    const none = pot.boilWater(575, 0.01);
    assert.equal(none.durationSeconds, 0);
    assert.match(none.text, /Estimated ~0 sec/);

    assert.throws(() => pot.boilWater(70, 21), /room temperature/);
    assert.throws(() => pot.boilWater(32, 21), /room temperature/);
    assert.throws(() => pot.boilWater(Number.NaN, 21), /room temperature/);
    assert.throws(() => pot.boilWater(212, 21), /boiling/);
    assert.throws(() => pot.boilWater(180, 21), /boiling/);
    assert.throws(() => pot.boilWater(575, 0), /ounces/);
    assert.throws(() => pot.boilWater(575, -4), /ounces/);
    assert.throws(() => pot.boilWater(575, Number.NaN), /ounces/);
});

/**
 * @param {import('../src/file.js').Recipe} recipe
 * @returns {Map<string, number>}
 */
function ingredientTotals(recipe) {
    const sums = new Map();
    const seen = new Set();
    for (const step of walkSteps(recipe.steps)) {
        for (const ing of step.ingredients ?? []) {
            if (seen.has(ing)) continue;
            seen.add(ing);
            const key = `${ing.name}|${ing.unit?.name ?? ''}`;
            const qty = typeof ing.quantity === 'number' && Number.isFinite(ing.quantity) ? ing.quantity : 0;
            sums.set(key, (sums.get(key) ?? 0) + qty);
        }
    }
    return sums;
}

/**
 * @param {import('../src/file.js').Recipe} recipe
 * @returns {string}
 */
function stepText(recipe) {
    return [...walkSteps(recipe.steps)].map((step) => step.text).join('\n');
}

/**
 * @param {import('../src/file.js').Recipe} recipe
 * @param {string} name
 */
function firstIngredient(recipe, name) {
    for (const step of walkSteps(recipe.steps)) {
        for (const ing of step.ingredients ?? []) {
            if (ing.name === name) return ing;
        }
    }
    throw new Error(`missing ${name}`);
}

test('the nuwave smoothie is the 1x recipe with every quantity doubled', () => {
    const single = recipeById('blueprint-smoothie');
    const double = recipeById('blueprint-smoothie-nuwave');
    assert.ok(single);
    assert.ok(double);
    assert.equal(double.name, 'Blueprint Smoothie (Nuwave) (x2)');
    assert.equal(double.group, 'Breakfast');
    assert.equal(double.planMinutes, single.planMinutes);
    assert.equal(double.prepMinutes, single.prepMinutes);
    assert.equal(double.portable, single.portable);
    assert.equal(double.estimatedMinutes, single.estimatedMinutes);

    const singleMilk = firstIngredient(single, 'Macadamia Nut Milk');
    const doubleMilk = firstIngredient(double, 'Macadamia Nut Milk');
    assert.equal(singleMilk.quantity, 1.5);
    assert.equal(doubleMilk.quantity, 3);
    assert.equal(singleMilk.unit, u.cup);
    assert.notEqual(singleMilk, doubleMilk);

    const singleTotals = ingredientTotals(single);
    const doubleTotals = ingredientTotals(double);
    assert.equal(doubleTotals.size, singleTotals.size);
    for (const [key, qty] of singleTotals) {
        assert.equal(doubleTotals.get(key), qty * 2, key);
    }

    const singleText = stepText(single);
    const doubleText = stepText(double);
    assert.match(singleText, /1½ cups Macadamia Nut Milk/);
    assert.match(doubleText, /3 cups Macadamia Nut Milk/);
    assert.equal(doubleText.includes('1½ cups Macadamia Nut Milk'), false);
    assert.equal(singleText.includes('1.25'), false);
    assert.match(singleText, /1 Organic Banana/);
    assert.match(doubleText, /2 Organic Bananas/);
    assert.match(singleText, /¼ cup Macadamia Nut/);
    assert.match(doubleText, /½ cup Macadamia Nut/);
    assert.match(doubleText, /Macadamia Nut Milk bottle/);
    assert.equal([...walkSteps(single.steps)].length, [...walkSteps(double.steps)].length);
    const singleIds = new Set([...walkSteps(single.steps)].map((step) => step.id));
    for (const step of walkSteps(double.steps)) assert.equal(singleIds.has(step.id), false);
});

test('scale multiplies any recipe, keeps unit text sensible, and leaves non-numeric amounts alone', () => {
    const eggs = recipeById('scrambled-eggs');
    assert.ok(eggs);
    const doubled = scale(eggs, 2, { id: 'scrambled-eggs-2x', name: 'Scrambled Eggs (2x)' });
    const tripled = scale(eggs, 3);
    const halved = scale(eggs, 0.5);
    assert.equal(doubled.id, 'scrambled-eggs-2x');
    assert.equal(doubled.name, 'Scrambled Eggs (2x)');
    assert.equal(tripled.id, eggs.id);
    assert.equal(halved.name, eggs.name);
    assert.notEqual(doubled, eggs);
    const original = ingredientTotals(eggs);
    for (const [key, qty] of original) {
        assert.equal(ingredientTotals(doubled).get(key), qty * 2, key);
        assert.equal(ingredientTotals(tripled).get(key), qty * 3, key);
        assert.equal(ingredientTotals(halved).get(key), qty * 0.5, key);
    }
    assert.equal(ingredientTotals(eggs).get('Egg|unit'), original.get('Egg|unit'));
    const eggText = stepText(eggs);
    const doubledText = stepText(doubled);
    assert.match(eggText, /3 Eggs/);
    assert.match(doubledText, /6 Eggs/);
    assert.match(eggText, /⅛ tsp Sea Salt/);
    assert.match(doubledText, /¼ tsp Sea Salt/);
    assert.match(eggText, /Heat 1½ tsp Extra Virgin Olive Oil/);
    assert.match(doubledText, /Heat 3 tsp Extra Virgin Olive Oil/);
    assert.match(eggText, /3 Eggs/);

    const whisked = firstIngredient(doubled, 'whisked eggs');
    assert.equal(whisked.quantity, 2);
    const parts = /** @type {{ _constituents?: { name: string, quantity: number }[] }} */ (whisked)._constituents;
    const eggPart = parts?.find((part) => part.name === 'Egg');
    assert.equal(eggPart?.quantity, 6);
    const shared = [...walkSteps(doubled.steps)].some((step) =>
        (step.ingredients ?? []).includes(/** @type {any} */ (eggPart)),
    );
    assert.equal(shared, true);

    const one = i.seaSalt(1, u.cup);
    const two = i.seaSalt(2, u.cup);
    const salts = createRecipe('two-salts', 'Two salts', [
        instruction(`Use ${formatIngredient(one)} and ${formatIngredient(two)}`, { ingredients: [one, two] }),
    ]);
    assert.equal(scale(salts, 2).steps[0].text, 'Use 2 cups Sea Salt and 4 cups Sea Salt');
    assert.equal(scale(salts, 3).steps[0].text, 'Use 3 cups Sea Salt and 6 cups Sea Salt');
    assert.equal(scale(salts, 0.5).steps[0].text, 'Use ½ cup Sea Salt and 1 cup Sea Salt');
    assert.equal(salts.steps[0].text, 'Use 1 cup Sea Salt and 2 cups Sea Salt');
    assert.equal(one.quantity, 1);
    assert.equal(two.quantity, 2);

    const egg = i.egg(1, u.unit);
    const oneEgg = createRecipe('one-egg', 'One egg', [
        instruction(`Crack ${formatIngredient(egg)}`, { ingredients: [egg] }),
    ]);
    const scaledEgg = scale(oneEgg, 2).steps[0].ingredients[0];
    assert.equal(scale(oneEgg, 2).steps[0].text, 'Crack 2 Eggs');
    scaledEgg.rename('Renamed Egg');
    assert.equal(scaledEgg.name, 'Renamed Egg');
    assert.equal(egg.name, 'Egg');

    const pinch = { name: 'Pinch', quantity: 'some', unit: u.tsp, rename() {} };
    const note = info('Pinch is optional', { linkRecipeId: 'scrambled-eggs' });
    const add = instruction('Add a Pinch', { ingredients: [pinch] }).waitFor(note);
    add.startWhen(note);
    const loose = instruction('orphan');
    loose.waitForIds = [999999];
    const pinchRecipe = createRecipe('pinch-scale', 'Pinch scale', [note, add, loose]);
    const pinchScaled = scale(pinchRecipe, 2, { id: 'pinch-2x', name: 'Pinch (2x)' });
    assert.equal(pinchScaled.steps[1].ingredients[0].quantity, 'some');
    assert.equal(pinchScaled.steps[1].ingredients[0].name, 'Pinch');
    assert.notEqual(pinchScaled.steps[1].ingredients[0], pinch);
    assert.equal(pinchScaled.steps[1].text, 'Add a Pinch');
    assert.equal(pinch.quantity, 'some');
    assert.equal(pinchScaled.steps[0].linkRecipeId, 'scrambled-eggs');
    assert.deepEqual(pinchScaled.steps[1].waitForIds, [pinchScaled.steps[0].id]);
    assert.deepEqual(pinchScaled.steps[1].startWhenIds, [pinchScaled.steps[0].id]);
    assert.deepEqual(pinchScaled.steps[2].waitForIds, [999999]);
    assert.equal(pinchRecipe.id, 'pinch-scale');
});
