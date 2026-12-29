import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('all lentil variants wait for cooldown before cleaning the pot and strainer', async () => {
    const storage = memoryStorage();
    const { document } = await loadApp(storage);
    const app = await import('../src/file.js');
    const el = (id) => document.querySelector(`[data-testid="${id}"]`);
    const section = (p) => p.closest('.cook-section')?.getAttribute('data-testid');
    const settle = () => new Promise((r) => setTimeout(r, 0));
    const finish = (p) => {
        p.click();
        if (p.classList.contains('timer')) { p.click(); p.click(); p.click(); }
    };
    for (const [id, servings] of [
        ['ing-black-lentils-induction', 1],
        ['ing-black-lentils-induction', 3],
        ['ing-black-lentils-induction-130g', 1],
        ['ing-black-lentils-gas', 1],
    ]) {
        el('back-top')?.click();
        el('clear-selection')?.click();
        if (!el(`recipe-${id}`) || id.includes('gas') || id.includes('130g')) {
            const toggle = document.querySelector('.show-hidden-toggle');
            if (toggle && !el(`recipe-${id}`)) toggle.click();
        }
        assert.ok(el(`recipe-${id}`), id);
        el(`recipe-${id}`).click();
        if (id === 'ing-black-lentils-induction' && app.getServings(id) !== servings) {
            el(`${servings === 1 ? 'remove' : 'add'}-serving-${id}`).click();
        }
        el('start-cooking').click();
        assert.equal(app.getServings(id), servings, id);
        const panels = () => [...document.querySelectorAll('#app .cook-section .panel[id^="step-"]')];
        const panel = (text) => panels().find((p) => !p.classList.contains('container-step') && p.textContent.startsWith(text));
        const cleanupIds = ['Rinse pot', 'Clean and put away strainer'].map((t) => {
            assert.ok(panel(t), `${id}: ${t}`);
            return panel(t).id;
        });
        const coolId = panel('Let lentils cool').id;
        for (let n = 0; n < 30 && section(document.getElementById(coolId)) !== 'cook-section-next'; n++) {
            const p = [...el('cook-section-next').querySelectorAll('.panel[id^="step-"]')]
                .find((p) => !p.hidden && !p.matches('.container-step, .completed, .skipped'));
            assert.ok(p, id);
            finish(p);
            await settle();
        }
        let cool = document.getElementById(coolId);
        assert.equal(section(cool), 'cook-section-next', id);
        cool.click();
        for (const cid of cleanupIds) assert.equal(section(document.getElementById(cid)), 'cook-section-future', id);
        cool.click(); cool.click(); cool.click();
        for (const cid of cleanupIds) assert.equal(section(document.getElementById(cid)), 'cook-section-next', id);
        el('cook-undo').click();
        cool = document.getElementById(coolId);
        assert.equal(section(cool), 'cook-section-timers', id);
        for (const cid of cleanupIds) assert.equal(section(document.getElementById(cid)), 'cook-section-future', id);

        assert.equal(el('cook-toggle-future').getAttribute('aria-expanded'), 'false');
        assert.equal(el('cook-toggle-completed').getAttribute('aria-expanded'), 'false');
        assert.equal(document.querySelectorAll('.cook-section')[3], el('cook-section-completed'));
        el('cook-toggle-completed').click();
        assert.equal(el('cook-toggle-completed').getAttribute('aria-expanded'), 'true');
        assert.equal(JSON.parse(storage.getItem('recipe-app-state')).cookSectionExpanded.completed, true);
        const completed = el('cook-section-completed').querySelector('.panel');
        assert.ok(completed);
        const before = storage.getItem('recipe-app-state');
        completed.click();
        assert.equal(storage.getItem('recipe-app-state'), before);
        el('cook-restart').click();
        el('cook-restart-confirm').click();
        assert.equal(el('cook-toggle-completed').getAttribute('aria-expanded'), 'false');
        assert.match(document.querySelector('.cook-time-badge').textContent, /^~\d+ min$/);

        const title = document.querySelector('.recipe-title-row h2');
        Object.defineProperty(title, 'clientWidth', { configurable: true, value: 200 });
        const original = title.getBoundingClientRect;
        title.getBoundingClientRect = () => {
            const size = parseFloat(title.style.fontSize || '18');
            return { height: (size > 15 ? 3 : 2) * size * 1.333333 };
        };
        const originalStyle = window.getComputedStyle;
        window.getComputedStyle = (e) => ({ lineHeight: `${parseFloat(e.style.fontSize || '18') * 1.333333}px` });
        window.dispatchEvent(new window.Event('resize'));
        window.getComputedStyle = originalStyle;
        assert.equal(title.style.fontSize, '15px');
        title.getBoundingClientRect = original;
    }
});
