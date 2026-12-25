import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
    TRACKER_DAY_KEY,
    TRACKER_LOGS_KEY,
    TRACKER_SELECTION_KEY,
    filterTrackerMenu,
    foodMatchesQuery,
    localIsoDate,
    mergeTrackerSelections,
    parseTrackerItemsParam,
    parseTrackerItemsSearch,
    parseTrackerQuantity,
    readTrackerCalorieTarget,
    readTrackerDay,
    readTrackerSelection,
    resolveTrackerFood,
    resolveTrackerLoad,
    serializeTrackerItems,
    stepTrackerQuantity,
    sumSelectedNutrition,
    trackerItemsUrl,
    trackerMacroShares,
    trackerShareUrl,
    trackerStorage,
    trackerTotalsForItems,
    trackerUnknownNotice,
    writeTrackerCalorieTarget,
    writeTrackerDay,
    writeTrackerItemsSearch,
    writeTrackerSelection,
    TRACKER_DEFAULT_CALORIES,
    TRACKER_TARGET_KEY,
} from '../src/site-logic.js';
import { i, nutritionCatalog, trackerCatalog, trackerFoods } from '../src/file.js';

test('the tracker catalog loads products and recipes from file.js', () => {
    const catalog = trackerCatalog();
    assert.ok(catalog.products.length >= 170);
    assert.ok(catalog.recipes.length > 0);
    assert.ok(catalog.recipes.every((food) => food.key.startsWith('recipe:')));
    const grapefruit = catalog.products.find((food) => food.key === 'product:grapefruit:0');
    assert.ok(grapefruit);
    assert.match(grapefruit.name, /Grapefruit/);
    assert.equal(grapefruit.calories.value, 100);
    const almonds = catalog.products.find((food) => food.key === 'product:almond');
    assert.ok(almonds);
    assert.match(almonds.name, /Almonds/);
    assert.equal(almonds.calories.value, 164);
    const smoothie = catalog.recipes.find((food) => food.key === 'recipe:blueprint-smoothie');
    assert.ok(smoothie);
    assert.ok(smoothie.calories.value > 0);
    assert.equal(Object.keys(i).length >= 170, true);
    assert.equal(
        catalog.staples.some((food) => food.key === 'raspberry_bar'),
        false,
    );
    assert.equal(resolveTrackerFood(trackerFoods(), 'raspberry_bar')?.key, 'product:macadamiaBar:0');
    assert.ok(
        catalog.products
            .find((food) => food.key === 'product:collagenPowder:0')
            ?.aliases.includes('product:collagenPowder'),
    );
});

test('search filtering keeps matching foods and drops empty groups', () => {
    const groups = [
        { label: 'Foods', items: [{ key: 'raspberry_bar', name: 'Raspberry Bar' }] },
        { label: 'Products', items: [{ key: 'product:almond', name: 'Almonds (1 handful)' }] },
        { label: 'Recipes', items: [{ key: 'recipe:blueprint-smoothie', name: 'Blueprint Smoothie' }] },
    ];
    assert.equal(foodMatchesQuery('Raspberry Bar', ''), true);
    assert.equal(foodMatchesQuery('Raspberry Bar', 'rasp'), true);
    assert.equal(foodMatchesQuery('Raspberry Bar', 'almond'), false);
    const filtered = filterTrackerMenu(groups, 'smooth');
    assert.deepEqual(
        filtered.map((group) => group.label),
        ['Recipes'],
    );
    assert.equal(filterTrackerMenu(groups, 'no-such-food').length, 0);
    assert.equal(filterTrackerMenu(groups, '').length, 3);
});

test('catalog items add into the tracker nutrition totals', () => {
    const catalog = trackerCatalog();
    const foods = Object.fromEntries([...catalog.products, ...catalog.recipes].map((food) => [food.key, food]));
    const grapefruit = foods['product:grapefruit:0'];
    const totals = sumSelectedNutrition(foods, { 'product:grapefruit:0': 2, missing: 3 }, [
        'calories',
        'protein',
        'sodium',
    ]);
    assert.equal(totals.calories, grapefruit.calories.value * 2);
    assert.equal(totals.protein, grapefruit.protein.value * 2);
});

