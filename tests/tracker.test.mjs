import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
    TRACKER_SELECTION_KEY,
    filterTrackerMenu,
    foodMatchesQuery,
    parseTrackerItemsParam,
    parseTrackerItemsSearch,
    readTrackerSelection,
    resolveTrackerLoad,
    serializeTrackerItems,
    sumSelectedNutrition,
    trackerShareUrl,
    trackerStorage,
    trackerUnknownNotice,
    writeTrackerItemsSearch,
    writeTrackerSelection,
} from '../src/site-logic.js';
import { i, trackerCatalog } from '../src/file.js';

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
    const tracker = readFileSync(resolve('tracker.html'), 'utf8');
    assert.match(tracker, /calories: \{ value: 2100/);
    assert.doesNotMatch(tracker, /calories: \{ value: 2700/);
    assert.match(tracker, /2,100 kcal/);
    assert.match(tracker, /data-testid="food-search"/);
    assert.match(tracker, /type="search"/);
    assert.match(tracker, /data-testid="clear-tracker"/);
    assert.match(tracker, /data-testid="copy-tracker-link"/);
    assert.match(tracker, /Copy Link/);
    assert.match(tracker, /data-testid="tracker-unknown"/);
    assert.match(tracker, /resolveTrackerLoad/);
    assert.match(tracker, /window.location.search/);
    assert.match(tracker, /\$\{window.location.pathname\}\$\{window.location.search\}\$\{next\}/);
    assert.match(tracker, /trackerCatalog/);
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
    const share = trackerShareUrl('https://www.clickthisnick.com/recipes/tracker.html?foo=1#tracker', {
        raspberry_bar: 2,
        'product:almond': 0.5,
    });
    assert.equal(
        share,
        'https://www.clickthisnick.com/recipes/tracker.html?foo=1&items=product:almond*0.5,raspberry_bar*2#tracker',
    );
    assert.equal(writeTrackerItemsSearch('?items=raspberry_bar', {}), '');
});

test('URL items replace localStorage and compute catalog nutrition totals', () => {
    const catalog = trackerCatalog();
    const foods = Object.fromEntries(
        [
            ...catalog.products,
            ...catalog.recipes,
            { key: 'raspberry_bar', name: 'Raspberry Bar', calories: { value: 160 }, protein: { value: 9 } },
        ].map((food) => [food.key, food]),
    );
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
    assert.equal(loaded.fromUrl, true);
    assert.deepEqual(loaded.selected, {
        raspberry_bar: 2,
        'product:almond': 0.5,
        'recipe:blueprint-smoothie': 1,
    });
    assert.deepEqual(loaded.unknown, ['product:almond*nope', 'missing_food']);
    const totals = sumSelectedNutrition(foods, loaded.selected, ['calories', 'protein']);
    const smoothie = foods['recipe:blueprint-smoothie'];
    const almonds = foods['product:almond'];
    assert.equal(totals.calories, 160 * 2 + almonds.calories.value * 0.5 + smoothie.calories.value);
    assert.equal(totals.protein, 9 * 2 + almonds.protein.value * 0.5 + smoothie.protein.value);
    const remaining = 2100 - totals.calories;
    assert.equal(Number(remaining.toFixed(1)), Number((2100 - totals.calories).toFixed(1)));
    assert.ok(remaining < 2100);

    const stored = resolveTrackerLoad({ search: '', storage: memory, foods });
    assert.equal(stored.fromUrl, false);
    assert.deepEqual(stored.selected, { raspberry_bar: 9 });

    const emptyUrl = resolveTrackerLoad({ search: '?items=', storage: memory, foods });
    assert.equal(emptyUrl.fromUrl, true);
    assert.deepEqual(emptyUrl.selected, {});
});
