'use strict';

const { readFileSync } = require('fs');
const { resolve } = require('path');

const src = readFileSync(resolve(__dirname, '../src/file.js'), 'utf8');
const lines = src.split('\n');

const errors = [];
const warnings = [];

// ── Check 0: unlockAudioContext() must prime the actual shared alarm audio element ────────
//
// Regression guard for a real production bug: unlockAudioContext() used to instantiate a
// separate throwaway `new Audio(...)` to "unlock" playback on first click. Some browsers
// (notably Safari) scope autoplay permission per media element, granted only once that
// specific element has been played directly during a user gesture — unlocking an unrelated
// element doesn't transfer to the real alarm `audio` singleton. Its later play() calls
// (always triggered from a setInterval callback when a timer rings, never a gesture) then
// get rejected with NotAllowedError the first time a real (non-instant) timer tries to fire —
// exactly the failure mode this check exists to prevent from ever being reintroduced.
{
    const fnMatch = src.match(/function unlockAudioContext\(\) \{([\s\S]*?)\n\}/);
    if (!fnMatch) {
        errors.push('Could not find unlockAudioContext() to verify it primes the shared alarm audio element.');
    } else {
        const body = fnMatch[1];
        if (/new Audio\(/.test(body)) {
            errors.push(
                'unlockAudioContext() creates a separate "new Audio(...)" instance instead of priming the ' +
                    'shared alarm `audio` element — this regresses the NotAllowedError bug (see comment above ' +
                    'this check). It must call `audio.play()` on the shared element directly.',
            );
        }
        if (!/\baudio\.play\(\)/.test(body)) {
            errors.push(
                'unlockAudioContext() no longer calls audio.play() on the shared alarm element — real timers may fail to ring with NotAllowedError.',
            );
        }
    }
}

// ── Check 1: consecutive .add() calls on the same equipment ──────────────────

const addCalls = [];
for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s+s\((\w+)\.add\(/);
    if (m) addCalls.push({ lineNum: i + 1, lineIdx: i, variable: m[1] });
}

for (let i = 0; i < addCalls.length - 1; i++) {
    const a = addCalls[i];
    const b = addCalls[i + 1];
    if (a.variable !== b.variable) continue;
    const between = lines.slice(a.lineIdx + 1, b.lineIdx);
    if (!between.some((l) => /^\s+s\(/.test(l))) {
        errors.push(`line ${a.lineNum}: consecutive .add() on "${a.variable}" — consolidate into a single add()`);
    }
}

// ── Check 2: redundant nutrition entries covered by a conversion ──────────────
//
// If an ingredientFactory defines a conversion from unit A → B (any factor),
// and also has nutrition entries keyed by both A and B, one is redundant —
// the conversion system derives one from the other at runtime.
// A secondary check catches identical value objects (implicit factor: 1).

// Build u.<varName>.name → string map from the `export const u = { ... }` block
const unitNameMap = {};
let inUnitBlock = false;
for (const line of lines) {
    if (/^export const u\s*=\s*\{/.test(line)) {
        inUnitBlock = true;
        continue;
    }
    if (inUnitBlock) {
        if (/^\}/.test(line)) break;
        const m = line.match(/^\s+(\w+):\s*\{[^}]*name:\s*'([^']*)'/);
        if (m) unitNameMap[m[1]] = m[2];
    }
}

function resolveUnit(expr) {
    const m = expr && expr.trim().match(/^u\.(\w+)\.name$/);
    return m ? (unitNameMap[m[1]] ?? null) : null;
}

// ── Check 4 (warning-only): nutrition that's all-zero across every field ─────────────────
//
// A `nutrition` entry where every macro is exactly 0 usually means a placeholder was never
// filled in with real data, rather than a genuinely calorie-free ingredient. Water is a
// legitimate all-zero case; most things aren't. Ingredients on this list are known,
// deliberate zero-placeholders (e.g. a spice whose Amazon listing has an image-only label) —
// add a key here once you've confirmed the zero is intentional, to silence this warning.
const EXPECTED_ZERO_NUTRITION = [
    'parsleyFlakes',
    'garlicPowder',
    'onionPowder',
    'blackPepper',
    'bakingSoda',
    'paprika',
    'thyme',
    'rosemary',
    'dillWeed',
    'whiteVinegar',
    'champagneVinegar',
    'water',
    'creatine',
    'essentialCapsules',
    'advancedAntioxidants',
    'ashwagandhaRhodiola',
    'essentialMicrobiome',
    'avocadoOil',
    'iceCube',
    'allulose',
    'mapleExtract',
    'vanillaPowder',
    'gingerAle',
];

const ZERO_CHECK_FIELDS = [
    'calories',
    'fat',
    'saturatedFat',
    'transFat',
    'cholesterol',
    'carbs',
    'sodium',
    'sugar',
    'protein',
    'fiber',
];

function isAllZeroNutritionValue(val) {
    return ZERO_CHECK_FIELDS.every((field) => {
        const m = val.match(new RegExp(`\\b${field}:\\s*(-?\\d+(?:\\.\\d+)?)`));
        return m && Number(m[1]) === 0;
    });
}

// Per-ingredient state
let tracking = false;
let ingredientName = '';
let ingredientKey = '';
let ingredientLine = 0;
let depth = 0; // brace depth relative to start of ingredient's defaults object

let section = null; // 'conversions' | 'nutrition' | null
let sectionDepth = 0; // depth level that direct children of this section sit at

let conversionPairs = []; // { from, to } — ingredient-wide (conversions are shared across all its products)
let nutritionKeys = []; // string[] — reset per nutrition BLOCK (see checkNutritionBlock), not per ingredient
let nutritionValues = []; // { key, val, lineNum } — same per-block scope as nutritionKeys
let allNutritionEntries = []; // { val, lineNum } — ingredient-wide, for the all-zero check (Check 4) only

function resetIngredient() {
    tracking = false;
    section = null;
    conversionPairs = [];
    nutritionKeys = [];
    nutritionValues = [];
    allNutritionEntries = [];
}

// Runs the two redundancy checks scoped to a single `nutrition: { ... }` block, then clears
// nutritionKeys/nutritionValues for the next block. Scoping matters because a category
// ingredient's different products each carry their own full nutrition block (see the
// Product/Listing model) — two products coincidentally using the same unit key, or even
// identical placeholder values, isn't redundant the way two keys *within the same block*
// duplicating each other would be.
function checkNutritionBlock() {
    for (const { from, to } of conversionPairs) {
        if (nutritionKeys.includes(from) && nutritionKeys.includes(to)) {
            errors.push(
                `line ${ingredientLine}: "${ingredientName}" — nutrition has entries for both` +
                    ` "${from}" and "${to}" but a conversion between them already exists;` +
                    ` remove the redundant entry`,
            );
        }
    }

    // Skip all-zero entries here — two placeholder zeros always look "identical" regardless
    // of unit (0 calories/tsp and 0 calories/oz aren't evidence of a real 1:1 factor between
    // a teaspoon and an ounce, just an artifact of neither having real data yet).
    for (let a = 0; a < nutritionValues.length; a++) {
        if (isAllZeroNutritionValue(nutritionValues[a].val)) continue;
        for (let b = a + 1; b < nutritionValues.length; b++) {
            if (nutritionValues[a].val === nutritionValues[b].val) {
                errors.push(
                    `line ${nutritionValues[b].lineNum}: "${ingredientName}" — nutrition values for` +
                        ` "${nutritionValues[a].key}" and "${nutritionValues[b].key}" are identical;` +
                        ` use a conversion with factor: 1 instead`,
                );
            }
        }
    }

    nutritionKeys = [];
    nutritionValues = [];
}

function flushIngredient() {
    if (!tracking) return;

    // Check 4: nutrition that's all-zero across every field (see comment above EXPECTED_ZERO_NUTRITION)
    if (!EXPECTED_ZERO_NUTRITION.includes(ingredientKey)) {
        for (const entry of allNutritionEntries) {
            if (isAllZeroNutritionValue(entry.val)) {
                warnings.push(
                    `line ${entry.lineNum}: "${ingredientName}" (${ingredientKey}) — nutrition for "${entry.key}" is all zero;` +
                        ` add real data, or add "${ingredientKey}" to EXPECTED_ZERO_NUTRITION if intentional`,
                );
            }
        }
    }

    resetIngredient();
}

for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Detect a new ingredientFactory (only when not mid-tracking, or on new ones)
    if (!tracking) {
        const m = line.match(/(\w+):\s*ingredientFactory\('([^']+)'/);
        if (m) {
            ingredientKey = m[1];
            ingredientName = m[2];
            ingredientLine = i + 1;
            tracking = true;
            depth = 0;
            // fall through to process braces on this same line
        }
    }

    if (!tracking) continue;

    // Compute brace delta for this line
    let delta = 0;
    for (const ch of line) {
        if (ch === '{') delta++;
        else if (ch === '}') delta--;
    }

    // Detect section opens *before* updating depth so sectionDepth = post-update depth
    if (section === null && delta > 0) {
        if (/\bconversions\s*:\s*\{/.test(line)) {
            section = 'conversions';
            sectionDepth = depth + delta;
        } else if (/\bnutrition\s*:\s*\{/.test(line)) {
            section = 'nutrition';
            sectionDepth = depth + delta;
        }
    }

    const prevDepth = depth;
    depth += delta;

    // Close active section when depth drops below where it opened
    if (section !== null && depth < sectionDepth) {
        if (section === 'nutrition') checkNutritionBlock();
        section = null;
    }

    // Extract entries from the active section (direct children sit at sectionDepth)
    if (section === 'conversions' && depth === sectionDepth) {
        // [u.X.name]: { to: u.Y, factor: N }
        const m = line.match(/\[([^\]]+)\]:\s*\{[^}]*\bto:\s*(u\.\w+)/);
        if (m) {
            const from = resolveUnit(m[1].trim());
            const toVar = m[2].trim().replace(/^u\./, '');
            const to = unitNameMap[toVar] ?? null;
            if (from && to) conversionPairs.push({ from, to });
        }
    }

    if (section === 'nutrition' && depth === sectionDepth) {
        // [u.X.name]: { servings: N, ... }
        const m = line.match(/\[([^\]]+)\]:\s*(\{[^}]+\})/);
        if (m) {
            const key = resolveUnit(m[1].trim());
            const val = m[2].replace(/\s+/g, ' ').trim();
            if (key) {
                nutritionKeys.push(key);
                nutritionValues.push({ key, val, lineNum: i + 1 });
                allNutritionEntries.push({ key, val, lineNum: i + 1 });
            }
        }
    }

    // Flush ingredient when its defaults object closes (depth returns to 0 after being positive)
    if (prevDepth > 0 && depth <= 0) {
        flushIngredient();
        depth = 0;
    }
}
flushIngredient(); // catch the last ingredient

