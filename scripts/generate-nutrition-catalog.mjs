import { readFileSync, writeFileSync } from 'node:fs';
import { nutritionCatalog } from '../src/file.js';

const path = new URL('../nutrition-catalog.json', import.meta.url);
const json = `${JSON.stringify(nutritionCatalog())}\n`;

if (process.argv.includes('--check')) {
    let current;
    try {
        current = readFileSync(path, 'utf8');
    } catch {
        current = '';
    }
    if (current !== json) {
        console.error('nutrition-catalog.json is out of date. Run node scripts/generate-nutrition-catalog.mjs');
        process.exit(1);
    }
    console.log('nutrition-catalog.json is up to date');
} else {
    writeFileSync(path, json);
    console.log(`wrote nutrition-catalog.json (${json.length} bytes)`);
}
