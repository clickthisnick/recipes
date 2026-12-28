import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import test from 'node:test';
import { loadApp, memoryStorage } from './load-app.mjs';

function smoothieSteps() {
    const raw = execFileSync(
        process.execPath,
        [
            '--input-type=module',
            '-e',
            `import { recipeById, walkSteps } from './src/file.js';
             const recipe = recipeById('blueprint-smoothie');
             const steps = [...walkSteps(recipe.steps)];
             const step = steps.find((entry) => entry.type !== 'info' && !entry.prepOnly);
             process.stdout.write(JSON.stringify({ stepId: step.id }));`,
        ],
        { cwd: resolve(import.meta.dirname, '..'), encoding: 'utf8' },
    );
    return JSON.parse(raw);
}

test('saved cook progress keeps the stepper hidden after reload', async () => {
    const { stepId } = smoothieSteps();
    const storage = memoryStorage({
        'recipe-app-state': JSON.stringify({
            selectedRecipeIds: ['blueprint-smoothie', 'blueprint-smoothie'],
            screen: 'cooking',
            cookingDone: [stepId],
            cookingSkipped: [],
            cookingUndo: [stepId],
            cookingStartedAt: Date.now() - 5_000,
            cookingTimers: {},
        }),
    });
    const { document } = await loadApp(storage);
    const row = document.querySelector('.recipe-title-row[data-recipe-id="blueprint-smoothie"]');
    assert.ok(row);
    assert.equal(row.querySelector('.nutrition-serving-controls'), null);
    assert.equal(row.querySelector('[data-testid="cook-add-blueprint-smoothie"]'), null);
    assert.equal(row.querySelector('.cook-scale-badge')?.textContent, '×2');
});