// ── Check 3 (warning-only): step text mentions equipment/ingredients it doesn't declare ──
//
// Heuristic, not exhaustive: scans the literal text passed to instruction()/prep()/info()/
// Timer.set()/Timer.gate()/timerStep() calls for words that match a known equipment type or
// ingredient name, then checks whether that step's `equipment:`/`ingredients:` options array
// actually references it (by literal string, by an `X.name` where X is a var built from the
// matching equipment factory, or by a var/inline call built from the matching ingredient
// factory). Steps built via Equipment methods (.add(), .mix(), etc.) already populate these
// arrays automatically and aren't scanned. False positives are expected — this never fails
// the build.

function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Equipment vocabulary: types declared in `export const e = { ... }`, plus any ad-hoc string
// literals used directly in an `equipment: [...]` array (covers e.g. 'sheet pan', which isn't
// backed by an Equipment instance).
const equipmentWords = new Set();
const factoryType = {};
{
    const eBlock = src.match(/export const e = \{([\s\S]*?)\n\};/);
    if (eBlock) {
        for (const m of eBlock[1].matchAll(
            /(\w+):\s*(?:\/\*\*.*?\*\/\s*)?\([^)]*\)\s*=>\s*new (\w+)\((?:'([^']+)')?/g,
        )) {
            const type = (m[3] || m[1]).toLowerCase();
            factoryType[m[1]] = type;
            equipmentWords.add(type);
        }
    }
    for (const m of src.matchAll(/equipment:\s*\[([^\]]*)\]/g)) {
        for (const lit of m[1].matchAll(/'([^']+)'/g)) equipmentWords.add(lit[1].toLowerCase());
    }
}

