import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('opening #plan restores the planner when recipes are saved', async () => {
    const { document, window } = await loadApp(
        memoryStorage({
            'recipe-app-state': JSON.stringify({
                selectedRecipeIds: ['scrambled-eggs'],
                screen: 'select',
            }),
        }),
        { hash: '#plan' },
    );
    assert.match(document.querySelector('h1').textContent, /Day Planner/);
    assert.equal(window.location.hash, '#plan');
});
