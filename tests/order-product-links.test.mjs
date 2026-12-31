import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

const ORDER_LINKS = [
    'https://www.amazon.com/dp/B07FY873SS',
    'https://www.amazon.com/dp/B074H5Y3WB',
    'https://www.amazon.com/dp/B074H5XZTJ',
    'https://www.amazon.com/dp/B0789F6D16',
    'https://www.amazon.com/dp/B074H4SHGV',
    'https://www.amazon.com/dp/B074H5HG49',
    'https://www.amazon.com/dp/B0787Y4V6T',
    'https://www.amazon.com/dp/B002B9280S',
    'https://www.amazon.com/dp/B0787TK5FV',
    'https://www.amazon.com/dp/B07811WM8Z',
    'https://www.amazon.com/dp/B074VDBQNL',
    'https://www.amazon.com/dp/B000NSKB80',
    'https://www.amazon.com/dp/B074H67KX7',
    'https://www.amazon.com/dp/B074H5LWBG',
    'https://www.amazon.com/dp/B074H6S8D8',
    'https://www.amazon.com/dp/B0GX7BPT1B',
    'https://www.amazon.com/dp/B0C6V3416T',
    'https://www.amazon.com/dp/B07NRSPWL2',
];

test('Dec 31 order links appear on the shopping list without changing nutrition', async () => {
    const storage = memoryStorage({
        'recipe-app-state': JSON.stringify({
            selectedRecipeIds: ['blueprint-smoothie', 'asian-dense-bean-salad', 'super-veggie', 'asian-dense-bean-salad-original'],
            screen: 'shopping',
        }),
    });
    const { document } = await loadApp(storage);
    const app = await import('../src/file.js');
    const foods = app.trackerFoods();

    assert.equal(foods['product:broccoli'].calories.value, 26);
    assert.equal(foods['product:almond'].calories.value, 164);
    assert.equal(foods['product:brazilNut:0'].selenium.value, 96);
    assert.equal(foods['product:pumpkinSeed'].calories.value, 45.0694);
    assert.equal(foods['product:spinach:0'].calories.value, 10.0057);
    assert.equal(foods['product:cherry:0'].calories.value, 90);
    assert.equal(foods['product:lemon:0'].calories.value, 16.82);
    assert.equal(foods['product:babyCarrot:0'].calories.value, 9.9223);
    assert.equal(foods['product:orange:0'].calories.value, 68.6);

    const links = [...document.querySelectorAll('a.purchase-link')];
    const hrefs = links.map((link) => link.getAttribute('href'));
    for (const href of ORDER_LINKS) {
        assert.ok(hrefs.includes(href), href);
    }
    for (const link of links) {
        if (!ORDER_LINKS.includes(link.getAttribute('href'))) continue;
        assert.equal(link.getAttribute('rel'), 'noopener noreferrer');
        assert.equal(link.getAttribute('target'), '_blank');
    }

    const carrot = app.i.carrot(1, app.u.cup);
    assert.equal(carrot.products[2].listings[0].link, 'https://www.amazon.com/dp/B07FY873SS');
    assert.equal(carrot.products[2].size, 32);
    assert.equal(app.i.kale(1, app.u.cup).products[0].listings[0].link, 'https://www.amazon.com/dp/B074H5Y3WB');
    assert.equal(app.i.banana(1, app.u.unit).products[0].listings[0].link, 'https://www.amazon.com/dp/B0787Y4V6T');
    assert.equal(app.i.cabbage(1, app.u.cup).products[0].listings[0].link, 'https://www.amazon.com/dp/B0787TK5FV');
    assert.equal(app.i.raspberry(1, app.u.cup).products[0].listings[0].link, 'https://www.amazon.com/dp/B0029BLMFK');
    assert.equal(app.i.raspberry(1, app.u.cup).products[0].size, 12);
    assert.equal(app.i.mandarin(1, app.u.unit).products[2].listings[0].link, 'https://www.amazon.com/dp/B07N1PCCP6');
    assert.equal(app.i.orange(1, app.u.unit).products[0].listings[0].link, 'https://www.amazon.com/dp/B000P6L3ZU');
    assert.equal(app.i.lemon(1, app.u.unit).products[0].listings[0].link, 'https://www.amazon.com/dp/B001L1KRNC');
    assert.equal(app.i.babyCarrot(1, app.u.ounce).products[0].listings[0].link, 'https://www.amazon.com/dp/B00AR0KKLM');
    assert.equal(app.i.hempSeed(1, app.u.tbsp).products[0].listings[0].link, 'https://www.amazon.com/dp/B07MCLHNPQ');
    assert.equal(app.i.creamySesameDressing(2, app.u.tbsp).products[0].listings[0].link, 'https://www.amazon.com/dp/B0CR56SHBK');
    assert.equal(app.i.brazilNut(1, app.u.unit).products[0].size, 6.75);
    assert.equal(app.i.pumpkinSeed(1, app.u.tbsp).products[0].listings[0].link, 'https://www.amazon.com/dp/B07GL6JLZY');
    assert.equal(app.i.lemonJuice(1, app.u.tsp).products[0].listings[0].link.includes('B001L1KRNC'), false);
    assert.equal(app.trackerFoods()['product:shiitakeMushroom'].calories.value, 34);
    assert.equal(app.i.lime(1, app.u.unit).products[0].listings[0].link, 'https://www.amazon.com/dp/B07811WM8Z');
    assert.equal(app.i.lime(1, app.u.unit).nutrition.unit.calories, 20.1);
    assert.equal(app.i.babyCarrot(1, app.u.ounce).products[0].nutrition.ounce.calories, 9.9223);
    assert.equal(app.i.lemon(1, app.u.unit).products[0].nutrition.unit.calories, 16.82);
    assert.equal(app.i.raspberry(1, app.u.cup).products[0].nutrition.cup.calories, 64);
    assert.equal(app.i.mandarin(1, app.u.unit).products[2].nutrition.unit.calories, 50);
    const original = app.recipeById('asian-dense-bean-salad-original');
    const originalLime = original.steps.flatMap((step) => step.ingredients || []).find((ing) => ing.name === 'Lime');
    assert.equal(originalLime.quantity, 0.35);
    assert.equal(original.steps.flatMap((step) => step.ingredients || []).some((ing) => ing.name === 'Lime Juice'), false);
});
