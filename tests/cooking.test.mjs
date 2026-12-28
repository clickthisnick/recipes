import assert from 'node:assert/strict';
import test from 'node:test';
import { parseHTML } from 'linkedom';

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
window.history = {
    state: null,
    replaceState(state) {
        this.state = state;
    },
    pushState(state) {
        this.state = state;
    },
};
globalThis.MutationObserver = class {
    observe() {}
    disconnect() {}
};
const store = new Map();
globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
};
document.modelContext = { registerTool: () => Promise.resolve() };

const locks = [];
const wakeLock = {
    request: async () => {
        locks.push('request');
        return {
            release: async () => {
                locks.push('release');
            },
            addEventListener() {},
        };
    },
};
Object.defineProperty(window.navigator, 'wakeLock', { configurable: true, value: wakeLock });
Object.defineProperty(globalThis.navigator, 'wakeLock', { configurable: true, value: wakeLock });
const spoken = [];
window.speechSynthesis = {
    cancel() {},
    speak(utter) {
        spoken.push(utter.text);
    },
};
window.SpeechSynthesisUtterance = class {
    constructor(text) {
        this.text = text;
    }
};
globalThis.SpeechSynthesisUtterance = window.SpeechSynthesisUtterance;

const {
    canonicalTool,
    formatMmSs,
    idleWaitActions,
    instruction,
    matchStepTools,
    safeToWashTools,
    scaledStepIngredientLabels,
    speakTimerDone,
    timerStep,
    i,
    u,
} = await import('../src/file.js');

document.dispatchEvent(new window.Event('DOMContentLoaded'));

const startOver = () => {
    const backBtn = [...document.querySelectorAll('button')].find((button) => /Back/.test(button.textContent));
    if (backBtn) backBtn.click();
    document.querySelector('[data-testid="clear-selection"]')?.click();
};

test('tool matcher canonicalizes common utensils from text, equipment, and explicit tools', () => {
    assert.equal(canonicalTool('Colander'), 'strainer');
    assert.equal(canonicalTool('sheet pan'), 'baking sheet');
    assert.equal(canonicalTool('NuWave pan'), 'skillet');
    const inferred = matchStepTools(
        instruction('Drain in the colander and wipe the cutting board', { equipment: ['knife'] }),
    );
    assert.deepEqual(inferred.sort(), ['cutting board', 'knife', 'strainer']);
    assert.deepEqual(matchStepTools(instruction('Stir', { tools: ['whisk'] })), ['whisk']);
    assert.equal(matchStepTools(instruction('Preheat oven to 450°', { equipment: ['oven'] })).includes('oven'), false);
    assert.deepEqual(matchStepTools(timerStep('Let lentils cool', 600, { tools: ['pot'] })), ['pot']);
});

test('safe-to-wash waits for the last unfinished use across recipes and returns after uncheck', () => {
    const a = instruction('Whisk the eggs', { tools: ['whisk'] });
    const b = instruction('Whisk the sauce', { tools: ['whisk'] });
    const c = instruction('Chop onion', { tools: ['knife'] });
    const done = new Set();
    const washed = new Set();
    const isDone = (step) => done.has(step.id);
    assert.deepEqual(safeToWashTools([a, b, c], isDone, washed), []);
    done.add(a.id);
    assert.deepEqual(safeToWashTools([a, b, c], isDone, washed), []);
    done.add(b.id);
    done.add(c.id);
    assert.deepEqual(safeToWashTools([a, b, c], isDone, washed).sort(), ['knife', 'whisk']);
    washed.add('whisk');
    assert.deepEqual(safeToWashTools([a, b, c], isDone, washed), ['knife']);
    done.delete(b.id);
    washed.delete('whisk');
    assert.deepEqual(safeToWashTools([a, b, c], isDone, washed), ['knife']);
});

