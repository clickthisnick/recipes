import assert from 'node:assert/strict';
import test from 'node:test';
import { parseHTML } from 'linkedom';

test('blueprint flavor recipes keep separate nutrition totals', async () => {
    const { document, window } = parseHTML('<!doctype html><html><head></head><body></body></html>');
    globalThis.document = document;
    globalThis.window = window;
    for (const key of [
        'HTMLElement',
        'HTMLButtonElement',
        'HTMLInputElement',
        'HTMLSelectElement',
        'Document',
        'Node',
        'Event',
    ]) {
        if (window[key]) globalThis[key] = window[key];
    }
    window.setTimeout = (fn) => {
        fn();
        return 1;
    };
    window.clearTimeout = () => {};
    window.setInterval = () => 1;
    window.clearInterval = () => {};
    window.location = { origin: 'http://localhost:3000', pathname: '/main.html', search: '', hash: '' };
    globalThis.MutationObserver = class {
        observe() {}
        disconnect() {}
    };
    document.modelContext = {
        registerTool() {
            return Promise.resolve();
        },
    };

    await import('../src/file.js');
    document.dispatchEvent(new window.Event('DOMContentLoaded'));

    const bundle = document.querySelector('[data-testid="bundle-daily-blueprint"]').textContent;
    assert.match(bundle, /Blood Orange Longevity Mix/);
    assert.match(bundle, /Protein, Nut Mix & Olive Oil/);
    assert.equal(bundle.includes('Raspberry'), false);
    assert.equal(bundle.includes('Super Shrooms'), false);

    const startOver = () => {
        [...document.querySelectorAll('button')].find((button) => /Back/.test(button.textContent))?.click();
        document.querySelector('[data-testid="clear-selection"]')?.click();
        const search = document.querySelector('#recipe-search');
        if (search) {
            search.value = '';
            search.dispatchEvent(new window.Event('input', { bubbles: true }));
        }
    };

    /**
     * @param {string} id
     * @param {string} query
     */
    const openNutrition = (id, query) => {
        const search = document.querySelector('#recipe-search');
        search.value = query;
        search.dispatchEvent(new window.Event('input', { bubbles: true }));
        const button = document.querySelector(`[data-testid="recipe-${id}"]`);
        assert.ok(button, query);
        assert.match(button.textContent, new RegExp(query, 'i'));
        button.click();
        document.querySelector('[data-testid="open-nutrition"]').click();
        const panel = document.querySelector('.nutrition-recipe');
        assert.ok(panel);
        return panel;
    };

    const row = (panel, name) => {
        const found = [...panel.querySelectorAll('.nutrition-ingredient-row')].find((el) =>
            el.querySelector('.nutrition-ingredient-name').textContent.includes(name),
        );
        assert.ok(found, name);
        return {
            name: found.querySelector('.nutrition-ingredient-name').textContent,
            value: found.querySelector('.nutrition-ingredient-value').textContent,
            via: found.querySelector('.nutrition-provenance')?.textContent ?? '',
        };
    };

    const blood = openNutrition('blueprint-longevity-drink', 'Blood Orange');
    const bloodSub = blood.querySelector('.nutrition-recipe-sub').textContent;
    const bloodMix = row(blood, 'Longevity Mix');
    const bloodWater = row(blood, 'Water');
    assert.match(bloodSub, /152 cal/);
    assert.match(bloodSub, /· 18 g carbs/);
    assert.match(bloodMix.value, /10 cal/);
    assert.match(bloodMix.value, /· 3 g carbs/);
    assert.match(bloodMix.via, /Blood Orange/);
    assert.match(bloodWater.name, /9 fl oz Water/);
    assert.match(row(blood, 'Orange').value, /62 cal/);

    startOver();
    const raspberry = openNutrition('blueprint-longevity-drink-raspberry', 'Raspberry');
    const raspberrySub = raspberry.querySelector('.nutrition-recipe-sub').textContent;
    const raspberryMix = row(raspberry, 'Longevity Mix');
    assert.match(raspberrySub, /152 cal/);
    assert.match(raspberrySub, /· 15 g carbs/);
    assert.equal(raspberrySub === bloodSub, false);
    assert.match(raspberryMix.value, /10 cal/);
    assert.match(raspberryMix.value, /· 0 g carbs/);
    assert.equal(raspberryMix.value === bloodMix.value, false);
    assert.match(raspberryMix.via, /Raspberry/);
    assert.match(row(raspberry, 'Water').name, /9 fl oz Water/);

    startOver();
    const pudding = openNutrition('protein-nutmix-oliveoil', 'Nut Mix & Olive Oil');
    const puddingSub = pudding.querySelector('.nutrition-recipe-sub').textContent;
    assert.match(puddingSub, /750 cal/);
    assert.match(puddingSub, /· 21 g carbs/);
    assert.equal(pudding.textContent.includes('Super Shrooms'), false);

    startOver();
    const shrooms = openNutrition('protein-nutmix-oliveoil-super-shrooms', 'Super Shrooms');
    const shroomsSub = shrooms.querySelector('.nutrition-recipe-sub').textContent;
    const shroomRow = row(shrooms, 'Super Shrooms');
    assert.match(shroomsSub, /765 cal/);
    assert.match(shroomsSub, /· 25 g carbs/);
    assert.match(shroomsSub, /· 250 mg sodium/);
    assert.match(shroomsSub, /· 5 g fiber/);
    assert.equal(shroomsSub === puddingSub, false);
    assert.match(shroomRow.value, /15 cal/);
    assert.match(shroomRow.value, /· 4 g carbs/);
    assert.match(shroomRow.via, /Mushroom coffee/);
});
