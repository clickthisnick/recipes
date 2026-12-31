import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('shopping list copy rounds amounts, pluralizes, and drops doubled Organic prefixes', async () => {
    const storage = memoryStorage({
        'recipe-app-state': JSON.stringify({
            selectedRecipeIds: ['blueprint-smoothie', 'nuwave-chicken-thighs'],
            screen: 'shopping',
        }),
    });
    const { document } = await loadApp(storage);
    const text = document.body.textContent;
    assert.match(text, /28 g Cherry/);
    assert.equal(text.includes('3 Cherries'), false);
    assert.equal(text.includes('3 Cherrys'), false);
    assert.match(text, /2 Chicken Thighs \(Boneless Skinless\)/);
    assert.equal(text.includes('Boneless Skinless)s'), false);
    assert.equal(/Organic Organic Banana/.test(text), false);
    assert.equal(/\d+\.\d{3,}/.test(text), false);
    const needed = [...document.querySelectorAll('.inventory-needed')].map((el) => el.textContent).join(' | ');
    assert.equal(/Need (?:[2-9]|\d{2,}) unit more/.test(needed), false);
    assert.match(needed, /Need 28 g more/);
    assert.match(text, /1 package ≈ 453\.59 g/);
});
