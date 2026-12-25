import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('an expired cooking timer is marked done after reload', async () => {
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
            cookingTimers: { [timer.id]: { status: 'running', endAt: Date.now() - 2_000 } },
        }),
    });
    const { document } = await loadApp(storage);
    const panel = document.getElementById(`step-${timer.id}`);
    assert.ok(panel);
    assert.equal(panel.classList.contains('completed'), true);
    assert.match(panel.textContent, /completed/);
});
