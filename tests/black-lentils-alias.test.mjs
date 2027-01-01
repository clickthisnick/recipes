import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('the old 195g lentils id opens the unified recipe at 3×', async () => {
    const { document } = await loadApp(memoryStorage(), { search: '?recipe=ing-black-lentils-induction-195g' });
    assert.equal(document.querySelector('[data-testid="cook-servings-ing-black-lentils-induction"]').textContent, '×3');
    assert.match(document.body.textContent, /135g dry lentils/);
    assert.match(document.body.textContent, /Portion cooked lentils into thirds/);
});
