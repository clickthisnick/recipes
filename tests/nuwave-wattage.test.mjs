import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { DEFAULT_NUWAVE_WATTAGE, NUWAVE_WATTAGES, e, i, time, u } from '../src/file.js';

const root = resolve(import.meta.dirname, '..');

test('NuWave pan heat steps record a temperature and a wattage, defaulting to 700 W', () => {
    assert.deepEqual([...NUWAVE_WATTAGES], [700, 900, 1500]);
    assert.equal(DEFAULT_NUWAVE_WATTAGE, 700);

    const pan = e.pan();
    const preheat = pan.preheat(350);
    assert.equal(preheat.text, 'Preheat Nuwave pan to 350° (700W)');
    assert.equal(preheat.temperature, 350);
    assert.equal(preheat.wattage, 700);
    assert.equal(preheat.durationSeconds, time.minutes(2));
    assert.equal(pan.wattage, 700);

    const set = pan.setTemp(575, 1500);
    assert.equal(set.text, 'Set Nuwave pan to 575° (1500W)');
    assert.equal(set.temperature, 575);
    assert.equal(set.wattage, 1500);
    assert.equal(pan.targetTemp, 575);

    const cook = pan.cook('Cook', time.minutes(3), 300, 900);
    assert.equal(cook.text, 'Cook (300°, 900W)');
    assert.equal(cook.temperature, 300);
    assert.equal(cook.wattage, 900);
    assert.equal(cook.durationSeconds, time.minutes(3));

    // heatUp shows the wattage the pan was last set to.
    const heat = pan.heatUp(i.oliveOil(1, u.tsp));
    assert.equal(heat.wattage, 900);
    assert.match(heat.text, /575° pan, 900W\)$/);

    // A labeled pan is still the NuWave pan.
    assert.equal(e.pan('test pan').preheat(320, 1500).text, 'Preheat test pan to 320° (1500W)');

    // Other equipment keeps its plain temperature text and takes no wattage.
    assert.equal(e.oven().preheat(450).text, 'Preheat oven to 450°');
    assert.equal(e.oven().preheat(450).wattage, undefined);
});

test('NuWave pan rejects wattages outside 700, 900, and 1500', () => {
    for (const bad of [1000, 0, 1501, 'unknown', '700']) {
        assert.throws(() => e.pan().preheat(350, /** @type {any} */ (bad)), /wattage must be 700, 900, or 1500/);
        assert.throws(() => e.pan().setTemp(350, /** @type {any} */ (bad)), /wattage must be 700, 900, or 1500/);
        assert.throws(
            () => e.pan().cook('Cook', 60, 350, /** @type {any} */ (bad)),
            /wattage must be 700, 900, or 1500/,
        );
    }
});

