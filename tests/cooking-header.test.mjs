import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

const written = [];
const { document, window } = await loadApp(memoryStorage(), {
    setup({ window: win }) {
        const clipboard = {
            writeText: async (text) => {
                written.push(text);
            },
        };
        Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: clipboard });
        Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true, value: clipboard });
    },
});

function startOver() {
    document.querySelector('[data-testid="back-top"]')?.click();
    document.querySelector('[data-testid="clear-selection"]')?.click();
}

function openCooking(recipeTestId) {
    startOver();
    document.querySelector(`[data-testid="${recipeTestId}"]`).click();
    document.querySelector('[data-testid="start-cooking"]').click();
}

test('cooking top bar keeps Back, Undo, and a More menu on one row', () => {
    openCooking('recipe-blueprint-smoothie');
    const topBar = document.querySelector('[data-testid="cook-top-bar"]');
    assert.ok(topBar, 'Cooking should render a compact top bar');
    const back = topBar.querySelector('[data-testid="back-top"]');
    const undo = topBar.querySelector('[data-testid="cook-undo"]');
    const more = topBar.querySelector('[data-testid="cook-more"]');
    const summary = topBar.querySelector('[data-testid="cook-more-actions"]');
    assert.ok(back);
    assert.ok(undo);
    assert.ok(more);
    assert.match(back.textContent, /Back/);
    assert.equal(undo.textContent, 'Undo');
    assert.equal(undo.disabled, true);
    assert.equal(summary.getAttribute('aria-label'), 'More actions');
    assert.equal(summary.textContent, '⋯');
    assert.equal(topBar.contains(back) && topBar.contains(undo) && topBar.contains(more), true);

    const titleRow = document.querySelector('.recipe-title-row');
    assert.equal(titleRow.querySelector('.sound-check-btn'), null);
    assert.equal(titleRow.querySelector('.copy-link-btn'), null);
    assert.equal(titleRow.querySelector('[data-testid="log-recipe-blueprint-smoothie"]'), null);
    assert.equal(document.querySelector('.recipe-title-row + .cook-time-badge') !== null, true);
});

test('More menu reveals Sound Test and Copy, then closes after an action', async () => {
    openCooking('recipe-blueprint-smoothie');
    const more = document.querySelector('[data-testid="cook-more"]');
    more.open = true;
    const sound = more.querySelector('.sound-check-btn');
    const copy = more.querySelector('[data-testid="copy-blueprint-smoothie"]');
    assert.ok(sound, 'More menu should include Sound Test');
    assert.match(sound.textContent, /Sound Test/);
    assert.ok(copy, 'More menu should include Copy');
    assert.equal(copy.textContent, 'Copy');

    written.length = 0;
    copy.click();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(written.length, 1);
    assert.match(written[0], /recipe=blueprint-smoothie/);
    assert.equal(more.open, false);

    more.open = true;
    sound.click();
    assert.equal(more.open, false);
    const running = document.querySelector('.cook-more .sound-check-btn');
    assert.ok(running.classList.contains('timer') || /Sound Test/.test(running.textContent));
});

test('More menu closes when tapping outside', () => {
    openCooking('recipe-scrambled-eggs');
    const more = document.querySelector('[data-testid="cook-more"]');
    more.open = true;
    document.body.dispatchEvent(new window.Event('click', { bubbles: true }));
    assert.equal(more.open, false);
});

test('cooking time subtitle uses a compact estimate and elapsed line', () => {
    openCooking('recipe-blueprint-smoothie');
    const badge = document.querySelector('.cook-time-badge');
    assert.ok(badge);
    assert.equal(badge.textContent, '~8 min');
    document.querySelector('[data-testid="cook-section-next"] .panel[id^="step-"]:not(.container-step)').click();
    assert.match(badge.textContent, /^~8 min · \d+:\d{2} in · done ~\d{1,2}:\d{2}$/);
    assert.equal(/estimated /.test(badge.textContent), false);
    assert.equal(/calculated/.test(badge.textContent), false);
    assert.equal(/actual /.test(badge.textContent), false);
});

test('non-scalable cooking keeps a plain title and a compact calculated estimate', () => {
    openCooking('recipe-scrambled-eggs');
    const titleRow = document.querySelector('.recipe-title-row');
    assert.equal(titleRow.querySelector('h2').textContent, 'Scrambled Eggs (NuWave, Stainless Steel)');
    assert.equal(titleRow.querySelector('.nutrition-serving-controls'), null);
    assert.match(document.querySelector('.cook-time-badge').textContent, /^~\d+ min$/);
});

test('scalable cooking keeps the recipe name and stepper on the title row', () => {
    openCooking('recipe-blueprint-smoothie');
    const titleRow = document.querySelector('.recipe-title-row');
    assert.equal(titleRow.querySelector('h2').textContent, 'Blueprint Smoothie');
    assert.equal(document.querySelector('[data-testid="cook-servings-blueprint-smoothie"]').textContent, '×1');
    assert.ok(titleRow.querySelector('[data-testid="cook-remove-blueprint-smoothie"]'));
    assert.ok(titleRow.querySelector('[data-testid="cook-add-blueprint-smoothie"]'));
});

test('Log this recipe sits at the bottom beside the bottom Back button', () => {
    openCooking('recipe-blueprint-smoothie');
    const bottomBar = document.querySelector('[data-testid="cook-bottom-bar"]');
    const back = bottomBar.querySelector('[data-testid="back-bottom"]');
    const log = bottomBar.querySelector('[data-testid="log-recipe-blueprint-smoothie"]');
    assert.ok(bottomBar);
    assert.ok(back);
    assert.ok(log);
    assert.equal(log.textContent, 'Log this recipe');
    assert.equal(document.querySelector('#app').lastElementChild, bottomBar);
    assert.equal(document.querySelector('.recipe-title-row [data-testid="log-recipe-blueprint-smoothie"]'), null);

    log.click();
    const logs = JSON.parse(globalThis.localStorage.getItem('nutrition-tracker-logs') || '{}');
    const today = Object.values(logs)[0] || {};
    assert.equal(today['recipe:blueprint-smoothie'] > 0, true);
});
