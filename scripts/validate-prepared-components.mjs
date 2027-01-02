import { recipeById, walkSteps } from '../src/file.js';

const errors = [];
const recipe = recipeById('super-veggie');
if (!recipe?.preparedComponents?.length) errors.push('super-veggie is missing preparedComponents');

for (const item of recipe ? [recipe] : []) {
    const ids = new Set();
    for (const component of item.preparedComponents ?? []) {
        if (!component.id || !component.label) errors.push(`${item.id}: prepared component needs id and label`);
        if (ids.has(component.id)) errors.push(`${item.id}: duplicate prepared component ${component.id}`);
        ids.add(component.id);
        const owned = [...walkSteps(item.steps)].filter((step) => step.component === component.id);
        if (!owned.length) errors.push(`${item.id}: prepared component ${component.id} has no steps`);
    }
    for (const step of walkSteps(item.steps)) {
        if (step.component && !ids.has(step.component)) errors.push(`${item.id}: step component ${step.component} is not declared`);
        for (const id of Object.keys(step.preparedWhen ?? {})) {
            if (!ids.has(id)) errors.push(`${item.id}: preparedWhen ${id} is not declared`);
        }
    }
}

if (errors.length) {
    console.error('Prepared component validation failed:');
    for (const error of errors) console.error(`  ${error}`);
    process.exit(1);
}
console.log('Prepared component validation passed');