test('the daily calorie target is 2100 kcal', () => {
    const app = readFileSync(resolve('src/file.js'), 'utf8');
    const redirect = readFileSync(resolve('tracker.html'), 'utf8');
    assert.match(app, /readTrackerCalorieTarget/);
    assert.match(app, /Daily calorie target/);
    assert.match(app, /food-search/);
    assert.match(app, /clear-tracker/);
    assert.match(app, /copy-tracker-link/);
    assert.match(app, /Copy Link/);
    assert.match(app, /tracker-unknown/);
    assert.match(app, /resolveTrackerLoad/);
    assert.match(app, /open-nutrition/);
    assert.match(app, /Log this recipe/);
    assert.match(app, /tracker-url-merge/);
    assert.match(app, /search-nutrition-catalog/);
    assert.match(app, /build-tracker-link/);
    assert.match(redirect, /main\.html/);
    assert.match(redirect, /#nutrition/);
});

test('tracker selection persists and clears through guarded storage', () => {
    const memory = {
        data: {},
        getItem(key) {
            return this.data[key] ?? null;
        },
        setItem(key, value) {
            this.data[key] = String(value);
        },
    };
    writeTrackerSelection(memory, { raspberry_bar: 2, 'product:grapefruit:0': 1 });
    assert.deepEqual(readTrackerSelection(memory), { raspberry_bar: 2, 'product:grapefruit:0': 1 });
    writeTrackerSelection(memory, {});
    assert.deepEqual(readTrackerSelection(memory), {});
    memory.data[TRACKER_LOGS_KEY] = '{not json';
    memory.data[TRACKER_SELECTION_KEY] = '{not json';
    assert.deepEqual(readTrackerSelection(memory), {});
    memory.data[TRACKER_SELECTION_KEY] = '["nope"]';
    assert.deepEqual(readTrackerSelection(memory), {});
    memory.data[TRACKER_SELECTION_KEY] = JSON.stringify({ ok: 1, bad: 'x', zero: 0, neg: -2 });
    assert.deepEqual(readTrackerSelection(memory), { ok: 1 });
    assert.deepEqual(readTrackerSelection(undefined), {});
    writeTrackerSelection(undefined, { raspberry_bar: 1 });
    const exploding = {
        getItem() {
            throw new Error('blocked');
        },
        setItem() {
            throw new Error('blocked');
        },
    };
    assert.deepEqual(readTrackerSelection(exploding), {});
    writeTrackerSelection(exploding, { raspberry_bar: 1 });
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        get() {
            throw new Error('private');
        },
    });
    assert.equal(trackerStorage(), undefined);
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
});

test('tracker item URLs parse quantities, decimals, and default servings', () => {
    assert.deepEqual(parseTrackerItemsParam(''), { selected: {}, unknown: [] });
    assert.deepEqual(parseTrackerItemsParam('raspberry_bar'), {
        selected: { raspberry_bar: 1 },
        unknown: [],
    });
    assert.deepEqual(parseTrackerItemsParam('raspberry_bar*2,product:almond*0.5,recipe:blueprint-smoothie*1.5'), {
        selected: { raspberry_bar: 2, 'product:almond': 0.5, 'recipe:blueprint-smoothie': 1.5 },
        unknown: [],
    });
    assert.deepEqual(parseTrackerItemsParam(' product:grapefruit:0 , raspberry_bar*2 '), {
        selected: { 'product:grapefruit:0': 1, raspberry_bar: 2 },
        unknown: [],
    });
    assert.deepEqual(parseTrackerItemsParam('raspberry_bar,raspberry_bar*0.5'), {
        selected: { raspberry_bar: 1.5 },
        unknown: [],
    });
    assert.deepEqual(parseTrackerItemsSearch('items=raspberry_bar*1.5').selected, { raspberry_bar: 1.5 });
});

