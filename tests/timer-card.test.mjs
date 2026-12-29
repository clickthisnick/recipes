import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';
import { normalizeCookingTimers } from '../src/site-logic.js';

const clock = (ms) => {
    const d = new Date(ms);
    return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
};

test('running timer cards separate local start, countdown, and end times and restore them', async () => {
    const storage = memoryStorage({
        'recipe-app-state': JSON.stringify({ selectedRecipeIds: ['ing-black-lentils-induction'], screen: 'cooking' }),
    });
    const { document } = await loadApp(storage);
    let panel;
    for (let n = 0; n < 20; n++) {
        panel = [...document.querySelectorAll('[data-testid="cook-section-next"] .panel[id^="step-"]')]
            .find((p) => !p.classList.contains('container-step') && !p.hidden);
        assert.ok(panel);
        if (panel.querySelector('.timer-duration-badge')) break;
        panel.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.ok(panel.querySelector('.timer-duration-badge'));
    assert.equal(panel.querySelector('.timer-times'), null);
    const description = panel.firstChild.textContent;
    panel.click();
    const id = panel.id;
    const record = JSON.parse(storage.getItem('recipe-app-state')).cookingTimers[id.replace('step-', '')];
    const value = (d, key) => d.getElementById(id).querySelector(`[data-testid="timer-${key}"]`).textContent;
    assert.deepEqual([...panel.querySelectorAll('.timer-time-label')].map((e) => e.textContent), ['Started', 'Left', 'Ends']);
    assert.equal(value(document, 'started'), clock(record.startedAt));
    assert.equal(value(document, 'ends'), clock(record.endAt));
    const seconds = Math.round((record.endAt - record.startedAt) / 1000);
    assert.equal(value(document, 'left'), `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);
    assert.equal(panel.children[0].className, 'timer-times');
    assert.equal(panel.children[1].className, 'timer-card-text');
    assert.equal(panel.children[1].textContent, description);

});

test('saved timers retain valid start times and support legacy records', () => {
    assert.deepEqual(normalizeCookingTimers({
        1: { status: 'running', endAt: 5000, startedAt: 1000 },
        2: { status: 'paused', remainingMs: 1000, startedAt: 500 },
        3: { status: 'running', endAt: 5000, startedAt: 'invalid' },
    }), {
        1: { status: 'running', endAt: 5000, startedAt: 1000, gateRetry: false },
        2: { status: 'paused', remainingMs: 1000, startedAt: 500, gateRetry: false },
        3: { status: 'running', endAt: 5000, gateRetry: false },
    });
});
