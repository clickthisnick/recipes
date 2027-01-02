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
    assert.match(bundle, /Morning Blueprint Vitamin Mix/);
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
        const table = document.querySelector('[data-testid="nutrition-main-table"]');
        assert.ok(table);
        return table;
    };

    const recipeRow = (table, id) => {
        const row = table.querySelector(`[data-testid="nutrition-row-${id}"]`);
        assert.ok(row, id);
        return [...row.querySelectorAll('td')].map((cell) => cell.textContent);
    };

    const advanced = () => {
        const panel = document.querySelector('[data-testid="nutrition-advanced"]');
        assert.ok(panel);
        panel.open = true;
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

    const blood = openNutrition('blueprint-longevity-drink', 'Morning Blueprint Vitamin Mix');
    const bloodMacros = recipeRow(blood, 'blueprint-longevity-drink');
    const bloodPanel = advanced();
    const bloodMix = row(bloodPanel, 'Longevity Mix');
    const bloodWater = row(bloodPanel, 'Water');
    assert.equal(bloodMacros[0], '159');
    assert.equal(bloodMacros[2], '20.5');
    assert.match(bloodMix.value, /10 cal/);
    assert.match(bloodMix.value, /· 3 g carbs/);
    assert.match(bloodMix.via, /Blood Orange/);
    assert.match(bloodWater.name, /9 fl oz Water/);
    assert.match(row(bloodPanel, 'Orange').value, /69 cal/);

    startOver();
    const raspberry = openNutrition('blueprint-longevity-drink-raspberry', 'Raspberry');
    const raspberryMacros = recipeRow(raspberry, 'blueprint-longevity-drink-raspberry');
    const raspberryPanel = advanced();
    const raspberryMix = row(raspberryPanel, 'Longevity Mix');
    assert.equal(raspberryMacros[0], '159');
    assert.equal(raspberryMacros[2], '17.5');
    assert.notDeepEqual(raspberryMacros, bloodMacros);
    assert.match(raspberryMix.value, /10 cal/);
    assert.match(raspberryMix.value, /· 0 g carbs/);
    assert.equal(raspberryMix.value === bloodMix.value, false);
    assert.match(raspberryMix.via, /Raspberry/);
    assert.match(row(raspberryPanel, 'Water').name, /9 fl oz Water/);

    startOver();
    const pudding = openNutrition('protein-nutmix-oliveoil', 'Nut Mix & Olive Oil');
    const puddingMacros = recipeRow(pudding, 'protein-nutmix-oliveoil');
    assert.equal(puddingMacros[0], '750');
    assert.equal(puddingMacros[2], '21');
    assert.equal(pudding.textContent.includes('Super Shrooms'), false);

    startOver();
    const shrooms = openNutrition('protein-nutmix-oliveoil-super-shrooms', 'Super Shrooms');
    const shroomsMacros = recipeRow(shrooms, 'protein-nutmix-oliveoil-super-shrooms');
    const shroomsPanel = advanced();
    const shroomRow = row(shroomsPanel, 'Super Shrooms');
    assert.equal(shroomsMacros[0], '765');
    assert.equal(shroomsMacros[2], '25');
    assert.match(shroomsPanel.textContent, /250 mg/);
    assert.match(shroomsPanel.textContent, /5 g/);
    assert.notDeepEqual(shroomsMacros, puddingMacros);
    assert.match(shroomRow.value, /15 cal/);
    assert.match(shroomRow.value, /· 4 g carbs/);
    assert.match(shroomRow.via, /Mushroom coffee/);
});