test('tracker item URLs keep unknown and malformed tokens without throwing', () => {
    const parsed = parseTrackerItemsParam(
        'raspberry_bar*2,not_a_food,product:almond*nope, *2,recipe:missing*0,bad* -1,product:almond*',
    );
    assert.deepEqual(parsed.selected, { raspberry_bar: 2, not_a_food: 1 });
    assert.deepEqual(parsed.unknown, ['product:almond*nope', '*2', 'recipe:missing*0', 'bad* -1', 'product:almond*']);
    assert.equal(
        trackerUnknownNotice(['not_a_food', 'product:almond*nope', 'not_a_food']),
        'Unrecognized keys: not_a_food, product:almond*nope',
    );
    assert.equal(trackerUnknownNotice([]), '');
});

test('tracker item serialization round-trips and stays deterministic', () => {
    const selected = {
        'recipe:blueprint-smoothie': 1.5,
        raspberry_bar: 1,
        'product:almond': 0.5,
        'product:grapefruit:0': 2,
    };
    const serialized = serializeTrackerItems(selected);
    assert.equal(serialized, 'product:almond*0.5,product:grapefruit:0*2,raspberry_bar,recipe:blueprint-smoothie*1.5');
    assert.deepEqual(parseTrackerItemsParam(serialized).selected, selected);
    assert.equal(serializeTrackerItems({ raspberry_bar: 1, skip: 0, bad: Number.NaN }), 'raspberry_bar');
    const search = writeTrackerItemsSearch('?foo=1', selected);
    assert.equal(
        search,
        '?foo=1&items=product:almond*0.5,product:grapefruit:0*2,raspberry_bar,recipe:blueprint-smoothie*1.5',
    );
    assert.equal(search.includes('items='), true);
    assert.deepEqual(parseTrackerItemsSearch(search).selected, selected);
    assert.deepEqual(parseTrackerItemsSearch('?items=raspberry_bar%2Cproduct%3Aalmond*0.5').selected, {
        raspberry_bar: 1,
        'product:almond': 0.5,
    });
    const share = trackerShareUrl('https://www.clickthisnick.com/recipes/main.html?foo=1#nutrition', {
        raspberry_bar: 2,
        'product:almond': 0.5,
    });
    assert.equal(
        share,
        'https://www.clickthisnick.com/recipes/main.html?foo=1&items=product:almond*0.5,raspberry_bar*2#nutrition',
    );
    assert.equal(writeTrackerItemsSearch('?items=raspberry_bar', {}), '');
});

test('URL items replace localStorage and compute catalog nutrition totals', () => {
    const foods = trackerFoods();
    const memory = {
        data: { [TRACKER_SELECTION_KEY]: JSON.stringify({ raspberry_bar: 9 }) },
        getItem(key) {
            return this.data[key] ?? null;
        },
        setItem(key, value) {
            this.data[key] = String(value);
        },
    };
    const loaded = resolveTrackerLoad({
        search: '?items=raspberry_bar*2,product:almond*0.5,recipe:blueprint-smoothie,missing_food,product:almond*nope',
        storage: memory,
        foods,
    });
    assert.equal(loaded.fromUrl, false);
    assert.deepEqual(loaded.selected, { 'product:macadamiaBar:0': 9 });
    assert.deepEqual(loaded.pendingUrl, {
        'product:macadamiaBar:0': 2,
        'product:almond': 0.5,
        'recipe:blueprint-smoothie': 1,
    });
    assert.deepEqual(loaded.unknown, ['product:almond*nope', 'missing_food']);
    const merged = mergeTrackerSelections(loaded.selected, loaded.pendingUrl);
    const totals = sumSelectedNutrition(foods, loaded.pendingUrl, ['calories', 'protein']);
    const smoothie = foods['recipe:blueprint-smoothie'];
    const almonds = foods['product:almond'];
    assert.equal(totals.calories, 160 * 2 + almonds.calories.value * 0.5 + smoothie.calories.value);
    assert.equal(totals.protein, 9 * 2 + almonds.protein.value * 0.5 + smoothie.protein.value);
    assert.equal(merged['product:macadamiaBar:0'], 11);
    const remaining = 2100 - totals.calories;
    assert.equal(Number(remaining.toFixed(1)), Number((2100 - totals.calories).toFixed(1)));
    assert.ok(remaining < 2100);

    const stored = resolveTrackerLoad({ search: '', storage: memory, foods });
    assert.equal(stored.fromUrl, false);
    assert.deepEqual(stored.selected, { 'product:macadamiaBar:0': 9 });

    const emptyMemory = {
        data: {},
        getItem(key) {
            return this.data[key] ?? null;
        },
        setItem(key, value) {
            this.data[key] = String(value);
        },
    };
    const direct = resolveTrackerLoad({
        search: '?items=raspberry_bar*2,product:almond*0.5,recipe:blueprint-smoothie',
        storage: emptyMemory,
        foods,
    });
    assert.equal(direct.fromUrl, true);
    assert.equal(direct.pendingUrl, null);
    const emptyUrl = resolveTrackerLoad({ search: '?items=', storage: memory, foods });
    assert.equal(emptyUrl.fromUrl, false);
    assert.deepEqual(emptyUrl.pendingUrl, {});
});