test('every NuWave pan recipe states its wattage, with 1500 W for the spaghetti boil, ribeye sear, and Super Veggie thaw', () => {
    const src = readFileSync(join(root, 'src/file.js'), 'utf8');
    const calls = [...src.matchAll(/\b(?:pan|nuwave)\.(preheat|setTemp|cook)\(([^\n]*?)\);/g)];
    const periodicCalls = [...src.matchAll(/^\s*s\(\.\.\.(?:pan|nuwave)\.cookWithPeriodicStirs\(([^\n]*)\);$/gm)];
    for (const call of periodicCalls) {
        const heat = call[1].match(/, (700|900|1500)(?:,|\))/);
        assert.ok(heat, call[0]);
        calls.push(Object.assign([call[0], 'cookWithPeriodicStirs', `, ${heat[1]}`], { index: call.index }));
    }
    assert.ok(calls.length >= 29, `expected the pan heat calls, found ${calls.length}`);
    for (const call of calls) assert.match(call[2], /, (700|900|1500)\)?$/, call[0]);

    const start = src.indexOf("createRecipe('spaghetti-nuwave-pan'");
    const spaghetti = src.slice(start, src.indexOf('return steps;', start));
    assert.match(spaghetti, /pan\.setTemp\(575, 1500\)/);
    assert.match(spaghetti, /Timer\.set\(10, 'm', 'Bring the water to a boil with the lid on'/);
    assert.match(spaghetti, /time\.minutes\(13\), 4, 575, 1500, e\.tongs\(\)\)/);
    assert.match(spaghetti, /pan\.setTemp\(300, 700\)/);
    assert.match(spaghetti, /pan\.cook\('Simmer the sauce', time\.minutes\(3\), 300, 700\)/);
    assert.match(src.slice(start, start + 6000), /\}\)\(\), undefined, 30\)/);

    const ribeyeStart = src.indexOf("createRecipe('nuwave-ribeye-steak'");
    const ribeye = src.slice(ribeyeStart, src.indexOf('return steps;', ribeyeStart));
    assert.match(ribeye, /pan\.preheat\(450, 1500\)/);
    assert.match(ribeye, /time\.minutes\(3\), 450, 1500\)/);
    assert.match(ribeye, /pan\.setTemp\(325, 700\)/);

    const vegStart = src.indexOf("createRecipe('super-veggie'");
    const veg = src.slice(vegStart, src.indexOf('return steps;', vegStart));
    assert.match(veg, /pan\.setTemp\(225, 1500\)/);
    assert.match(veg, /time\.minutes\(12\),\n\s*2,\n\s*225,\n\s*1500,\n\s*spatula,/);
    assert.match(veg, /time\.minutes\(2\), 225, 1500\)/);
    assert.equal(veg.includes('pan.preheat('), false);

    const others = calls.filter((c) => {
        const inSpaghetti = c.index >= start && c.index <= start + spaghetti.length;
        const inRibeye = c.index >= ribeyeStart && c.index <= ribeyeStart + ribeye.length;
        const inVeg = c.index >= vegStart && c.index <= vegStart + veg.length;
        return !inSpaghetti && !inRibeye && !inVeg;
    });
    for (const call of others) assert.match(call[2], /, 700\)?$/, call[0]);
});

test('the validator rejects a missing or invalid NuWave wattage', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nuwave-wattage-'));
    try {
        mkdirSync(join(dir, 'scripts'));
        mkdirSync(join(dir, 'src'));
        cpSync(join(root, 'scripts/validate-recipes.js'), join(dir, 'scripts/validate-recipes.js'));
        const original = readFileSync(join(root, 'src/file.js'), 'utf8');
        const run = (/** @type {string} */ src) => {
            writeFileSync(join(dir, 'src/file.js'), src);
            return spawnSync(process.execPath, [join(dir, 'scripts/validate-recipes.js')], { encoding: 'utf8' });
        };

        assert.equal(run(original).status, 0);

        const missing = original.replace('s(pan.preheat(300, 700));', 's(pan.preheat(300));');
        assert.notEqual(missing, original);
        const missingResult = run(missing);
        assert.equal(missingResult.status, 1);
        assert.match(missingResult.stderr, /pan\.preheat\(\.\.\.\) is missing its NuWave wattage/);

        const missingPeriodic = original.replace('time.minutes(13), 4, 575, 1500, e.tongs()', 'time.minutes(13), 4, 575');
        assert.notEqual(missingPeriodic, original);
        const missingPeriodicResult = run(missingPeriodic);
        assert.equal(missingPeriodicResult.status, 1);
        assert.match(missingPeriodicResult.stderr, /pan\.cookWithPeriodicStirs\(\.\.\.\) is missing its NuWave wattage/);

        const missingCook = original.replace("s(pan.cook('Simmer the sauce', time.minutes(3), 300, 700));", "s(pan.cook('Simmer the sauce', time.minutes(3), 300));");
        assert.notEqual(missingCook, original);
        const missingCookResult = run(missingCook);
        assert.equal(missingCookResult.status, 1);
        assert.match(missingCookResult.stderr, /pan\.cook\(\.\.\.\) is missing its NuWave wattage/);

        for (const bad of ['1000', "'unknown'"]) {
            const invalid = original.replace('s(pan.setTemp(575, 1500));', `s(pan.setTemp(575, ${bad}));`);
            assert.notEqual(invalid, original);
            const result = run(invalid);
            assert.equal(result.status, 1);
            assert.match(result.stderr, /NuWave wattage must be 700, 900, or 1500/);
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
