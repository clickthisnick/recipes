import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('a paused cooking timer keeps remaining time after reload', async () => {
    const raw = execFileSync(
        process.execPath,
        [
            '--input-type=module',
            '-e',
            `import { recipeById, walkSteps } from './src/file.js';
             const recipe = recipeById('scrambled-eggs');
             const timer = [...walkSteps(recipe.steps)].find((step) => step.type === 'timer' && step.durationSeconds);
             process.stdout.write(JSON.stringify({ id: timer.id }));`,
        ],
        { cwd: resolve(import.meta.dirname, '..'), encoding: 'utf8' },
    );
    const timer = JSON.parse(raw);
    const storage = memoryStorage({
        'recipe-app-state': JSON.stringify({
            selectedRecipeIds: ['scrambled-eggs'],
            screen: 'cooking',
            cookingDone: [],
            cookingSkipped: [],
            cookingTimers: { [timer.id]: { status: 'paused', remainingMs: 75_000 } },
        }),
    });
    const { document } = await loadApp(storage);
    const panel = document.getElementById(`step-${timer.id}`);
    assert.ok(panel);
    assert.equal(panel.querySelector('[data-testid="timer-left"]').textContent, '1:15');
    assert.equal(panel.querySelector('[data-testid="timer-ends"]').textContent, 'Paused');
    assert.match(panel.querySelector('.timer-card-text').textContent, /paused/);
});