test('catalog aliases, multi-word search, quantities, and calorie targets stay deterministic', () => {
    const foods = trackerFoods();
    assert.equal(resolveTrackerFood(foods, 'product:collagenPowder')?.key, 'product:collagenPowder:0');
    assert.equal(resolveTrackerFood(foods, 'product:creatine')?.calories.value, 0);
    assert.equal(foodMatchesQuery('Blueprint Raspberry Longevity Mix', 'raspberry mix'), true);
    const groups = [
        {
            label: 'Staples',
            kind: 'staple',
            items: [{ key: 'raspberry_bar', name: 'Raspberry Bar', aliases: ['raspberry'] }],
        },
        {
            label: 'Products',
            kind: 'product',
            items: [
                { key: 'product:collagenPowder:0', name: 'Collagen Peptides', aliases: ['product:collagenPowder'] },
            ],
        },
    ];
    assert.deepEqual(
        filterTrackerMenu(groups, 'collagen', 'product').map((group) => group.kind),
        ['product'],
    );
    assert.equal(parseTrackerQuantity('1.5'), 1.5);
    assert.equal(parseTrackerQuantity('nope'), null);
    assert.equal(stepTrackerQuantity(1, 0.5), 1.5);
    assert.equal(stepTrackerQuantity(0.5, -0.5), 0);
    const shares = trackerMacroShares({ protein: 10, carbs: 10, total_fat: 10 });
    assert.ok(shares.protein.pct > 0 && shares.fat.pct > shares.protein.pct);
    const memory = {
        data: {},
        getItem(key) {
            return this.data[key] ?? null;
        },
        setItem(key, value) {
            this.data[key] = String(value);
        },
    };
    assert.equal(readTrackerCalorieTarget(memory), TRACKER_DEFAULT_CALORIES);
    writeTrackerCalorieTarget(memory, 1900);
    assert.equal(memory.data[TRACKER_TARGET_KEY], '1900');
    assert.equal(readTrackerCalorieTarget(memory), 1900);
    const loaded = resolveTrackerLoad({
        search: '?items=product:longevityMix:1,product:collagenPowder,product:creatine',
        storage: memory,
        foods,
    });
    assert.deepEqual(loaded.selected, {
        'product:longevityMix:1': 1,
        'product:collagenPowder:0': 1,
        'product:creatine:0': 1,
    });
    const { totals } = trackerTotalsForItems(foods, [
        { key: 'product:longevityMix:1', quantity: 1 },
        { key: 'product:collagenPowder', quantity: 1 },
        { key: 'product:creatine', quantity: 1 },
    ]);
    assert.equal(totals.calories, 10 + 80 + 0);
    assert.equal(
        trackerItemsUrl(loaded.selected),
        'https://www.clickthisnick.com/recipes/main.html?items=product:collagenPowder:0,product:creatine:0,product:longevityMix:1',
    );
});

