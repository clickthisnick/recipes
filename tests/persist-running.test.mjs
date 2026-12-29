import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('a running cooking timer resumes after reload with the saved deadline', async () => {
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
    const endAt = Date.now() + 90_000;
    const storage = memoryStorage({
        'recipe-app-state': JSON.stringify({
            selectedRecipeIds: ['scrambled-eggs'],
            screen: 'cooking',
            cookingDone: [],
            cookingSkipped: [],
            cookingStartedAt: Date.now() - 5_000,
            cookingTimers: { [timer.id]: { status: 'running', endAt } },
        }),
    });
    const { document } = await loadApp(storage);
    const panel = document.getElementById(`step-${timer.id}`);
    assert.ok(panel, `missing timer panel ${timer.id}`);
    assert.equal(panel.classList.contains('timer'), true);
    assert.match(panel.querySelector('[data-testid="timer-left"]').textContent, /^\d+:\d{2}$/);
    const saved = JSON.parse(storage.getItem('recipe-app-state'));
    assert.equal(saved.cookingTimers[timer.id].status, 'running');
    assert.equal(saved.cookingTimers[timer.id].endAt, endAt);
});