// var name -> equipment type, from `const X = e.pot(...)` etc.
const equipmentVarType = {};
for (const m of src.matchAll(/const (\w+)\s*=\s*e\.(\w+)\(/g)) {
    if (factoryType[m[2]]) equipmentVarType[m[1]] = factoryType[m[2]];
}

// Ingredient vocabulary: display names from `key: ingredientFactory('Display Name'` plus
// `key: ingredientFactory(name || keyToName(key))` shorthand entries declared via
// `simpleIngredients({ key: 'Override' | '' })`. For multi-word names, also index the
// trailing noun alone (e.g. "lentils" for "Black Lentils") since step text is often brief
// ("Cook lentils"). A phrase can map to more than one ingredient key (e.g. "vinegar" from
// both "White Vinegar" and "Rice Vinegar") — coverage passes if any of them is declared.
function keyToName(key) {
    return key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
}

const ingredientKeyByPhrase = new Map(); // phrase -> Set<key>
function registerIngredientPhrase(display, key) {
    const full = display
        .toLowerCase()
        .replace(/\s*\([^)]*\)/g, '')
        .trim(); // strip parenthetical notes
    if (full.length >= 3) {
        if (!ingredientKeyByPhrase.has(full)) ingredientKeyByPhrase.set(full, new Set());
        ingredientKeyByPhrase.get(full).add(key);
    }
    const words = full.split(/\s+/);
    const last = words[words.length - 1];
    if (words.length > 1 && last.length >= 4) {
        if (!ingredientKeyByPhrase.has(last)) ingredientKeyByPhrase.set(last, new Set());
        ingredientKeyByPhrase.get(last).add(key);
    }
}

