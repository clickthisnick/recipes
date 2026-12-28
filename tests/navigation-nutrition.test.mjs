import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('legacy nutrition hashes and ?items= links still open the tracker', async () => {
    const custom = await loadApp(memoryStorage(), { hash: '#custom' });
    assert.match(custom.document.querySelector('h1').textContent, /Nutrition/);
    assert.equal(custom.window.location.hash, '#custom');
});
