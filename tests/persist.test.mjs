import assert from 'node:assert/strict';
import test from 'node:test';
import { cookingTimerRestore, normalizeCookingTimers } from '../src/site-logic.js';

test('saved cooking timers restore as running, paused, or completed', () => {
    const now = 1_000_000;
    assert.deepEqual(normalizeCookingTimers(null), {});
    assert.deepEqual(
        normalizeCookingTimers({
            12: { status: 'running', endAt: now + 5000, gateRetry: true },
            13: { status: 'paused', remainingMs: 2500 },
            14: { status: 'completed' },
            nope: { status: 'running', endAt: now },
            15: { status: 'running', endAt: 'soon' },
        }),
        {
            12: { status: 'running', endAt: now + 5000, gateRetry: true },
            13: { status: 'paused', remainingMs: 2500, gateRetry: false },
            14: { status: 'completed' },
        },
    );

    assert.deepEqual(cookingTimerRestore(undefined, now), { action: 'none' });
    assert.deepEqual(cookingTimerRestore({ status: 'completed' }, now), { action: 'complete' });
    assert.deepEqual(cookingTimerRestore({ status: 'paused', remainingMs: 2500, gateRetry: false }, now), {
        action: 'paused',
        remainingMs: 2500,
        gateRetry: false,
    });
    assert.deepEqual(cookingTimerRestore({ status: 'paused', remainingMs: 0 }, now), { action: 'complete' });
    assert.deepEqual(cookingTimerRestore({ status: 'running', endAt: now + 4000, gateRetry: false }, now), {
        action: 'resume',
        endAt: now + 4000,
        remainingMs: 4000,
        gateRetry: false,
    });
    assert.deepEqual(cookingTimerRestore({ status: 'running', endAt: now - 10, gateRetry: true }, now), {
        action: 'complete',
        dueAt: now - 10,
    });
});