for (const m of src.matchAll(/(\w+):\s*ingredientFactory\('([^']+)'/g)) {
    registerIngredientPhrase(m[2], m[1]);
}
const simpleBlock = src.match(/\.\.\.simpleIngredients\(\{([\s\S]*?)\}\)/);
if (simpleBlock) {
    for (const m of simpleBlock[1].matchAll(/(\w+):\s*'([^']*)'/g)) {
        registerIngredientPhrase(m[2] || keyToName(m[1]), m[1]);
    }
}

// var name -> ingredient key, from `const X = i.someKey(...)`. Not scope-aware (global
// approximation), but good enough for a best-effort lint check.
const ingredientVarKey = {};
for (const m of src.matchAll(/const (\w+)\s*=\s*i\.(\w+)\(/g)) {
    ingredientVarKey[m[1]] = m[2];
}

const equipmentPhrases = [...equipmentWords].sort((a, b) => b.length - a.length);
const ingredientPhraseList = [...ingredientKeyByPhrase.keys()].sort((a, b) => b.length - a.length);

// Returns matched phrases, masking each match before testing shorter phrases so e.g. "oven"
// isn't separately reported when "toaster oven" already matched the same words.
function matchPhrases(text, phrases) {
    let masked = text;
    const found = [];
    for (const phrase of phrases) {
        const re = new RegExp(`\\b${escapeRegex(phrase)}\\b`, 'i');
        if (re.test(masked)) {
            found.push(phrase);
            masked = masked.replace(new RegExp(`\\b${escapeRegex(phrase)}\\b`, 'ig'), (s) => ' '.repeat(s.length));
        }
    }
    return found;
}

// Splits a raw argument-list string on top-level commas (ignoring commas nested inside
// (), [], {}, or string/template literals).
function splitTopLevelArgs(str) {
    const args = [];
    let depth = 0;
    let current = '';
    for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (ch === "'" || ch === '"' || ch === '`') {
            const quote = ch;
            current += ch;
            i++;
            while (i < str.length && str[i] !== quote) {
                if (str[i] === '\\') {
                    current += str[i];
                    i++;
                }
                if (i < str.length) {
                    current += str[i];
                    i++;
                }
            }
            if (i < str.length) current += str[i];
            continue;
        }
        if (ch === '(' || ch === '[' || ch === '{') depth++;
        else if (ch === ')' || ch === ']' || ch === '}') depth--;
        if (ch === ',' && depth === 0) {
            args.push(current);
            current = '';
            continue;
        }
        current += ch;
    }
    if (current.trim().length) args.push(current);
    return args.map((a) => a.trim());
}