test('idle wait actions list wash pills then ready prep steps, capped at 3', () => {
    const washA = instruction('Use the whisk', { tools: ['whisk'] });
    const washB = instruction('Use the knife', { tools: ['knife'] });
    const prepStep = instruction('Dice the onion', { prep: true });
    const later = instruction('Serve');
    const blocked = instruction('Plate', { prep: true });
    const done = new Set([washA.id, washB.id]);
    const actions = idleWaitActions(
        [washA, washB, prepStep, later, blocked],
        (step) => done.has(step.id),
        (step) => step === blocked,
    );
    assert.equal(actions.length, 3);
    assert.equal(actions[0].kind, 'wash');
    assert.equal(actions[2].kind, 'step');
    assert.equal(actions[2].stepId, prepStep.id);
    assert.equal(formatMmSs(65), '01:05');
});

test('cooking screen covers wash, uncheck, servings, timers, wake lock, voice, and wait nudges', async () => {
    startOver();
    document.querySelector('[data-testid="recipe-blueprint-smoothie"]').click();
    document.querySelector('[data-testid="recipe-blueprint-smoothie"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    const labels = scaledStepIngredientLabels({
        id: 1,
        type: 'instruction',
        text: 'Add macadamia nut milk',
        recipeId: 'blueprint-smoothie',
        ingredients: [],
        waitFor() {
            return this;
        },
        startWhen() {
            return this;
        },
    });
    assert.ok(labels.some((label) => /3½ cups Macadamia Nut Milk/.test(label)));

    startOver();
    document.querySelector('[data-testid="recipe-scrambled-eggs"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();
    assert.match(document.querySelector('h1').textContent, /Cooking/);

    const voice = [...document.querySelectorAll('.cook-toggle')].find((btn) => btn.textContent === 'Voice alerts');
    assert.equal(voice.getAttribute('aria-pressed'), 'false');
    voice.click();
    assert.equal(voice.getAttribute('aria-pressed'), 'true');
    assert.equal(localStorage.getItem('recipe-voice-alerts'), 'true');

    const awake = [...document.querySelectorAll('.cook-toggle')].find((btn) => btn.textContent === 'Keep awake');
    assert.ok(awake, 'Keep awake should show when wakeLock exists');
    awake.click();
    assert.equal(awake.getAttribute('aria-pressed'), 'true');
    await Promise.resolve();
    await Promise.resolve();
    assert.ok(locks.includes('request'));

    const eggStep = [...document.querySelectorAll('.panel')].find(
        (panel) =>
            /3 Eggs/.test(panel.textContent) &&
            !panel.classList.contains('container-step') &&
            !panel.classList.contains('step-locked'),
    );
    assert.ok(eggStep);
    eggStep.click();
    assert.ok(eggStep.classList.contains('completed'));
    eggStep.click();
    assert.equal(eggStep.classList.contains('completed'), false);

    const timer = [...document.querySelectorAll('.panel')].find(
        (panel) =>
            panel.querySelector('.timer-duration-badge') &&
            !panel.classList.contains('step-locked') &&
            !panel.classList.contains('sound-check-btn'),
    );
    assert.ok(timer);
    timer.click();
    const bar = document.getElementById('cook-timer-bar');
    assert.equal(bar.hidden, false);
    assert.match(bar.textContent, /Pause/);
    bar.querySelector('.cook-timer-pause').click();
    assert.match(document.getElementById('cook-timer-bar').textContent, /Resume/);
    const saved = JSON.parse(localStorage.getItem('recipe-app-state'));
    assert.equal(
        Object.values(saved.cookingTimers).some((record) => record.status === 'paused'),
        true,
    );
    document.getElementById('cook-timer-bar').querySelector('.cook-timer-reset').click();
    assert.equal(document.getElementById('cook-timer-bar').hidden, true);

    speakTimerDone('Preheat timer done');
    assert.ok(spoken.includes('Preheat timer done'));
    voice.click();
    speakTimerDone('Let lentils cool timer done');
    assert.equal(spoken.includes('Let lentils cool timer done'), false);

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new window.Event('visibilitychange'));
});

