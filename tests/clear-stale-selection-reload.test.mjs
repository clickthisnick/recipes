import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('a saved select-screen selection is not restored after reload', async () => {
    const { document } = await loadApp(memoryStorage({
        'recipe-app-state': JSON.stringify({
            selectedRecipeIds: ['super-veggie', 'scrambled-eggs'],
            screen: 'select',
        }),
    }));
    assert.equal(document.querySelectorAll('.recipe-btn.selected').length, 0);
});
