import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { loadApp, memoryStorage } from './load-app.mjs';

test('Cook mode has compact recipe titles and shows notes only before cooking starts', async () => {
    const { document } = await loadApp(memoryStorage({
        'recipe-app-state': JSON.stringify({ selectedRecipeIds: ['ing-black-lentils-induction'], screen: 'cooking' }),
    }));
    const el = (id) => document.querySelector(`[data-testid="${id}"]`);
    const notes = () => document.querySelector('#app .info-step');
    assert.equal(document.querySelector('#app h1'), null);
    assert.ok(el('cook-undo'));
    assert.ok(el('cook-more-actions'));
    assert.equal(notes().hidden, false);
    const title = document.querySelector('.recipe-title-row h2');
    assert.equal(title.getAttribute('title'), title.textContent);

    const first = () => [...el('cook-section-next').querySelectorAll('.panel[id^="step-"]')]
        .find((p) => !p.classList.contains('container-step') && !p.hidden);
    first().click();
    assert.equal(notes().hidden, true);
    el('cook-undo').click();
    assert.equal(notes().hidden, false);

    first().click();
    el('cook-restart').click();
    el('cook-restart-confirm').click();
    assert.equal(notes().hidden, false);

    // Starting can also be covered solely by a saved running timer.
    const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
    const rule = css.match(/#app\.cook-screen \.recipe-title-row > h2\s*\{([^}]*)\}/)?.[1];
    assert.ok(rule);
    for (const text of ['font-size: 18px', 'font-weight: bold', 'white-space: nowrap', 'overflow: hidden', 'text-overflow: ellipsis']) {
        assert.ok(rule.includes(text), text);
    }
});
