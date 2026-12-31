import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('shopping list prefers cheaper Subscribe and Save links and keeps the store link', async () => {
    const storage = memoryStorage({
        'recipe-app-state': JSON.stringify({
            selectedRecipeIds: ['blueprint-smoothie', 'super-veggie', 'asian-dense-bean-salad', 'asian-dense-bean-salad-original'],
            screen: 'shopping',
        }),
    });
    const { document } = await loadApp(storage);
    const app = await import('../src/file.js');

    const almonds = [...document.querySelectorAll('.shopping-item')].find((item) => /Almonds/.test(item.textContent));
    assert.ok(almonds, 'almonds');
    const almondLinks = [...almonds.querySelectorAll('a.purchase-link')];
    assert.equal(almondLinks.length, 2);
    assert.match(almondLinks[0].textContent, /Subscribe & Save/);
    assert.match(almondLinks[0].textContent, /\$7\.5/);
    assert.match(almondLinks[1].textContent, /Whole Foods/);
    assert.equal(almondLinks[0].getAttribute('rel'), 'noopener noreferrer');
    assert.equal(almondLinks[1].getAttribute('rel'), 'noopener noreferrer');
    assert.equal(almondLinks[0].classList.contains('default-product'), true);

    const lentils = [...document.querySelectorAll('.shopping-item')].find((item) => /Black Lentils/.test(item.textContent));
    const lentilLinks = [...lentils.querySelectorAll('a.purchase-link')];
    assert.equal(lentilLinks.length, 2);
    assert.match(lentilLinks[0].textContent, /Whole Foods/);
    assert.match(lentilLinks[1].textContent, /Subscribe & Save/);

    const beans = app.i.blackBean(1, app.u.cup);
    assert.equal(beans.products[0].size, 15);
    assert.equal(beans.products[0].listings[0].price, 1.39);
    assert.equal(beans.products[1].listings[0].subscribeAndSave, true);
    assert.equal(beans.products[1].listings[0].price, 1.31);
    assert.ok(1.39 / 15 < 1.31 / 13.4);

    const cannellini = [...document.querySelectorAll('.shopping-item')].find((item) => /Cannellini/.test(item.textContent));
    const cannelliniLinks = [...cannellini.querySelectorAll('a.purchase-link')];
    assert.match(cannelliniLinks[0].textContent, /Subscribe & Save/);
    assert.match(cannelliniLinks[0].textContent, /sea salt/);
    assert.ok(cannelliniLinks.some((link) => /Unsalted/.test(link.textContent)));

    const nibs = app.i.cocoaNibs(1, app.u.tsp);
    assert.equal(nibs.products[0].brand, 'Viva Naturals');
    assert.equal(nibs.products[0].nutrition.tsp.calories, 190 / 9);
    assert.equal(app.i.brazilNut(1, app.u.unit).nutrition.unit.selenium, 96);
    assert.equal(app.i.cannelliniBean(1, app.u.cup).nutrition.cup.sodium, 10);
    assert.equal(app.i.macadamiaNut(1, app.u.cup).products[1].listings[0].subscribeAndSave, undefined);
    assert.equal(app.i.vanillaExtract(1, app.u.tsp).products[0].listings[0].store, 'Whole Foods');
    assert.equal(app.i.kale(1, app.u.gram).products[0].listings.some((listing) => listing.subscribeAndSave), false);
});