// Finds the matching closing ')' for the '(' at str[openIdx], skipping over parens inside
// string/template literals.
function readBalanced(str, openIdx) {
    let depth = 0;
    for (let i = openIdx; i < str.length; i++) {
        const ch = str[i];
        if (ch === '/' && str[i + 1] === '/') {
            const end = str.indexOf('\n', i + 2);
            if (end === -1) return -1;
            i = end;
            continue;
        }
        if (ch === '/' && str[i + 1] === '*') {
            const end = str.indexOf('*/', i + 2);
            if (end === -1) return -1;
            i = end + 1;
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') {
            const quote = ch;
            i++;
            while (i < str.length && str[i] !== quote) {
                if (str[i] === '\\') i++;
                i++;
            }
            continue;
        }
        if (ch === '(') depth++;
        else if (ch === ')') {
            depth--;
            if (depth === 0) return i;
        }
    }
    return -1;
}

function extractArray(optsStr, key) {
    const m = optsStr.match(new RegExp(`${key}\\s*:\\s*\\[`));
    if (!m) return '';
    const start = m.index + m[0].length - 1; // index of '['
    let depth = 0;
    for (let i = start; i < optsStr.length; i++) {
        if (optsStr[i] === '[') depth++;
        else if (optsStr[i] === ']') {
            depth--;
            if (depth === 0) return optsStr.slice(start + 1, i);
        }
    }
    return '';
}

// Which positional argument holds the step's literal text, per factory function. `info()`
// is deliberately excluded — it's a narrative note shown to the user, not an action step,
// so it has no reason to declare equipment/ingredients.
const TEXT_ARG_INDEX = {
    instruction: 0,
    prep: 0,
    prepOnly: 0,
    timerStep: 0,
    'Timer.set': 2,
    'Timer.gate': 0,
};