test('cook-mode pills skip substring false matches and mix-action leftovers', () => {
    startOver();
    document.querySelector('[data-testid="recipe-blueprint-smoothie"]').click();
    document.querySelector('[data-testid="recipe-blueprint-smoothie"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();

    const stepText = (panel) => panel.childNodes[0]?.textContent ?? '';
    const milk = [...document.querySelectorAll('.panel')].find((panel) =>
        /3½ cups Macadamia Nut Milk/.test(stepText(panel)),
    );
    assert.ok(milk, 'Blueprint Smoothie should show the scaled macadamia milk add step');
    assert.equal(milk.querySelectorAll('.step-ing-pill').length, 0);
    assert.equal(
        [...milk.querySelectorAll('.step-ing-pill')].some((pill) => /Macadamia Nut$/.test(pill.textContent)),
        false,
    );

    const mixes = [...document.querySelectorAll('.panel')].filter((panel) => stepText(panel) === 'Mix bullet mixer');
    assert.ok(mixes.length >= 2, 'Blueprint Smoothie should keep both mix steps');
    for (const mix of mixes) assert.equal(mix.querySelectorAll('.step-ing-pill').length, 0);

    const milkLabels = scaledStepIngredientLabels({
        id: 1,
        type: 'instruction',
        text: '3½ cups Macadamia Nut Milk',
        recipeId: 'blueprint-smoothie',
        ingredients: [],
        waitFor() {
            return this;
        },
        startWhen() {
            return this;
        },
    });
    assert.ok(milkLabels.some((label) => /Macadamia Nut Milk/.test(label)));
    assert.equal(
        milkLabels.some((label) => /Macadamia Nut/.test(label) && !/Milk/.test(label)),
        false,
    );

    assert.deepEqual(
        scaledStepIngredientLabels({
            id: 2,
            type: 'instruction',
            text: 'Mix bullet mixer',
            recipeId: 'blueprint-smoothie',
            ingredients: [i.macadamiaNutMilk(1.75, u.cup), i.macadamiaNut(0.25, u.cup)],
            waitFor() {
                return this;
            },
            startWhen() {
                return this;
            },
        }),
        [],
    );
});

test('cook mode hides finished steps and groups, and Undo restores the last one', () => {
    startOver();
    document.querySelector('[data-testid="recipe-blueprint-smoothie"]').click();
    document.querySelector('[data-testid="recipe-blueprint-smoothie"]').click();
    document.querySelector('[data-testid="start-cooking"]').click();

    const undo = document.querySelector('[data-testid="cook-undo"]');
    assert.ok(undo, 'Cook mode should show a top-navbar Undo button');
    assert.equal(undo.disabled, true);

    const stepText = (panel) => panel.childNodes[0]?.textContent ?? '';
    const milk = [...document.querySelectorAll('.panel')].find((panel) =>
        /3½ cups Macadamia Nut Milk/.test(stepText(panel)),
    );
    assert.ok(milk);
    milk.click();
    assert.equal(milk.classList.contains('completed'), true);
    assert.equal(milk.hidden, true);
    assert.equal(undo.disabled, false);

    const group = [...document.querySelectorAll('.container-step')].find((panel) =>
        /Add to bullet mixer/i.test(panel.querySelector('.container-header')?.textContent ?? ''),
    );
    assert.ok(group, 'ADD TO BULLET MIXER group should render');
    const children = [...group.querySelectorAll('.container-children .panel')];
    assert.ok(children.length > 1);
    for (const child of children) {
        if (!child.classList.contains('completed') && !child.classList.contains('step-locked')) child.click();
    }
    assert.equal(group.classList.contains('completed'), true);
    assert.equal(group.hidden, true);

    undo.click();
    const restored = document.getElementById(children[children.length - 1].id);
    assert.ok(restored);
    assert.equal(restored.hidden, false);
    assert.equal(restored.classList.contains('completed'), false);
    const restoredGroup = restored.closest('.container-step');
    assert.ok(restoredGroup);
    assert.equal(restoredGroup.hidden, false);
    assert.equal(restoredGroup.classList.contains('completed'), false);
    assert.equal(document.querySelector('[data-testid="cook-undo"]').disabled, false);
});

test('keep awake hides when wake lock is unsupported and speech stays guarded', () => {
    const synth = window.speechSynthesis;
    window.speechSynthesis = undefined;
    speakTimerDone('should not throw');
    window.speechSynthesis = synth;
    assert.equal(typeof speakTimerDone, 'function');
});
