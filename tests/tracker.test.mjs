import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
    TRACKER_SELECTION_KEY,
    filterTrackerMenu,
    foodMatchesQuery,
    readTrackerSelection,
    sumSelectedNutrition,
    trackerStorage,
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