const STEP_FACTORY_RE = /\b(instruction|prep|prepOnly|Timer\.set|Timer\.gate|timerStep)\(/g;

// ── Check 6 (error): temperature already carried by an equipment action ───────
//
// .cook(), .place(), .preheat(), and .setTemp() all render the temperature
// themselves (e.g. cook('Sear', 60, 350) displays "(350°)"). The step text must
// not repeat the degrees - it drifts when the action's temperature changes, and
// the rendered step shows the same number twice. Only action steps are flagged;
// standalone text like "Set induction stovetop to 215°" carries no temperature
// argument, so it's the single source of truth there and stays allowed.
{
    const ACTION_TEMP_METHODS = /\b(cook|cookWithPeriodicStirs|place|preheat|setTemp)\(/;
    const DEGREE_IN_TEXT = /\d+\s*[°]F?\b/;

    const methodCalls = [];
    for (let i = 0; i < lines.length; i++) {
        if (!ACTION_TEMP_METHODS.test(lines[i])) continue;
        // Last argument: skip a trailing NuWave wattage (700, 900, 1500 after a comma) so the
        // reported temperature stays the heat setting, not the wattage.
        const call = lines[i].match(/\b(?:cook|cookWithPeriodicStirs|place|preheat|setTemp)\(/);
        const openIdx = call.index + call[0].length - 1;
        const closeIdx = readBalanced(lines[i], openIdx);
        const callArgs = closeIdx === -1 ? [] : splitTopLevelArgs(lines[i].slice(openIdx + 1, closeIdx));
        // Drop a trailing extraEquipment array and a trailing NuWave wattage so the last
        // remaining 3-digit argument is the temperature the action renders.
        if (call[0] === 'cookWithPeriodicStirs(') callArgs.splice(4);
        while (callArgs.length && /^\[/.test(callArgs[callArgs.length - 1])) callArgs.pop();
        if (callArgs.length > 1 && /^(700|900|1500)$/.test(callArgs[callArgs.length - 1])) callArgs.pop();
        const lastArg = callArgs[callArgs.length - 1] ?? '';
        const tempMatch = lastArg.match(/^\d{3}$/);
        const m = tempMatch ? [null, tempMatch[0]] : null;
        if (m) methodCalls.push({ lineNum: i + 1, temp: m[1] });
    }

    for (const call of methodCalls) {
        const lineText = lines[call.lineNum - 1];
        const textParts = lineText.match(/(['"`])((?:[^\\]|\\.)*?)\1/g) || [];
        for (const part of textParts) {
            const text = part.replace(/^['"`]|['"`]$/g, '');
            if (DEGREE_IN_TEXT.test(text)) {
                errors.push(
                    `line ${call.lineNum}: step text contains "${text}" but the temperature ` +
                        `(${call.temp}°) is already rendered by the action; remove the degrees from the text`,
                );
            }
        }
    }
}

let sm;
while ((sm = STEP_FACTORY_RE.exec(src)) !== null) {
    const callStart = sm.index;
    const openParen = callStart + sm[0].length - 1;
    const closeParen = readBalanced(src, openParen);
    if (closeParen === -1) continue;
    const argsStr = src.slice(openParen + 1, closeParen);
    const lineNum = src.slice(0, callStart).split('\n').length;

    const args = splitTopLevelArgs(argsStr);
    const idx = TEXT_ARG_INDEX[sm[1]];
    const rawTextArg = args[idx];
    if (!rawTextArg) continue;

    // Only handle a plain string or template literal — skips definition sites (e.g.
    // `function instruction(text: string, ...)`) and steps with dynamic/variable text.
    const literalMatch = rawTextArg.match(/^(?:'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`)$/);
    if (!literalMatch) continue;
    const text = (literalMatch[1] ?? literalMatch[2] ?? '').toLowerCase();
    if (!text) continue;

    const rest = args.slice(idx + 1).join(', ');
    const equipArr = extractArray(rest, 'equipment').toLowerCase();
    const ingArr = extractArray(rest, 'ingredients');

    // An explicit instruction that declares ingredients must state an amount.
    // Prefer interpolating formatIngredient() so the text and the declared
    // ingredient can never drift apart; a literal amount is also allowed for
    // broader instructions (for example, "Add 1 scoop ... to a glass of water").
    // Equipment.add() is excluded because it generates amount-bearing child steps
    // itself.
    if (sm[1] === 'instruction' && ingArr.trim()) {
        const usesFormattedIngredient = /\$\{\s*formatIngredient\s*\(/.test(rawTextArg);
        const statesLiteralAmount = /\d|[⅛⅓¼½¾]/.test(text);
        if (!usesFormattedIngredient && !statesLiteralAmount) {
            errors.push(
                `line ${lineNum}: instruction declares ingredients but does not state an amount; ` +
                    'use formatIngredient(...) in the instruction text or include the amount explicitly',
            );
        }
    }

    for (const phrase of matchPhrases(text, equipmentPhrases)) {
        const coveredLiteral = equipArr.includes(`'${phrase}'`);
        const coveredVar = Object.entries(equipmentVarType).some(
            // equipArr is lowercased above, so this must match case-insensitively —
            // otherwise a camelCase var like `saladBowl` never matches its own `.name`.
            ([varName, type]) => type === phrase && new RegExp(`\\b${varName}\\.name\\b`, 'i').test(equipArr),
        );
        if (!coveredLiteral && !coveredVar) {
            warnings.push(`line ${lineNum}: text mentions "${phrase}" but step doesn't declare it in \`equipment\``);
        }
    }

    for (const phrase of matchPhrases(text, ingredientPhraseList)) {
        const keys = ingredientKeyByPhrase.get(phrase);
        const coveredInline = [...keys].some((key) => new RegExp(`\\bi\\.${key}\\(`).test(ingArr));
        const coveredVar = Object.entries(ingredientVarKey).some(
            ([varName, k]) => keys.has(k) && new RegExp(`\\b${varName}\\b`).test(ingArr),
        );
        if (!coveredInline && !coveredVar) {
            warnings.push(`line ${lineNum}: text mentions "${phrase}" but step doesn't declare it in \`ingredients\``);
        }
    }
}

// ── Check 5 (error): cooking oil above its smoke point, pan/direct-heat only ──
//
// Each oil has a smoke point in °F — the temperature where it starts to burn and
// turn bitter/acrid in a pan. If a recipe heats that oil above its smoke point, it
// burns, and the fix is a higher-smoke-point oil (e.g. avocado) or a lower heat.
//
// Scoped per createRecipe() block, and only for *direct-heat* cooking on a pan or
// NuWave pan. Oven roasting is excluded: the oil is absorbed onto wet food that
// steams near 212°F while water's present, so it never crosses its smoke point even
// in a 450°F oven. A dressing that merely lists an oil without heating it is also
// never flagged. Error (not a warning): oil past its smoke point on a hot pan will
// burn. The all-features test recipe deliberately exercises every code path, so
// it's exempted - real recipes must comply.
const OIL_SMOKE_POINTS = {
    // Extra Virgin Olive Oil
    oliveOil: 320,
    // Avocado oil - far higher smoke point, the usual direct swap for olive oil
    avocadoOil: 500,
};

{
    const createRe = /\bcreateRecipe\(\s*'([^']+)'/g;
    let cm;
    while ((cm = createRe.exec(src)) !== null) {
        const openIdx = cm.index + 'createRecipe'.length; // index of '('
        const closeIdx = readBalanced(src, openIdx);
        if (closeIdx === -1) continue;
        const block = src.slice(cm.index, closeIdx + 1);
        const lineNo = src.slice(0, cm.index).split('\n').length;

        if (cm[1] === 'test-recipe-all-features') continue;

        // Only flag oils used on a direct-heat pan surface — var must be *assigned*
        // here (`const v = e.pan(...)`), not merely mentioned in step text.
        if (!/const\s+\w+\s*=\s*e\.pan\(/.test(block)) continue;

        const usedOils = Object.keys(OIL_SMOKE_POINTS).filter((key) => new RegExp(`\\bi\\.${key}\\(`).test(block));
        if (usedOils.length === 0) continue;

        // Temperature signals that matter for burning: explicit preheat() calls and
        // "to 350°" phrasing. Cook-step seconds are deliberately excluded - the step
        // that can actually burn the oil is the preheat.
        const temps = [];
        // First argument only: a NuWave pan preheat's second argument is the wattage (700, 900, 1500).
        for (const t of block.matchAll(/\.preheat\(\s*(\d{3,})/g)) temps.push(Number(t[1]));
        for (const t of block.matchAll(/\bto\s+(\d{3,})\s*°/g)) temps.push(Number(t[1]));
        const maxTemp = temps.length ? Math.max(...temps) : 0;
        if (maxTemp === 0) continue;

        for (const key of usedOils) {
            const smoke = OIL_SMOKE_POINTS[key];
            if (maxTemp <= smoke) continue;
            errors.push(
                `line ${lineNo}: recipe "${cm[1]}" renders ${key} above its smoke point ` +
                    `(${smoke}°F) - preheat is ${maxTemp}°F; swap in a higher-smoke-point oil ` +
                    `(e.g. avocado) or lower the temperature`,
            );
        }
    }
}

// ── Check 7 (error): every NuWave pan heat setting records a wattage ───────────
//
// The NuWave induction pan has three wattage levels: 700, 900, and 1500. Every
// pan.preheat(), pan.setTemp(), and pan.cook() call on an e.pan() variable must
// pass one of them explicitly as its wattage argument:
//   pan.preheat(temp, wattage)   pan.setTemp(temp, wattage)   pan.cook(label, seconds, temp, wattage)
// The runtime falls back to 700 W when the wattage is left out, but that silent
// default is exactly what this check refuses, so a recipe never hides which
// wattage it was cooked at. 'unknown', other numbers, and a missing argument fail.
{
    const panVars = new Set([...src.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*e\.pan\(/g)].map((m) => m[1]));
    const VALID_WATTAGES = new Set(['700', '900', '1500']);
    const WATTAGE_ARG_INDEX = { preheat: 1, setTemp: 1, cook: 3, cookWithPeriodicStirs: 4 };
    if (panVars.size > 0) {
        const callRe = new RegExp('\\b(' + [...panVars].join('|') + ')\\.(preheat|setTemp|cook|cookWithPeriodicStirs)\\(', 'g');
        let wm;
        while ((wm = callRe.exec(src)) !== null) {
            const openIdx = wm.index + wm[0].length - 1;
            const closeIdx = readBalanced(src, openIdx);
            if (closeIdx === -1) continue;
            const args = splitTopLevelArgs(src.slice(openIdx + 1, closeIdx));
            const lineNum = src.slice(0, wm.index).split('\n').length;
            const where = 'line ' + lineNum + ': ' + wm[1] + '.' + wm[2] + '(...)';
            // A cook step with no temperature sets no heat, so it needs no wattage.
            if (wm[2] === 'cook' && args.length < 3) continue;
            if (wm[2] === 'cookWithPeriodicStirs' && (args.length < 4 || args[3] === 'undefined')) continue;
            const wattage = args[WATTAGE_ARG_INDEX[wm[2]]];
            if (wattage === undefined) {
                errors.push(
                    where + ' is missing its NuWave wattage; pass 700, 900, or 1500 (700 is the default Nicholas uses)',
                );
            } else if (!VALID_WATTAGES.has(wattage)) {
                errors.push(where + ' has wattage ' + wattage + '; NuWave wattage must be 700, 900, or 1500');
            }
        }
    }
}

// ── Report ────────────────────────────────────────────────────────────────────

if (warnings.length > 0) {
    console.warn('Recipe validation warnings (non-blocking):');
    warnings.forEach((w) => console.warn(`  ${w}`));
}

if (errors.length > 0) {
    console.error('Recipe validation failed:');
    errors.forEach((e) => console.error(`  ${e}`));
    process.exit(1);
}

console.log(
    `Recipe validation passed (${addCalls.length} add() calls, ${Object.keys(unitNameMap).length} units checked)` +
        `${warnings.length > 0 ? `, ${warnings.length} warning(s)` : ''}.`,
);