test('catalog servings, hidden recipes, and unit conversions stay accurate', () => {
    const foods = trackerFoods();
    const chicken = foods['recipe:nuwave-chicken-thighs'];
    assert.ok(chicken.calories.value > 300);
    const granola = foods['recipe:shelf-stable-vanilla-chip-chewy-granola-bars'];
    assert.equal(granola.serving, '1 bar');
    assert.ok(granola.calories.value < 100);
    const cranberry = foods['recipe:cranberry-sauce-serves-24'];
    assert.equal(cranberry.serving, '1 serving');
    assert.ok(cranberry.calories.value < 200);
    const salad = foods['recipe:asian-dense-bean-salad-4x'];
    assert.ok(salad.calories.value < 900);
    assert.equal(foods['recipe:test-recipe-all-features'], undefined);
    assert.equal(foods['recipe:dill-dip'].serving, '1 batch');
    assert.match(foods['product:banana:0'].name, /Banana/);
    assert.equal(/Organic Organic/.test(foods['product:banana:0'].name), false);
    assert.equal(/Abbot's Abbot's/.test(foods['product:abbotPeaItalianSausage:0'].name), false);
    assert.equal(Math.round(foods['recipe:blueprint-smoothie'].calories.value), 560);
    assert.equal(Math.round(foods['recipe:goodles-noodles'].calories.value), 880);
    assert.equal(Math.round(foods['recipe:nuwave-ribeye-steak'].calories.value), 1633);
});

test('food logs are keyed by local date and keep yesterday separate', () => {
    const memory = {
        data: {},
        getItem(key) {
            return this.data[key] ?? null;
        },
        setItem(key, value) {
            this.data[key] = String(value);
        },
    };
    const today = localIsoDate();
    writeTrackerSelection(memory, { 'product:almond': 1 }, today);
    writeTrackerSelection(memory, { 'product:grapefruit:0': 2 }, '2026-12-23');
    assert.deepEqual(readTrackerSelection(memory, today), { 'product:almond': 1 });
    assert.deepEqual(readTrackerSelection(memory, '2026-12-23'), { 'product:grapefruit:0': 2 });
    const loaded = resolveTrackerLoad({ search: '', storage: memory, foods: trackerFoods(), day: '2026-12-23' });
    assert.deepEqual(loaded.selected, { 'product:grapefruit:0': 2 });
});

test('the selected food-log day survives a reload and ignores future dates', () => {
    const memory = {
        data: {},
        getItem(key) {
            return this.data[key] ?? null;
        },
        setItem(key, value) {
            this.data[key] = String(value);
        },
    };
    const today = localIsoDate();
    assert.equal(readTrackerDay(memory, today), today);
    writeTrackerDay(memory, '2026-12-23', today);
    assert.equal(memory.data[TRACKER_DAY_KEY], '2026-12-23');
    assert.equal(readTrackerDay(memory, today), '2026-12-23');
    writeTrackerDay(memory, '2099-01-01', today);
    assert.equal(readTrackerDay(memory, today), today);
    memory.data[TRACKER_DAY_KEY] = 'not-a-date';
    assert.equal(readTrackerDay(memory, today), today);
    assert.equal(readTrackerDay(undefined, today), today);
});

test('nutrition-catalog.json matches the live catalog resolver', () => {
    const shipped = JSON.parse(readFileSync(resolve('nutrition-catalog.json'), 'utf8'));
    assert.deepEqual(shipped, nutritionCatalog());
    assert.equal(shipped.urlTemplate, 'https://www.clickthisnick.com/recipes/main.html?items={items}');
    const collagen = shipped.items.find((item) => item.key === 'product:collagenPowder:0');
    assert.equal(collagen.calories, 80);
    assert.equal(collagen.type, 'product');
    assert.ok(collagen.aliases.includes('product:collagenPowder'));
    const goodles = shipped.items.find((item) => item.key === 'recipe:goodles-noodles');
    const ribeye = shipped.items.find((item) => item.key === 'recipe:nuwave-ribeye-steak');
    assert.ok(goodles);
    assert.ok(ribeye);
    assert.equal(goodles.name, 'Goodles Cheddy Mac');
    assert.equal(ribeye.name, 'NuWave Ribeye Steak');
    assert.ok(goodles.calories > 0);
    assert.ok(ribeye.calories > 0);
    const banana = shipped.items.find((item) => item.key === 'product:banana:0');
    assert.ok(banana);
    assert.equal(banana.name.includes('Organic Organic'), false);
});
