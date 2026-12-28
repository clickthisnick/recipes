import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

test('a running cook timer keeps the serving stepper hidden after reload', async () => {
    const raw = execFileSync(
        process.execPath,
        [
            '--input-type=module',
            '-e',
            `import { recipeById, walkSteps } from './src/file.js';
             const recipe = recipeById('blueprint-smoothie');
             const timer = [...walkSteps(recipe.steps)].find((step) => step.type === 'timer' && step.durationSeconds);
             process.stdout.write(JSON.stringify({ id: timer.id }));`,
        ],
        { cwd: resolve(import.meta.dirname, '..'), encoding: 'utf8' },
    );
    const timer = JSON.parse(raw);
    const storage = memoryStorage({
        'recipe-app-state': JSON.stringify({
            selectedRecipeIds: ['blueprint-smoothie'],
            screen: 'cooking',
            cookingDone: [],
            cookingSkipped: [],
            cookingStartedAt: Date.now() - 5_000,
            cookingTimers: { [timer.id]: { status: 'running', endAt: Date.now() + 90_000 } },
        }),
    });
    const { document } = await loadApp(storage);
    const row = document.querySelector('.recipe-title-row[data-recipe-id="blueprint-smoothie"]');
    assert.ok(row);
    assert.equal(row.querySelector('.nutrition-serving-controls'), null);
    assert.equal(row.querySelector('[data-testid="cook-add-blueprint-smoothie"]'), null);
    assert.equal(row.querySelector('.cook-scale-badge'), null);
});
