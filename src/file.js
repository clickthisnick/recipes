import { registerOffline } from './offline.js';
import { registerAgentTools } from './webmcp.js';
import {
    TRACKER_NUTRIENTS,
    TRACKER_URL_TEMPLATE,
    customFoodRecord,
    filterTrackerMenu,
    cookingTimerRestore,
    localIsoDate,
    mergeTrackerSelections,
    normalizeCookingTimers,
    resolveTrackerFood,
    resolveTrackerLoad,
    serializeTrackerItems,
    stepTrackerQuantity,
    trackerItemsUrl,
    trackerStorage,
    trackerTotalsForItems,
    trackerUnknownNotice,
    writeTrackerDay,
    writeTrackerItemsSearch,
    writeTrackerSelection,
} from './site-logic.js';

// RECIPE SYSTEM

// TYPES
/** @typedef {'instruction' | 'timer' | 'cleanup' | 'info' | 'gate' | 'feedback'} StepType */
/**
 * @typedef {Object} PeriodicStir
 * @property {number} index
 * @property {number} count
 * @property {'timer' | 'stir' | 'done'} role
 * @property {number} totalSeconds
 * @property {string} label
 */

/** @typedef {'select' | 'shopping' | 'cooking' | 'nutrition' | 'add-ingredient' | 'prep' | 'plan'} Screen */

/**
 * @typedef {Object} Unit
 * @property {string} name
 * @property {string} [plural]
 */

const NUTRIENT_KEYS = /** @type {const} */ (['calories', 'fat', 'saturatedFat', 'transFat', 'cholesterol', 'carbs', 'sodium', 'sugar', 'protein', 'fiber']);
const MICRO_KEYS = /** @type {const} */ ([
    'vitaminC', 'vitaminD', 'vitaminE', 'vitaminK1', 'vitaminK2Mk4', 'vitaminK2Mk7',
    'thiamin', 'riboflavin', 'niacin', 'vitaminB6', 'folate', 'vitaminB12', 'biotin', 'pantothenicAcid',
    'calcium', 'iron', 'magnesium', 'potassium', 'zinc', 'phosphorus', 'manganese', 'copper', 'iodine', 'selenium',
    'vitaminA', 'choline',
    'totalOmega3', 'epa', 'dha', 'creatineMg',
    'lycopene', 'astaxanthin', 'lutein', 'zeaxanthin',
    'rhodiola', 'rosavins', 'ashwagandha', 'butyrate', 'akkermansia',
    'caAkg', 'taurine', 'glycine', 'lysine', 'glucosamine', 'glutathione', 'theanine', 'hyaluronate',
    'nicotinamideRiboside', 'broccoliSeedExtract', 'glucoraphanin', 'fisetin', 'luteolin', 'ubiquinol',
    'lactobacillusAcidophilus', 'spermidine', 'boron', 'lithium',
    'collagenCartilage', 'undenaturedTypeII',
]);
/** @typedef {Record<typeof NUTRIENT_KEYS[number], number> & Partial<Record<typeof MICRO_KEYS[number], number>>} NutritionTotals */

/**
 * A nutrition label, keyed by unit name (e.g. 'cup', 'tsp'). Values are per
 * serving; servingSize is in the keyed unit.
 * @typedef {Record<string, { servings: number; servingSize: number } & Partial<NutritionTotals>>} NutritionLabel
 */

/**
 * Amazon's Subscribe & Save auto-delivery discount, expressed as eligibility for each
 * percent tier rather than a hardcoded price - the discounted price is always a percent
 * off whatever this product's current price is, so it can't go stale as price changes.
 * Only applies when bought directly from Amazon (checked against product.store at the
 * call site); Whole Foods and other retailers don't offer it even for the same item.
 * @typedef {Object} Discount
 * @property {boolean} [subscribeAndSave5]
 * @property {boolean} [subscribeAndSave10]
 * @property {boolean} [subscribeAndSave15]
 * @property {number} [subscribe5Products] Amazon's separate "5+ subscriptions in one delivery" bonus; value is the flat
 *     percent bonus, unrelated to the subscribeAndSave tiers above.
 */

/**
 * @param {Discount} [discount]
 * @returns {number | undefined}
 */
export function subscribeAndSavePercent(discount) {
    if (!discount) return undefined;
    if (discount.subscribeAndSave15) return 15;
    if (discount.subscribeAndSave10) return 10;
    if (discount.subscribeAndSave5) return 5;
    return undefined;
}

/**
 * Where/how a Product can be bought - retailer-specific and non-exclusive: the same
 * physical product can have several of these (e.g. the same jar sold on Amazon AND on
 * the brand's own site, at different prices with different links). Nutrition/brand/size
 * stay on Product since those describe the item itself, not where you buy it.
 * @typedef {Object} Listing
 * @property {string} [store]
 * @property {string} [link]
 * @property {number} [price]
 * @property {boolean} [subscribeAndSave] True when `price` is already the Subscribe & Save price.
 * @property {Discount} [discount]
 */

/**
 * @typedef {Object} Product
 * @property {string} brand
 * @property {string} [variant]
 * @property {number} [size]
 * @property {Unit} [sizeUnit]
 * @property {boolean} [organic]
 * @property {NutritionLabel} [nutrition]
 * @property {Listing[]} [listings]
 * @property {Unit} [packageUnit] Most products are bought as a discrete, countable container (a can, a bag,
 *     a bunch) - size/sizeUnit describe that one container, so "have N of them"
 *     tracking on the shopping screen is on by default, labeled with this word
 *     when set (falls back to the generic "package" otherwise).
 * @property {boolean} [bulk] Set for products priced per unit weight/volume with no real fixed-size
 *     container to count (e.g. cabbage sold loose per lb) - disables package
 *     tracking so the shopping screen falls back to entering the recipe unit
 *     (cups, lbs, ...) directly instead of a fake "package" count.
 */

/**
 * The listing (of the selected product) actually used for cost/price display - the
 * cheapest one, since that's what a shopper would realistically buy. Listings with no
 * price are ignored, and returns undefined only if none of them have a price at all.
 * @param {Product} product
 * @returns {Listing | undefined}
 */
export function cheapestListing(product) {
    return (product.listings ?? []).reduce((cheapest, listing) => {
        if (listing.price === undefined) return cheapest;
        if (cheapest === undefined || cheapest.price === undefined || listing.price < cheapest.price) return listing;
        return cheapest;
    }, /** @type {Listing | undefined} */ (undefined));
}

/**
 * Lowest price per package unit across every product and listing.
 * A tie keeps the earlier product and listing, so Whole Foods stays preferred
 * when Subscribe & Save is not actually cheaper.
 * @param {Ingredient} ing
 * @returns {{ product: Product, listing: Listing } | undefined}
 */
function preferredPurchase(ing) {
    /** @type {{ product: Product, listing: Listing, unit: number } | undefined} */
    let best;
    for (const product of ing.products ?? []) {
        for (const listing of product.listings ?? []) {
            if (listing.price === undefined || product.size === undefined || !(product.size > 0)) continue;
            const unit = listing.price / product.size;
            if (!best || unit < best.unit) best = { product, listing, unit };
        }
    }
    if (best) return { product: best.product, listing: best.listing };
    const product = selectedProduct(ing);
    const listing = product ? cheapestListing(product) : undefined;
    return product && listing ? { product, listing } : undefined;
}

/**
 * Substance-specific unit conversions (e.g. volume → weight via density).
 * Keyed by the "from" unit name; value is the target unit and multiplication factor.
 * Used after physical CONVERSION_FACTORS fail, before declaring uncomputable.
 * @typedef {Record<string, { to: Unit; factor: number }>} IngredientConversions
 */

/**
 * Made only by ingredient factories (the type-only `__ingredient` brand stops a plain
 * object literal from passing as one).
 * @typedef {{ readonly __ingredient: true } & IngredientFields} Ingredient
 */

/**
 * @typedef {Object} IngredientFields
 * @property {string} name
 * @property {number} quantity Recipe ingredients must always be measured. Keeping these required makes an
 *     unmeasured i.ingredient() call a type-check error instead of silently rendering as an
 *     ingredient with no amount.
 * @property {Unit} unit
 * @property {number} [perishableDays]
 * @property {NutritionLabel} [nutrition]
 * @property {Product[]} [products]
 * @property {string} [defaultBrand]
 * @property {string} [defaultVariant]
 * @property {boolean} [isMeatProduct]
 * @property {boolean} [requiresDateLabel]
 * @property {IngredientConversions} [conversions]
 * @property {number} [shimmerAt] Pan temp at which this fat reaches its shimmer point. Refined/high-smoke-point
 *     oils (e.g. avocado) shimmer hotter; delicate ones (e.g. extra-virgin olive oil) shimmer
 *     cooler. Heat steps read this to time how long the oil needs in a hot pan.
 * @property {boolean} [milkSubstitute] dairy milk that can be swapped for macadamia milk
 * @property {boolean} [estimate] amount is an estimate to check during cooking
 * @property {Step} [checkAfter] step that reveals whether this estimate was right
 * @property {(newName: string) => void} rename
 */

/**
 * @typedef {Object} Step
 * @property {number} id
 * @property {StepType} type
 * @property {string} text
 * @property {number} [durationSeconds]
 * @property {string[]} [equipment]
 * @property {Ingredient[]} [ingredients]
 * @property {Step[]} [children]
 * @property {string} [recipeId]
 * @property {number[]} [waitForIds]
 * @property {number[]} [startWhenIds]
 * @property {string} [component] prepared-component id; the step is removed when that component is already made
 * @property {Record<string, string>} [preparedWhen] replacement text keyed by prepared-component id
 * @property {boolean} [prep]
 * @property {boolean} [prepOnly]
 * @property {string[]} [tools] optional washable tools; otherwise inferred from text and equipment
 * @property {string} [linkRecipeId] info steps only: renders a clickable link to another recipe
 * @property {boolean} [estimate] duration is an estimate to check during cooking
 * @property {Step} [checkAfter] step that reveals whether this estimate was right
 * @property {PeriodicStir} [periodicStir]
 * @property {number} [oneIn] random step: included in about 1 of every N cook sessions
 * @property {EstimateQuestion[]} [estimateQuestions] generated feedback questions
 * @property {number} [feedbackIndex] order of this generated check within its recipe
 * @property {string} [doneness] gate only: a key of donenessTemps. The question marks where the target goes.
 * @property {string} [href] page linked from the step. Doneness gates point at meatTemp.html.
 * @property {number} [temperature] NuWave pan heat steps: the temperature (°F) or heat level set
 * @property {NuwaveWattage} [wattage] NuWave pan heat steps: the wattage set alongside the temperature
 * @property {(...steps: Step[]) => Step} waitFor
 * @property {(...steps: Step[]) => Step} startWhen
 */

/**
 * @typedef {Object} Recipe
 * @property {string} id
 * @property {string} name
 * @property {string} [group]
 * @property {Step[]} steps
 * @property {number} [estimatedMinutes]
 * @property {boolean} [adhoc]
 * @property {boolean} [portable] can be eaten away from home (no cooking needed)
 * @property {number} [planMinutes] eating time on the day (assumes prepped if applicable)
 * @property {number} [prepMinutes] advance prep/cook time (can be done ahead of eating)
 * @property {number} [perishableDays] days the prepped item keeps in the fridge
 * @property {number} [sortOrder] overrides alphabetical sort among recipes that both define it
 * @property {boolean} [hidden] excluded from the default recipe list and search results unless "Show hidden" is on
 * @property {boolean} [scalable] cooking, shopping, and prep multiply with servings; default false
 * @property {number[]} [allowedScales] discrete cook scales; the stepper visits only these values
 * @property {number} [defaultScale] servings selected on the first Select tap; defaults to 1
 * @property {Record<number, Step[]>} [stepsByScale] exact steps for each allowed scale, including heat and timers
 * @property {PreparedComponent[]} [preparedComponents] optional portions that can already be made
 */

/**
 * A separately made portion a recipe can skip when it is already prepared.
 * @typedef {Object} PreparedComponent
 * @property {string} id
 * @property {string} label shown as "I already have the {label} made"
 * @property {string} [ingredientName] ingredient marked "(already made)" while the component is checked
 */

/**
 * @typedef {Object} PlanBlock
 * @property {string} id
 * @property {string} start "HH:MM" 24h
 * @property {string} end
 * @property {'home' | 'away' | 'portable'} type
 */

/**
 * @typedef {Object} PlanConfig
 * @property {PlanBlock[]} blocks
 * @property {string} caloriesCutoff "HH:MM" - prefer placing all eating before this time
 */

const PLAN_CONFIG_KEY = 'recipe-plan-config';

/** @type {PlanConfig} */
const DEFAULT_PLAN_CONFIG = {
    blocks: [
        { id: 'b1', start: '07:00', end: '08:00', type: 'home' },
        { id: 'b2', start: '08:00', end: '12:00', type: 'away' },
        { id: 'b3', start: '12:00', end: '12:30', type: 'portable' },
        { id: 'b4', start: '12:30', end: '17:00', type: 'away' },
        { id: 'b5', start: '17:00', end: '22:00', type: 'home' },
    ],
    caloriesCutoff: '14:00',
};

/**
 * @param {unknown} value
 * @returns {value is string}
 */
export function isHhmm(value) {
    return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/**
 * Saved plans are untrusted (old builds, partial writes, private-mode exceptions).
 * Drop entries that would crash the planner, and keep a valid empty block list
 * when the user deleted every block on purpose.
 * @param {unknown} value
 * @returns {PlanConfig}
 */
export function normalizePlanConfig(value) {
    const fallback = /** @type {PlanConfig} */ (JSON.parse(JSON.stringify(DEFAULT_PLAN_CONFIG)));
    if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback;
    const raw = /** @type {{ blocks?: unknown; caloriesCutoff?: unknown }} */ (value);
    if (!Array.isArray(raw.blocks)) return fallback;
    const seen = /** @type {Set<string>} */ (new Set());
    const blocks = raw.blocks.flatMap(/** @returns {PlanBlock[]} */ (block) => {
        if (!block || typeof block !== 'object') return [];
        const candidate = /** @type {Partial<PlanBlock>} */ (block);
        if (typeof candidate.id !== 'string' || !candidate.id || seen.has(candidate.id)) return [];
        if (!isHhmm(candidate.start) || !isHhmm(candidate.end)) return [];
        if (candidate.type !== 'home' && candidate.type !== 'away' && candidate.type !== 'portable') return [];
        seen.add(candidate.id);
        return [{ id: candidate.id, start: candidate.start, end: candidate.end, type: candidate.type }];
    });
    if (raw.blocks.length > 0 && blocks.length === 0) return fallback;
    return {
        blocks,
        caloriesCutoff: isHhmm(raw.caloriesCutoff) ? raw.caloriesCutoff : fallback.caloriesCutoff,
    };
}

/**
 * @param {string} key
 * @returns {string | null}
 */
function storageGet(key) {
    try {
        if (typeof localStorage === 'undefined') return null;
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

/**
 * @param {string} key
 * @param {string} value
 */
function storageSet(key, value) {
    try {
        if (typeof localStorage === 'undefined') return;
        localStorage.setItem(key, value);
    } catch {
        // Private mode and full storage should not take down the cook screen.
    }
}

/** @returns {PlanConfig} */
function loadPlanConfig() {
    const raw = storageGet(PLAN_CONFIG_KEY);
    if (!raw) return normalizePlanConfig(undefined);
    try {
        return normalizePlanConfig(JSON.parse(raw));
    } catch {
        return normalizePlanConfig(undefined);
    }
}

/** @param {PlanConfig} cfg */
function savePlanConfig(cfg) {
    storageSet(PLAN_CONFIG_KEY, JSON.stringify(cfg));
}

/**
 * @typedef {Object} RecipeBundle
 * @property {string} id
 * @property {string} name
 * @property {string[]} recipeIds
 */

// GLOBAL STATE
const SHOW_HIDDEN_RECIPES_KEY = 'recipe-show-hidden';
const SHOW_VOLUME_EQUIVALENTS_KEY = 'recipe-show-volume-equivalents';

const state = {
    recipes:           /** @type {Map<string, Recipe>} */ (new Map()),
    bundles:           /** @type {Map<string, RecipeBundle>} */ (new Map()),
    selectedRecipeIds: /** @type {string[]} */ ([]),
    nutritionServings: /** @type {Record<string, number>} */ ({}),
    timers:            /** @type {Map<number, number>} */ (new Map()),
    ringingAlarms:     /** @type {Map<number, number>} */ (new Map()),
    gateRunCounts:     /** @type {Map<number, number>} */ (new Map()),
    screen:            /** @type {Screen} */ ('select'),
    searchQuery:       '',
    cookingPlanSteps:  /** @type {Step[]} */ ([]),
    cookingStartedAt:  /** @type {number | null} */ (null),
    cookingElapsedInterval: /** @type {number | null} */ (null),
    audioUnlocked:     false,
    showHidden:        storageGet(SHOW_HIDDEN_RECIPES_KEY) === 'true',
    showVolumeEquivalents: storageGet(SHOW_VOLUME_EQUIVALENTS_KEY) === 'true',
};

/** @param {boolean} value */
function setShowHidden(value) {
    state.showHidden = value;
    storageSet(SHOW_HIDDEN_RECIPES_KEY, String(value));
}

/** @param {boolean} value */
function setShowVolumeEquivalents(value) {
    state.showVolumeEquivalents = value;
    storageSet(SHOW_VOLUME_EQUIVALENTS_KEY, String(value));
}

/**
 * One app-wide switch for optional volume equivalents next to gram weights.
 * @returns {HTMLFormElement}
 */
function volumeEquivalentToggle() {
    const inputId = 'show-volume-equivalents';
    const form = h('form', { class: 'volume-equivalent-toggle' });
    const input = h('input', {
        testid: 'volume-equivalent-toggle',
        attrs: { type: 'checkbox', id: inputId, name: 'volume-equivalents' },
    });
    input.checked = state.showVolumeEquivalents;
    input.addEventListener('change', () => {
        setShowVolumeEquivalents(input.checked);
        render();
    });
    form.appendChild(h('label', { attrs: { for: inputId } }, input, 'Show volume equivalents'));
    return form;
}

const APP_STATE_KEY = 'recipe-app-state';
const nutritionExclusions = /** @type {Map<string, Set<Ingredient>>} */ (new Map());
const NUTRITION_GROUPS_KEY = 'recipe-nutrition-groups';
/** @type {string[]} */
let nutritionBundleIds = [];
/** @type {Record<string, { key: string, quantity: number }[]>} */
let nutritionGroupAdds = {};
/** @type {Record<string, string[]>} */
let nutritionRemovedRecipes = {};
/** @type {string | null} */
let nutritionAddTarget = null;
/** @type {string | null} */
let nutritionResetTarget = null;
let nutritionAddRecipeQuery = '';
/** @type {Record<string, boolean>} */
let nutritionGroupOpen = {};
/** @type {Record<string, string[]>} */
let nutritionStapleExcluded = {};
/** @type {'all' | 'bundles' | 'recipes' | 'ingredients'} */
let nutritionTypeFilter = 'all';
const NUTRITION_BUNDLE_STAPLES = new Set([
    'bp_longevity_protein',
    'bp_longevity_protein_without_macadamia',
    'avocado_with_olives',
    'custom_sweet_grens_super_green_goddess',
]);
let nutritionAdvancedOpen = false;
/** @type {Record<string, number>} */
let trackerSelected = {};
/** @type {string[]} */
let trackerUnknown = [];
let trackerLoaded = false;
let trackerDay = localIsoDate();
/** @type {Record<string, number> | null} */
let trackerPendingUrl = null;
/** @type {Set<number>} */
const cookingDone = new Set();
/** @type {Set<number>} */
const cookingSkipped = new Set();
/** @type {number[]} */
let cookingUndo = [];
/** @typedef {{ id: string, kind: 'ingredient' | 'timer', name: string, question: string, options: string[] }} EstimateQuestion */
/** @typedef {{ answers: { id: string, answer: string, summary: string }[], date: string }} CookFeedback */
/** @typedef {{ kind: 'start' } | { kind: 'end', previous?: import('./site-logic.js').CookingTimerRecord } | { kind: 'feedback', key: string, previous: CookFeedback | null }} CookUndoDetail */
/** @type {(CookUndoDetail | null)[]} */
let cookingUndoDetails = [];
let selectMultiple = false;
/** @type {Map<number, { status: 'running', endAt: number, startedAt?: number, gateRetry?: boolean } | { status: 'paused', remainingMs: number, startedAt?: number, gateRetry?: boolean } | { status: 'completed' }>} */
const cookingTimers = new Map();
let historyReady = false;
/**
 * @param {string} recipeId
 * @returns {Set<Ingredient>}
 */
function getNutritionExcluded(recipeId) {
    let excluded = nutritionExclusions.get(recipeId);
    if (!excluded) {
        excluded = new Set();
        nutritionExclusions.set(recipeId, excluded);
    }
    return excluded;
}

function saveNutritionGroups() {
    storageSet(NUTRITION_GROUPS_KEY, JSON.stringify({
        bundles: nutritionBundleIds,
        adds: nutritionGroupAdds,
        removedRecipes: nutritionRemovedRecipes,
        excluded: Object.fromEntries([...nutritionExclusions].map(([id, set]) => [id, [...set].map((ing) => ing.name)])),
        stapleExcluded: nutritionStapleExcluded,
    }));
}

function loadNutritionGroups() {
    const raw = storageGet(NUTRITION_GROUPS_KEY);
    if (!raw) return;
    try {
        const parsed = JSON.parse(raw);
        nutritionBundleIds = Array.isArray(parsed.bundles) ? parsed.bundles.filter((/** @type {unknown} */ id) => typeof id === 'string') : [];
        nutritionGroupAdds = parsed.adds && typeof parsed.adds === 'object' ? parsed.adds : {};
        nutritionRemovedRecipes = parsed.removedRecipes && typeof parsed.removedRecipes === 'object' ? parsed.removedRecipes : {};
        nutritionStapleExcluded = parsed.stapleExcluded && typeof parsed.stapleExcluded === 'object' ? parsed.stapleExcluded : {};
        nutritionExclusions.clear();
        for (const [id, names] of Object.entries(parsed.excluded ?? {})) {
            const recipe = state.recipes.get(id);
            if (!recipe || !Array.isArray(names)) continue;
            const excluded = getNutritionExcluded(id);
            for (const ing of stepIngredients(recipe.steps)) {
                if (/** @type {string[]} */ (names).includes(ing.name)) excluded.add(ing);
            }
        }
    } catch { /* ignore corrupt group edits */ }
}

/** @param {string} groupKey @returns {boolean} */
function nutritionGroupModified(groupKey) {
    if ((nutritionGroupAdds[groupKey] ?? []).length) return true;
    if (groupKey.startsWith('bundle:')) {
        const bundleId = groupKey.slice('bundle:'.length);
        if ((nutritionRemovedRecipes[bundleId] ?? []).length) return true;
        const bundle = state.bundles.get(bundleId);
        return [...new Set(bundle?.recipeIds ?? [])].some((id) => nutritionGroupModified(`recipe:${resolveRecipeRef(id).id}`));
    }
    if (groupKey.startsWith('recipe:')) return getNutritionExcluded(groupKey.slice('recipe:'.length)).size > 0;
    if (groupKey.startsWith('staple:')) return (nutritionStapleExcluded[groupKey.slice('staple:'.length)] ?? []).length > 0;
    return false;
}

/** @param {string} recipeId @param {number} servings */
function recipeGroupTotals(recipeId, servings) {
    const recipe = state.recipes.get(recipeId);
    if (!recipe) return emptyTotals();
    const excluded = getNutritionExcluded(recipeId);
    const nutrition = recipeNutrition(recipe);
    let totals = scaleTotals(nutrition.breakdown.reduce(
        (acc, row) => excluded.has(row.ing) || row.result.status !== 'ok' ? acc : addTotals(acc, row.result.totals),
        emptyTotals(),
    ), servings);
    for (const add of nutritionGroupAdds[`recipe:${recipeId}`] ?? []) {
        const food = trackerFoods()[add.key];
        if (food) totals = addTotals(totals, trackerFoodTotals(food, add.quantity));
    }
    return totals;
}

// ID HELPERS
let nextStepId = 1;
/** @returns {number} */
function createId() { return nextStepId++; }

// TIME HELPERS
export const time = {
    seconds: /** @param {number} v @returns {number} */ (v) => v,
    minutes: /** @param {number} v @returns {number} */ (v) => v * 60,
    hours:   /** @param {number} v @returns {number} */ (v) => v * 3600,
};

// UNITS
export const u = {
    none:       { name: '' },
    cup:        { name: 'cup',    plural: 'cups' },
    tbsp:       { name: 'tbsp' },
    tsp:        { name: 'tsp' },
    ounce:      { name: 'ounce', plural: 'ounces' },
    pound:      { name: 'pound', plural: 'pounds' },
    fluidOunce: { name: 'fl oz', plural: 'fl oz' },
    unit:       { name: 'unit', plural: 'units' },
    handful:    { name: 'handful', plural: 'handfuls' },
    spray:      { name: 'spray', plural: 'sprays' },
    bag:        { name: 'bag', plural: 'bags' },
    bunch:      { name: 'bunch', plural: 'bunches' },
    can:        { name: 'can', plural: 'cans' },
    package:    { name: 'package', plural: 'packages' },
    gram:       { name: 'g', plural: 'g' },
    milliliter: { name: 'ml', plural: 'ml' },
    shot:       { name: 'shot', plural: 'shots' },

};

// UNIT CONVERSION
/** @type {Record<string, Record<string, number>>} */
const CONVERSION_FACTORS = {
    // Volume cluster
    [u.tsp.name]:        { [u.tsp.name]: 1,    [u.tbsp.name]: 1/3,  [u.cup.name]: 1/48, [u.fluidOunce.name]: 1/6  },
    [u.tbsp.name]:       { [u.tsp.name]: 3,    [u.tbsp.name]: 1,    [u.cup.name]: 1/16, [u.fluidOunce.name]: 1/2  },
    [u.cup.name]:        { [u.tsp.name]: 48,   [u.tbsp.name]: 16,   [u.cup.name]: 1,    [u.fluidOunce.name]: 8    },
    [u.fluidOunce.name]: { [u.tsp.name]: 6,    [u.tbsp.name]: 2,    [u.cup.name]: 1/8,  [u.fluidOunce.name]: 1    },
    // Weight cluster
    [u.ounce.name]: { [u.ounce.name]: 1,         [u.pound.name]: 1/16,       [u.gram.name]: 28.3495 },
    [u.pound.name]: { [u.ounce.name]: 16,        [u.pound.name]: 1,          [u.gram.name]: 453.592 },
    [u.gram.name]:  { [u.ounce.name]: 1/28.3495, [u.pound.name]: 1/453.592,  [u.gram.name]: 1        },
};

/**
 * @param {number} quantity
 * @param {string} from
 * @param {string} to
 * @returns {number | null}
 */
export function convertUnits(quantity, from, to) {
    if (from === to) return quantity;
    const factor = CONVERSION_FACTORS[from]?.[to];
    if (factor === undefined) return null;
    return quantity * factor;
}

/**
 * Extends convertUnits with ingredient-specific density conversions (e.g. unit → cup → oz).
 * Recursively chains density hops until a physical conversion closes the gap, or returns null.
 * @param {number} quantity
 * @param {string} from
 * @param {string} to
 * @param {IngredientConversions} [conversions]
 * @param {Set<string>} [seen]
 * @returns {number | null}
 */
export function convertWithDensity(
    quantity,
    from,
    to,
    conversions,
    seen = new Set()
) {
    const physical = convertUnits(quantity, from, to);
    if (physical !== null) return physical;
    if (!conversions || seen.has(from)) return null;
    seen.add(from);
    const density = conversions[from];
    if (!density) return null;
    const afterDensity = quantity * density.factor;
    const intermediate = density.to.name;
    if (intermediate === to) return afterDensity;
    return convertWithDensity(afterDensity, intermediate, to, conversions, seen);
}

// FORMATTERS
/**
 * @param {string} word
 * @param {number} count
 * @returns {string}
 */
function pluralize(word, count) {
    if (Math.abs(count) <= 1 || !word) return word;
    // Parenthetical modifiers stay after an already-counted noun:
    // "Chicken Thighs (Boneless Skinless)" must not become "...Skinless)s".
    if (/[)\]]$/.test(word.trim())) return word;
    const parts = word.split(/(\s+)/);
    for (let i = parts.length - 1; i >= 0; i--) {
        if (!/[A-Za-z]/.test(parts[i])) continue;
        parts[i] = pluralizeWord(parts[i]);
        break;
    }
    return parts.join('');
}

/** @param {string} word @returns {string} */
function pluralizeWord(word) {
    if (/s$/i.test(word) && !/ss$/i.test(word)) return word;
    if (/[^aeiou]y$/i.test(word)) return `${word.slice(0, -1)}${word.endsWith('Y') ? 'IES' : 'ies'}`;
    if (/(?:s|x|z|ch|sh)$/i.test(word) || /[^aeiou]o$/i.test(word)) return `${word}es`;
    return `${word}s`;
}

/**
 * @param {number} quantity
 * @param {Unit} [unit]
 * @returns {string}
 */
function formatQuantity(quantity, unit) {
    // Scale weights stay decimal. 28.33 g would otherwise render as 28⅓ g.
    if (unit?.name === u.gram.name) {
        const rounded = Math.round((quantity + Number.EPSILON) * 100) / 100;
        return String(rounded);
    }
    /** @type {Record<number, string>} */
    const fractions = {
        0.125: '⅛', 0.167: '⅙', 0.25: '¼', 0.333: '⅓', 0.5: '½', 0.667: '⅔', 0.75: '¾',
    };
    const whole   = Math.floor(quantity);
    const decimal = Number((quantity - whole).toFixed(3));
    const fraction = Object.entries(fractions).find(
        ([v]) => Math.abs(decimal - Number(v)) < 0.01
    )?.[1];
    if (!fraction) {
        const rounded = Math.round((quantity + Number.EPSILON) * 100) / 100;
        return String(rounded);
    }
    return `${whole || ''}${fraction}`;
}

/**
 * @param {Ingredient} ingredient
 * @returns {string}
 */
export function formatIngredient(ingredient) {
    const { quantity, unit, name } = ingredient;
    if (!unit || !unit.name) return name;
    const amount = quantity ?? 0;
    if (unit.name === 'unit') return `${formatQuantity(amount, unit)} ${pluralize(name, amount)}`;
    // Abbreviations with no explicit plural (tsp, tbsp) stay as written.
    // "2 tbsps" and "½ tsps" were display bugs, not recipe wording.
    const unitText = Math.abs(amount) <= 1 ? unit.name : (unit.plural || unit.name);
    return `${formatQuantity(amount, unit)} ${unitText} ${name}`;
}

const VOLUME_EQUIVALENT_UNITS = [u.cup, u.tbsp, u.tsp, u.fluidOunce];
const KITCHEN_FRACTIONS = ['⅛', '⅙', '¼', '⅓', '½', '⅔', '¾'];

/**
 * Grams represented by one of `unitName`, using only this ingredient's catalog
 * conversions (including inverted hops) and the physical volume/weight tables.
 * @param {string} unitName
 * @param {IngredientConversions} [conversions]
 * @param {Set<string>} [seen]
 * @returns {number | null}
 */
function gramsPerUnit(unitName, conversions, seen = new Set()) {
    if (unitName === u.gram.name) return 1;
    if (unitName === u.ounce.name) return 28.3495;
    if (unitName === u.pound.name) return 453.592;
    if (!unitName || seen.has(unitName)) return null;
    seen.add(unitName);

    const direct = conversions?.[unitName];
    if (direct?.factor) {
        const next = gramsPerUnit(direct.to.name, conversions, seen);
        if (next != null) return direct.factor * next;
    }

    if (conversions) {
        for (const [from, conv] of Object.entries(conversions)) {
            if (conv.to.name !== unitName || !conv.factor) continue;
            const fromGrams = gramsPerUnit(from, conversions, new Set(seen));
            if (fromGrams != null) return fromGrams / conv.factor;
        }
    }

    for (const other of VOLUME_EQUIVALENT_UNITS) {
        if (other.name === unitName) continue;
        const factor = convertUnits(1, unitName, other.name);
        if (factor == null) continue;
        const otherGrams = gramsPerUnit(other.name, conversions, new Set(seen));
        if (otherGrams != null) return factor * otherGrams;
    }
    return null;
}

/**
 * @param {number} amount
 * @param {Unit} unit
 * @returns {string | null}
 */
function kitchenVolumeLabel(amount, unit) {
    if (!(amount >= 0.125) || !Number.isFinite(amount)) return null;
    const formatted = formatQuantity(amount, unit);
    const nice = /^\d+$/.test(formatted) || KITCHEN_FRACTIONS.some((fraction) => formatted.endsWith(fraction));
    if (!nice) return null;
    const unitText = Math.abs(amount) <= 1 ? unit.name : (unit.plural || unit.name);
    return `${formatted} ${unitText}`;
}

/**
 * Optional kitchen-volume equivalent for a gram weight. Returns null when the
 * catalog has no reliable conversion or the result is not a kitchen measure.
 * @param {Ingredient} ingredient
 * @returns {string | null}
 */
function volumeEquivalent(ingredient) {
    if (ingredient.unit?.name !== u.gram.name) return null;
    const grams = ingredient.quantity ?? 0;
    if (!(grams > 0)) return null;
    /** @type {Record<string, number>} */
    const minAmount = { [u.cup.name]: 0.25, [u.tbsp.name]: 1, [u.tsp.name]: 0.125, [u.fluidOunce.name]: 1 };
    for (const unit of VOLUME_EQUIVALENT_UNITS) {
        const per = gramsPerUnit(unit.name, ingredient.conversions);
        if (!per) continue;
        const amount = grams / per;
        if (amount < (minAmount[unit.name] ?? 0.125)) continue;
        const label = kitchenVolumeLabel(amount, unit);
        if (label) return label;
    }
    return null;
}

/**
 * Ingredient text for the UI. Volume equivalents appear only when the app-wide
 * toggle is on.
 * @param {Ingredient} ingredient
 * @returns {string}
 */
function formatIngredientDisplay(ingredient) {
    const base = formatIngredient(ingredient);
    if (!state.showVolumeEquivalents) return base;
    const equivalent = volumeEquivalent(ingredient);
    return equivalent ? `${base} (≈ ${equivalent})` : base;
}

/**
 * Same as formatIngredient but without the item name - used to describe an
 * arbitrary quantity (e.g. "how much is still needed") in an ingredient's unit.
 * @param {number} quantity
 * @param {Unit} [unit]
 * @returns {string}
 */
function formatQuantityUnit(quantity, unit) {
    if (!unit || !unit.name) return formatQuantity(quantity);
    const unitText = Math.abs(quantity) <= 1 ? unit.name : (unit.plural || unit.name);
    return `${formatQuantity(quantity, unit)} ${unitText}`;
}

// STEP FACTORIES
/**
 * @param {Partial<Step> & { type: StepType; text: string }} input
 * @returns {Step}
 */
function createStep(input) {
    /** @type {Step} */
    const step = /** @type {any} */ ({ id: createId(), equipment: [], ingredients: [], children: [], ...input });
    (/** @type {any} */ (step)).waitFor = /** @param {...Step} steps @returns {Step} */ function(...steps) {
        for (const dep of steps) {
            step.waitForIds = [...(step.waitForIds ?? []), dep.id];
        }
        return step;
    };
    (/** @type {any} */ (step)).startWhen = /** @param {...Step} steps @returns {Step} */ function(...steps) {
        for (const dep of steps) {
            step.startWhenIds = [...(step.startWhenIds ?? []), dep.id];
        }
        return step;
    };
    return step;
}

/**
 * @param {string} text
 * @param {Partial<Step>} [opts]
 * @returns {Step}
 */
export function instruction(text, opts = {}) {
    return createStep({ type: 'instruction', text, ...opts });
}

/**
 * @param {string} text
 * @param {Partial<Step>} [opts]
 * @returns {Step}
 */
export function prep(text, opts = {}) {
    return createStep({ type: 'instruction', text, prep: true, ...opts });
}

/**
 * @param {string} text
 * @param {Partial<Step>} [opts]
 * @returns {Step}
 */
export function prepOnly(text, opts = {}) {
    return createStep({ type: 'instruction', text, prep: true, prepOnly: true, ...opts });
}

/**
 * @param {string} label
 * @param {number} durationSeconds
 * @param {Partial<Step>} [opts]
 * @returns {Step}
 */
export function timerStep(
    label,
    durationSeconds,
    opts = {}
) {
    return createStep({ type: 'timer', text: label, durationSeconds, ...opts });
}

/**
 * @param {number} amount
 * @param {'s' | 'm' | 'h'} unit
 * @returns {number}
 */
const toSeconds = (amount, unit) =>
    ({ s: time.seconds, m: time.minutes, h: time.hours })[unit](amount);

export const Timer = {
    /**
     * @param {number} amount
     * @param {'s' | 'm' | 'h'} unit
     * @param {string} label
     * @param {Partial<Step>} [opts]
     * @returns {Step}
     */
    set: (amount, unit, label, opts = {}) => {
        return createStep({ type: 'timer', text: label, durationSeconds: toSeconds(amount, unit), ...opts });
    },
    /**
     * Asks `question` immediately. "No" cooks for `retryAmount retryUnit` (with an alarm at
     * the end) and re-asks; "Yes" completes the step. Loops until answered "Yes".
     * Pass `doneness` to fill the temp mark from donenessTemps and link meatTemp.html.
     * @param {string} question
     * @param {number} retryAmount
     * @param {'s' | 'm' | 'h'} retryUnit
     * @param {Partial<Step>} [opts]
     * @returns {Step}
     */
    gate: (question, retryAmount, retryUnit, opts = {}) => {
        const text = opts.doneness ? donenessText(question, opts.doneness) : question;
        return createStep({
            type: 'gate',
            durationSeconds: toSeconds(retryAmount, retryUnit),
            ...opts,
            text,
            ...(opts.doneness ? { href: MEAT_TEMP_HREF } : {}),
        });
    },
};

/** Internal temperatures a doneness gate can cite. Keep these in step with meatTemp.html. */
export const donenessTemps = {
    chicken: '165°F',
    chickenThighs: '175°F',
    porkShoulder: '195–205°F',
};

const MEAT_TEMP_HREF = 'meatTemp.html';
const TEMP_MARK = '{temp}';

/**
 * @param {string} question
 * @param {string} key
 * @returns {string}
 */
function donenessText(question, key) {
    const temp = /** @type {Record<string, string | undefined>} */ (donenessTemps)[key];
    if (temp === undefined) throw new Error(`Unknown doneness target: ${key}`);
    if (!question.includes(TEMP_MARK)) throw new Error(`Doneness gate is missing ${TEMP_MARK}: ${question}`);
    return question.split(TEMP_MARK).join(temp);
}

/**
 * @param {string} equipmentName
 * @returns {Step}
 */
export function cleanup(equipmentName) {
    return createStep({
        type: 'cleanup',
        text: `${equipmentName === 'handheld electric mixer' ? 'Rinse' : 'Clean'} and put away ${equipmentName}`,
        equipment: [equipmentName],
    });
}

/**
 * Mark a step as random: each cook session includes it with probability 1/oneIn.
 * The roll happens once per cook session and is saved with it; Restart rolls again.
 * @template {Step} T
 * @param {T} step
 * @param {number} oneIn
 * @returns {T}
 */
export function randomStep(step, oneIn) {
    if (!Number.isInteger(oneIn) || oneIn < 1) throw new Error('oneIn must be a positive integer');
    step.oneIn = oneIn;
    return step;
}

/** Source of randomness for random steps; tests can replace it. */
let cookRandom = () => Math.random();

/** @param {(() => number) | null} [fn] */
export function setCookRandom(fn) {
    cookRandom = fn ?? (() => Math.random());
}

/** Included random-step ids for the current cook session, keyed by step id. */
let randomStepRolls = /** @type {Record<string, boolean>} */ ({});

/**
 * @param {Step} step
 * @returns {boolean}
 */
function randomStepIncluded(step) {
    if (!step.oneIn || step.oneIn <= 1) return true;
    const key = String(step.id);
    if (!(key in randomStepRolls)) {
        randomStepRolls[key] = cookRandom() < 1 / step.oneIn;
        saveAppState();
    }
    return randomStepRolls[key];
}

/**
 * @param {string} text
 * @param {Partial<Step>} [opts]
 * @returns {Step}
 */
export function info(text, opts = {}) {
    return createStep({ type: 'info', text, ...opts });
}

/** Local calendar date, e.g. "Sat, Nov 28, 2026". @param {Date} [now] @returns {string} */
export function formatTodayDate(now = new Date()) {
    return now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * Local calendar day shifted by months, then days. A short month clamps to its last day
 * so Jan 31 plus one month stays in February.
 * @param {Date} now
 * @param {number} days
 * @param {number} months
 * @returns {Date}
 */
function calendarDate(now, days, months) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (months) {
        const day = date.getDate();
        date.setDate(1);
        date.setMonth(date.getMonth() + months);
        const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
        date.setDate(Math.min(day, last));
    }
    if (days) date.setDate(date.getDate() + days);
    return date;
}

/**
 * Sharpie line for a batch. `days` is fridge life (the recipe's perishableDays).
 * `freezerMonths` adds the freezer date. Read from the viewer's local calendar.
 * @param {number} days
 * @param {{ freezerMonths?: number, now?: Date }} [opts]
 * @returns {string}
 */
export function formatUseByLabel(days, opts = {}) {
    const now = opts.now ?? new Date();
    const made = formatTodayDate(now);
    const fridge = formatTodayDate(calendarDate(now, days, 0));
    if (!opts.freezerMonths) return `Label: made ${made}, use by ${fridge}`;
    const frozen = formatTodayDate(calendarDate(now, 0, opts.freezerMonths));
    return `Label: made ${made}, use by ${fridge} in the fridge or ${frozen} in the freezer`;
}

/**
 * Step text read when the step is shown, not when the recipe is defined.
 * @param {() => string} read
 * @returns {Step}
 */
function labelStep(read) {
    const step = instruction('');
    Object.defineProperty(step, 'text', { enumerable: true, get: read });
    return step;
}

/**
 * @param {Ingredient[]} ingredients
 * @param {Record<string, string>} [customTexts]
 * @returns {Step[]}
 */
export function generateCleanupLabels(ingredients, customTexts) {
    return ingredients.filter(ing => ing.requiresDateLabel).map(ing => {
        const text = customTexts?.[ing.name];
        if (text !== undefined) return instruction(text);
        // Read at view time, in the viewer's local time zone.
        return labelStep(() => `Write today's date: ${formatTodayDate()} on the ${ing.name} bottle with a Sharpie`);
    });
}

/**
 * Sharpie use-by label for a recipe with perishableDays. Place it after portioning.
 * @param {number} days
 * @param {{ freezerMonths?: number }} [opts]
 * @returns {Step}
 */
export function useByLabel(days, opts = {}) {
    return labelStep(() => formatUseByLabel(days, opts));
}

// EQUIPMENT
class Equipment {
    /**
     * @param {string} type
     * @param {string} [label]
     */
    constructor(type, label) {
        this.type = type;
        this.label = label;
    }

    /** @returns {string} */
    get name() { return this.label ?? this.type; }

    /**
     * @private
     * @type {Ingredient[]}
     */
    contents = [];
    /**
     * @private
     * @type {Equipment[]}
     */
    nestedVessels = [];
    /**
     * @private
     * @type {Ingredient | null}
     */
    _result = null;

    /** @returns {Ingredient} */
    get result() {
        if (!this._result) throw new Error(`${this.name}.result accessed before any mix() or combine() call`);
        return this._result;
    }

    /** @returns {Ingredient[]} */
    getContents() {
        return [
            ...this.contents,
            ...this.nestedVessels.flatMap(v => v.getContents()),
        ];
    }

    /**
     * @private
     * @returns {string[]}
     */
    getAllEquipment() {
        return [
            this.name,
            ...this.nestedVessels.flatMap(v => [v.name, ...v.nestedVessels.map(n => n.name)]),
        ];
    }

    /**
     * The target temp this vessel was last preheated to. Later steps (e.g. addOil +
     * heatUp) read it so the heat-up wait reflects how hot the pan already is.
     * Pan overrides preheat to 2 minutes. Other equipment keeps the 15-minute default below.
     * @protected
     * @type {number | undefined}
     */
    _targetTemp;

    /** @returns {number | undefined} */
    get targetTemp() { return this._targetTemp; }

    /**
     * @param {number} temperature
     * @returns {Step}
     */
    preheat(temperature) {
        this._targetTemp = temperature;
        return timerStep(`Preheat ${this.name} to ${temperature}°`, time.minutes(15), {
            equipment: [this.name],
        });
    }

    /**
     * @param {number} temperature
     * @returns {Step}
     */
    setTemp(temperature) {
        this._targetTemp = temperature;
        return createStep({
            type: 'instruction',
            text: `Set ${this.name} to ${temperature}°`,
            equipment: [this.name],
        });
    }

    /**
     * @param {Ingredient} oil
     * @param {string} [note]
     * @returns {Step}
     */
    addOil(oil, note) {
        this.contents.push(oil);
        const single = createStep({
            type: 'instruction',
            text: formatIngredient(oil),
            ingredients: [oil],
            equipment: [this.name],
        });
        return createStep({
            type: 'instruction',
            text: `Add ${formatIngredient(oil)} to ${this.name}${note ? ` - ${note}` : ''}`,
            equipment: [this.name],
            ingredients: [oil],
            children: [single],
        });
    }

    /**
     * @param {string} label
     * @param {number} durationSeconds
     * @param {number} [temperature]
     * @param {Equipment[]} [extraEquipment]
     * @returns {Step}
     */
    cook(label, durationSeconds, temperature, extraEquipment = []) {
        const text = temperature !== undefined ? `${label} (${temperature}°)` : label;
        const allEquipment   = [...this.getAllEquipment(), ...extraEquipment.map(eq => eq.name)];
        const allIngredients = [...this.getContents(), ...extraEquipment.flatMap(eq => eq.getContents())];
        return timerStep(text, durationSeconds, {
            equipment:   allEquipment,
            ingredients: allIngredients,
        });
    }

    /**
     * @param {(Ingredient | [Ingredient, string])[]} ingredients
     * @param {string} [note]
     * @returns {Step}
     */
    add(ingredients, note) {
        const allIngredients = ingredients.map(e => Array.isArray(e) ? e[0] : e);
        this.contents.push(...allIngredients);
        const children = ingredients.map((entry) => {
            const [ing, itemNote] = Array.isArray(entry) ? entry : [entry, undefined];
            return createStep({
                type: 'instruction',
                text: itemNote
                    ? `${formatIngredient(ing)} - ${itemNote}`
                    : formatIngredient(ing),
                ingredients: [ing],
                equipment: [this.name],
            });
        });
        return createStep({
            type: 'instruction',
            text: `Add to ${this.name}${note ? ` - ${note}` : ''}`,
            equipment: [this.name],
            ingredients: allIngredients,
            children,
        });
    }

    /**
     * @param {Equipment} target
     * @param {Ingredient[]} ingredients
     * @returns {Step}
     */
    transfer(target, ingredients) {
        for (const ing of ingredients) {
            const idx = this.contents.findIndex(c => c.name === ing.name);
            if (idx === -1) {
                throw new Error(
                    `transfer() from '${this.name}' to '${target.name}': ` +
                    `'${ing.name}' is not in ${this.name}. ` +
                    `Contents: [${this.contents.map(c => c.name).join(', ') || 'empty'}]`
                );
            }
            this.contents.splice(idx, 1);
        }
        target.contents.push(...ingredients);
        const names = ingredients.map(ing => formatIngredient(ing)).join(', ');
        return createStep({
            type: 'instruction',
            text: `Transfer ${names} from ${this.name} to ${target.name}`,
            equipment: [this.name, target.name],
            ingredients,
        });
    }

    /**
     * @param {string} label
     * @param {number} durationSeconds
     * @returns {Step}
     */
    broil(label, durationSeconds) {
        const allEquipment   = this.getAllEquipment();
        const allIngredients = this.getContents();
        return timerStep(`Broil - ${label}`, durationSeconds, {
            equipment:   allEquipment,
            ingredients: allIngredients,
        });
    }

    /**
     * @param {Ingredient} ingredient
     * @returns {Step}
     */
    slice(ingredient) {
        return createStep({
            type: 'instruction',
            text: `Slice ${ingredient.name}`,
            equipment: [this.name],
            ingredients: [ingredient],
        });
    }

    /**
     * @param {Ingredient} ingredient
     * @param {{ heatUp?: boolean }} [opts]
     * @returns {Step[]}
     */
    spray(ingredient, opts = {}) {
        const sprayStep = createStep({
            type: 'instruction',
            text: `Spray ${formatIngredient(ingredient)} on ${this.name}`,
            equipment: [this.name],
            ingredients: [ingredient],
        });
        if (!opts.heatUp) return [sprayStep];
        return [sprayStep, this.heatUp(ingredient)];
    }

    /**
     * Heats oil on this pan up to its shimmer point before food goes in.  A real countdown
     * timer, not a passive instruction -the point is the delay.  How long depends on how hot
     * the pan already is (its preheat target)and on the oil:a hotter pan shimmers faster,
     * and an oil with a lower shimmerAt reaches shimmer sooner than a high-temp one..
     * @param {Ingredient} [oil]
     * @param {number} [overrideSeconds]
     * @returns {Step}
     */
    heatUp(oil, overrideSeconds) {
        const target = this.targetTemp ?? 325;
        const shimmerAt = oil ? (oil.shimmerAt ?? 300) : 300;
        const delta = Math.max(Math.min(target - shimmerAt, 150), 20);
        const seconds = overrideSeconds ?? Math.round((delta / 65 + 0.6) * 30);
        const what = oil ? formatIngredient(oil) : 'Oil';
        return timerStep(
            overrideSeconds !== undefined
                ? `Let ${what} heat up in ${this.name} until it shimmers`
                : `Heat ${what} to shimmer (${target}° pan)`,
            seconds,
            { equipment: [this.name], ...(oil ? { ingredients: [oil] } : {}) }
        );
    }

    /** @returns {Step} */
    flip() {
        return createStep({
            type: 'instruction',
            text: `Flip contents of ${this.name}`,
            equipment: [this.name],
            ingredients: [...this.contents],
        });
    }

    /**
     * @param {Equipment} vessel
     * @param {string} [label]
     * @param {number} [durationSeconds]
     * @param {number} [temperature]
     * @returns {Step}
     */
    place(vessel, label, durationSeconds, temperature) {
        this.nestedVessels.push(vessel);
        const allEquipment   = [this.name, vessel.name];
        const allIngredients = vessel.getContents();
        if (label && durationSeconds !== undefined) {
            const text = temperature !== undefined ? `${label} (${temperature}°)` : label;
            return timerStep(text, durationSeconds, {
                equipment:   allEquipment,
                ingredients: allIngredients,
            });
        }
        return createStep({
            type: 'instruction',
            text: `Place ${vessel.name} in ${this.name}`,
            equipment:   allEquipment,
            ingredients: allIngredients,
        });
    }

    /**
     * Stir this vessel with a rubber spatula.
     * @param {Partial<Step> & { utensil?: Equipment }} [opts]
     * @returns {Step}
     */
    stirWithSpatula({ utensil, ...opts } = {}) {
        const tool = utensil ?? e.rubberSpatula();
        const using = /^(tongs|chopsticks)$/.test(tool.name) ? tool.name : `${/^[aeiou]/i.test(tool.name) ? 'an' : 'a'} ${tool.name}`;
        return instruction(`Stir the ${this.name} with ${using}`, {
            ...opts,
            equipment: [...new Set([...this.getAllEquipment(), tool.name, ...(opts.equipment ?? [])])],
        });
    }

    /**
     * Cook while starting evenly spaced stir timers together.
     * @param {string} label
     * @param {number} durationSeconds
     * @param {number} stirs
     * @param {number} [temperature]
     * @param {Equipment[]} [extraEquipment]
     * @param {Equipment} [utensil]
     * @returns {Step[]}
     */
    cookWithPeriodicStirs(label, durationSeconds, stirs, temperature, extraEquipment = [], utensil) {
        return periodicStirSteps(this, this.cook(label, durationSeconds, temperature, extraEquipment), durationSeconds, stirs, utensil);
    }

    /** @returns {Step} */
    stir() { return instruction(`Stir ${this.name}`, { equipment: [this.name] }); }

    /**
     * @param {string} [resultName]
     * @returns {Step}
     */
    mix(resultName) {
        const allContents = this.getContents();
        if (resultName) {
            /** @type {any} */
            const produced = { name: resultName, quantity: 1, unit: u.none };
            produced.rename = /** @param {string} newName */ (newName) => { produced.name = newName; };
            produced._constituents = allContents;
            this.contents = [/** @type {Ingredient} */ (produced)];
            this._result  = /** @type {Ingredient} */ (produced);
        }
        return instruction(`Mix ${this.name}`, { equipment: [this.name], ingredients: allContents });
    }

    /**
     * @param {Ingredient[]} ingredients
     * @param {string} [note]
     * @returns {Step}
     */
    combine(ingredients, note) {
        const allConstituents = [...this.getContents(), ...ingredients];
        /** @type {any} */
        const produced = {
            name: ingredients.map(i => i.name).join(' + '),
            quantity: ingredients[0]?.quantity ?? 1,
            unit: ingredients[0]?.unit ?? u.none,
            _constituents: allConstituents,
        };
        produced.rename = /** @param {string} newName */ (newName) => { produced.name = newName; };
        this.contents = [/** @type {Ingredient} */ (produced)];
        this._result  = /** @type {Ingredient} */ (produced);
        return createStep({
            type: 'instruction',
            text: `Combine ${ingredients.map(i => i.name).join(', ')} in ${this.name}${note ? ` - ${note}` : ''}`,
            equipment:   [this.name],
            ingredients: allConstituents,
        });
    }
}

/**
 * Wattage level of the NuWave induction pan. It has three levels: 700, 900, and 1500 watts.
 * @typedef {700 | 900 | 1500} NuwaveWattage
 */

/** The wattage levels the NuWave pan supports. */
export const NUWAVE_WATTAGES = /** @type {readonly NuwaveWattage[]} */ ([700, 900, 1500]);

/** Wattage used when a NuWave pan heat step leaves the wattage out. Nicholas's usual setting. */
export const DEFAULT_NUWAVE_WATTAGE = /** @type {NuwaveWattage} */ (700);

/**
 * @param {NuwaveWattage | undefined} wattage
 * @param {string} method
 * @returns {NuwaveWattage}
 */
function resolveNuwaveWattage(wattage, method) {
    if (wattage === undefined) return DEFAULT_NUWAVE_WATTAGE;
    if (!NUWAVE_WATTAGES.includes(wattage)) {
        throw new Error('NuWave pan ' + method + '(): wattage must be 700, 900, or 1500, got ' + String(wattage));
    }
    return wattage;
}

/**
 * Records the heat setting on a NuWave pan step so the temperature and wattage stay together.
 * @param {Step} step
 * @param {number | undefined} temperature
 * @param {NuwaveWattage} wattage
 * @returns {Step}
 */
function tagNuwaveHeat(step, temperature, wattage) {
    if (temperature !== undefined) step.temperature = temperature;
    step.wattage = wattage;
    return step;
}

// Shared NuWave pan; a label changes the name, not preheat timing.
class Pan extends Equipment {
    /** @param {string} [label] */
    constructor(label) { super('Nuwave pan', label); }

    /**
     * Wattage set by the last preheat/setTemp/cook call. Undefined until one runs.
     * @type {NuwaveWattage | undefined}
     */
    _wattage;

    /** @returns {NuwaveWattage | undefined} */
    get wattage() { return this._wattage; }

    /**
     * Every heat setting records a temperature and a wattage. Omitting the wattage uses
     * DEFAULT_NUWAVE_WATTAGE (700); scripts/validate-recipes.js requires recipes to pass it explicitly.
     * @param {number} temperature
     * @param {NuwaveWattage} [wattage]
     * @returns {Step}
     */
    preheat(temperature, wattage) {
        const w = resolveNuwaveWattage(wattage, 'preheat');
        this._targetTemp = temperature;
        this._wattage = w;
        return tagNuwaveHeat(
            timerStep('Preheat ' + this.name + ' to ' + temperature + '° (' + w + 'W)', time.minutes(2), { equipment: [this.name] }),
            temperature,
            w,
        );
    }

    /**
     * @param {number} temperature
     * @param {NuwaveWattage} [wattage]
     * @returns {Step}
     */
    setTemp(temperature, wattage) {
        const w = resolveNuwaveWattage(wattage, 'setTemp');
        this._targetTemp = temperature;
        this._wattage = w;
        return tagNuwaveHeat(
            createStep({
                type: 'instruction',
                text: 'Set ' + this.name + ' to ' + temperature + '° (' + w + 'W)',
                equipment: [this.name],
            }),
            temperature,
            w,
        );
    }

    /**
     * @param {string} label
     * @param {number} durationSeconds
     * @param {number} [temperature]
     * @param {NuwaveWattage | Equipment[]} [wattage] 700, 900, or 1500 (the Equipment[] form is the
     *   base class's extraEquipment, kept so Pan stays assignable to Equipment; wattage then defaults to 700)
     * @param {Equipment[]} [extraEquipment]
     * @returns {Step}
     */
    cook(label, durationSeconds, temperature, wattage, extraEquipment = []) {
        if (Array.isArray(wattage)) {
            extraEquipment = wattage;
            wattage = undefined;
        }
        const w = resolveNuwaveWattage(wattage, 'cook');
        this._wattage = w;
        const step = super.cook(label, durationSeconds, temperature, extraEquipment);
        if (temperature !== undefined) step.text = label + ' (' + temperature + '°, ' + w + 'W)';
        return tagNuwaveHeat(step, temperature, w);
    }

    /**
     * @param {string} label
     * @param {number} durationSeconds
     * @param {number} stirs
     * @param {number} [temperature]
     * @param {NuwaveWattage | Equipment[]} [wattage]
     * @param {Equipment[] | Equipment} [extraEquipmentOrUtensil] extra equipment, or the stirring utensil
     * @param {Equipment} [utensil]
     * @returns {Step[]}
     */
    cookWithPeriodicStirs(label, durationSeconds, stirs, temperature, wattage, extraEquipmentOrUtensil = [], utensil) {
        const extraEquipment = Array.isArray(extraEquipmentOrUtensil) ? extraEquipmentOrUtensil : [];
        const tool = Array.isArray(extraEquipmentOrUtensil) ? utensil : extraEquipmentOrUtensil;
        return periodicStirSteps(this, this.cook(label, durationSeconds, /** @type {number} */ (temperature), wattage, extraEquipment), durationSeconds, stirs, tool);
    }

    /**
     * Shows the wattage the pan was last set to next to the pan temperature.
     * @param {Ingredient} [oil]
     * @param {number} [overrideSeconds]
     * @returns {Step}
     */
    heatUp(oil, overrideSeconds) {
        const step = super.heatUp(oil, overrideSeconds);
        const w = this._wattage ?? DEFAULT_NUWAVE_WATTAGE;
        const suffix = String(this.targetTemp ?? 325) + '° pan)';
        if (step.text.endsWith(suffix)) step.text = step.text.slice(0, -1) + ', ' + w + 'W)';
        return tagNuwaveHeat(step, this.targetTemp ?? 325, w);
    }
}

// Calibration: 575°F with 21 oz of water takes 7 minutes.
// minutes = 7 * (ounces / 21) * ((575 - 70) / (tempF - 70))
// 575°F / 21 oz is measured; other boil times are estimated.
const BOIL_ROOM_F = 70;
const BOIL_POINT_F = 212;
const BOIL_MEASURED = [{ tempF: 575, ounces: 21, seconds: time.minutes(7) }];

/** @param {number} totalSeconds @returns {string} */
function formatBoilEstimate(totalSeconds) {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    const parts = [];
    if (hrs) parts.push(`${hrs} hr`);
    if (mins) parts.push(`${mins} min`);
    if (secs) parts.push(`${secs} sec`);
    return parts.join(' ') || '0 sec';
}

/** @param {number} tempF @param {number} ounces @returns {number} */
function boilWaterSeconds(tempF, ounces) {
    return Math.round((7 * ounces * (575 - BOIL_ROOM_F) * 60) / (21 * (tempF - BOIL_ROOM_F)));
}

class Pot extends Equipment {
    /** @param {string} [label] */
    constructor(label) { super('pot', label); }

    /**
     * @param {number} tempF
     * @param {number} ounces
     * @returns {Step}
     */
    boilWater(tempF, ounces) {
        if (!Number.isFinite(tempF) || tempF <= BOIL_ROOM_F) {
            throw new Error(`boilWater() on '${this.name}': temperature must be above room temperature (${BOIL_ROOM_F}°F), got ${tempF}`);
        }
        if (tempF <= BOIL_POINT_F) {
            throw new Error(`boilWater() on '${this.name}': temperature must be above boiling (${BOIL_POINT_F}°F), got ${tempF}`);
        }
        if (!Number.isFinite(ounces) || ounces <= 0) {
            throw new Error(`boilWater() on '${this.name}': ounces must be positive, got ${ounces}`);
        }
        const hit = BOIL_MEASURED.find((row) => row.tempF === tempF && row.ounces === ounces);
        const seconds = hit ? hit.seconds : boilWaterSeconds(tempF, ounces);
        const label = `Bring water to a boil in ${this.name} (${tempF}°) ${hit ? '' : 'Estimated '}~${formatBoilEstimate(seconds)}`;
        return timerStep(label, seconds, { equipment: [this.name] });
    }
}

export const e = {
    bowl:         /** @param {string} [label] */ (label) => new Equipment('bowl',          label),
    pan:          /** @param {string} [label] */ (label) => new Pan(label),
    pot:          /** @param {string} [label] */ (label) => new Pot(label),
    oven:         /** @param {string} [label] */ (label) => new Equipment('oven',          label),
    toasterOven:  /** @param {string} [label] */ (label) => new Equipment('toaster oven',  label),
    instantPot:   /** @param {string} [label] */ (label) => new Equipment('instant pot',   label),
    microwave:    /** @param {string} [label] */ (label) => new Equipment('microwave',     label),
    bulletMixer:  /** @param {string} [label] */ (label) => new Equipment('bullet mixer',  label),
    knife:        /** @param {string} [label] */ (label) => new Equipment('knife',         label),
    cuttingBoard: /** @param {string} [label] */ (label) => new Equipment('cutting board', label),
    colander:     /** @param {string} [label] */ (label) => new Equipment('colander',      label),
    platter:      /** @param {string} [label] */ (label) => new Equipment('platter',       label),
    kettle:       /** @param {string} [label] */ (label) => new Equipment('tea kettle',    label),
    glass:        /** @param {string} [label] */ (label) => new Equipment('glass',         label),
    rubberSpatula: /** @param {string} [label] */ (label) => new Equipment('rubber spatula', label),
    handheldMixer: /** @param {string} [label] */ (label) => new Equipment('handheld electric mixer', label),
    tongs:        /** @param {string} [label] */ (label) => new Equipment('tongs',         label),
    scale:        /** @param {string} [label] */ (label) => new Equipment('scale',         label),
    siliconeBag:  /** @param {string} [label] */ (label) => new Equipment('silicone bag',  label),
};

/**
 * @param {Equipment} vessel
 * @param {Step} base
 * @param {number} durationSeconds
 * @param {number} stirs
 * @param {Equipment} [utensil]
 * @returns {Step[]}
 */
function periodicStirSteps(vessel, base, durationSeconds, stirs, utensil) {
    if (!Number.isInteger(stirs) || stirs < 1) throw new Error('Number of stirs must be a positive integer');
    if (!(durationSeconds > 0)) throw new Error('Cooking time must be positive');
    /** @type {Step[]} */
    const result = [];
    let previous = 0;
    const label = base.text;
    /** @param {number} seconds @param {number} index @param {'timer' | 'done'} role */
    const cookTimer = (seconds, index, role) => {
        const timer = index === 1 && role === 'timer' ? base : timerStep('', seconds);
        if (timer !== base) {
            Object.assign(timer, { equipment: [...(base.equipment ?? [])], ingredients: [...(base.ingredients ?? [])] });
            if (base.temperature !== undefined) timer.temperature = base.temperature;
            if (base.wattage !== undefined) timer.wattage = base.wattage;
        }
        timer.durationSeconds = seconds;
        timer.text = role === 'done' ? `${label} (done)` : `${label} (stir ${index}/${stirs})`;
        timer.periodicStir = { index, count: stirs, role, totalSeconds: durationSeconds, label };
        return timer;
    };
    for (let index = 1; index <= stirs; index++) {
        const seconds = Math.max(previous + 1, Math.round(durationSeconds * index / (stirs + 1)));
        previous = seconds;
        const timer = cookTimer(seconds, index, 'timer');
        const stir = vessel.stirWithSpatula({ ingredients: [...(base.ingredients ?? [])], ...(utensil ? { utensil } : {}) });
        stir.periodicStir = { index, count: stirs, role: 'stir', totalSeconds: durationSeconds, label };
        stir.waitFor(timer);
        result.push(timer, stir);
    }
    result.push(cookTimer(durationSeconds, stirs + 1, 'done'));
    return result;
}

/**
 * @param {Step} step
 * @returns {Step | null}
 */
function pairedPeriodicStir(step) {
    if (step.periodicStir?.role !== 'timer') return null;
    return periodicStirGroup(step, state.cookingPlanSteps).find((member) => member.periodicStir?.role === 'stir' && member.periodicStir.index === step.periodicStir?.index) ?? null;
}

/** @param {Step} step */
function finishPairedPeriodicStir(step) {
    const stir = pairedPeriodicStir(step);
    if (!stir || cookingDone.has(stir.id)) return;
    cookingDone.add(stir.id);
    const panel = document.getElementById(`step-${stir.id}`);
    if (panel) {
        panel.classList.add('completed');
        panel.hidden = true;
    }
}

/**
 * @param {Step} step
 * @param {Step[]} steps
 * @returns {Step[]}
 */
function periodicStirGroup(step, steps) {
    if (!step.periodicStir) return [];
    const position = steps.indexOf(step);
    if (position < 0) return [];
    let begin = position;
    while (begin > 0 && steps[begin - 1].periodicStir &&
        !(steps[begin].periodicStir?.index === 1 && steps[begin].periodicStir?.role === 'timer')) begin--;
    return steps.slice(begin, begin + step.periodicStir.count * 2 + 1);
}

// RECIPE REGISTRATION
/**
 * Every step, parent before its children, in recipe order.
 * @param {Step[]} steps
 * @returns {Generator<Step>}
 */
export function* walkSteps(steps) {
    for (const step of steps) {
        yield step;
        if (step.children) yield* walkSteps(step.children);
    }
}

/**
 * Distinct ingredients used anywhere in these steps, in first-use order.
 * @param {Step[]} steps
 * @returns {Set<Ingredient>}
 */
function stepIngredients(steps) {
    return new Set([...walkSteps(steps)].flatMap(step => step.ingredients ?? []));
}

/**
 * @param {Step[]} steps
 * @returns {Ingredient[]}
 */
function collectIngredientsWithLabel(steps) {
    return [...stepIngredients(steps)].filter(ing => ing.requiresDateLabel);
}

/**
 * @param {Step[]} steps
 * @param {Ingredient} targetIng
 * @returns {number}
 */
function findLastStepIndexForIngredient(steps, targetIng) {
    let lastIndex = -1;
    for (let i = 0; i < steps.length; i++) {
        const step = steps[i];
        const isContainerOrTimer = (step.type === 'instruction' && step.children && step.children.length > 0) ||
                                   step.type === 'timer' || step.type === 'gate';
        if (isContainerOrTimer) {
            for (const ing of (step.ingredients ?? [])) {
                if (ing === targetIng) { lastIndex = i; break; }
            }
        }
    }
    return lastIndex;
}

/**
 * Insert one check after each step referenced by estimated ingredients or timers.
 * @param {Step[]} steps
 * @param {string} recipeId
 */
function insertEstimateChecks(steps, recipeId) {
    /** @type {Map<Step, { target: Step, questions: EstimateQuestion[] }>} */
    const checks = new Map();
    for (let index = 0; index < steps.length; index++) {
        const top = steps[index];
        if (top.type === 'feedback') continue;
        for (const step of walkSteps([top])) {
            for (const ing of step.ingredients ?? []) {
                if (!ing.estimate || !ing.checkAfter) continue;
                const target = steps.find((candidate) => [...walkSteps([candidate])].includes(/** @type {Step} */ (ing.checkAfter)));
                if (!target) throw new Error(`Estimate check step not found in recipe ${recipeId}`);
                const item = checks.get(target) ?? { target, questions: [] };
                const id = `ingredient:${ing.name}`;
                if (!item.questions.some((q) => q.id === id)) {
                    item.questions.push({ id, kind: 'ingredient', name: ing.name,
                        question: `Check: leftover ${ing.name.toLowerCase()}?`, options: ['None', 'A little', 'A lot'] });
                }
                checks.set(target, item);
            }
            if (step.estimate && step.checkAfter) {
                const target = steps.find((candidate) => [...walkSteps([candidate])].includes(/** @type {Step} */ (step.checkAfter)));
                if (!target) throw new Error(`Estimate check step not found in recipe ${recipeId}`);
                const item = checks.get(target) ?? { target, questions: [] };
                const food = step.text.replace(/^(Cook|Bake|Simmer|Boil|Roast|Steam|Heat|Fry)\s+/i, '');
                const name = food.charAt(0).toUpperCase() + food.slice(1);
                item.questions.push({ id: `timer:${item.questions.filter((q) => q.kind === 'timer').length}`,
                    kind: 'timer', name, question: `${name} done?`, options: ['Undercooked', 'Just right', 'Mushy'] });
                checks.set(target, item);
            }
        }
    }
    let feedbackIndex = 0;
    for (const target of steps.filter((step) => checks.has(step))) {
        const item = /** @type {{ target: Step, questions: EstimateQuestion[] }} */ (checks.get(target));
        const existing = steps.find((step) => step.type === 'feedback' && step.waitForIds?.includes(target.id));
        if (!existing) {
            const check = createStep({ type: 'feedback', text: 'Check estimates', recipeId,
                estimateQuestions: item.questions, feedbackIndex: feedbackIndex }).waitFor(target);
            steps.splice(steps.indexOf(target) + 1, 0, check);
        }
        feedbackIndex++;
    }
}

/**
 * @param {string} id
 * @param {string} name
 * @param {Step[]} steps
 * @param {string} [group]
 * @param {number} [estimatedMinutes]
 * @returns {Recipe}
 */
export function createRecipe(
    id,
    name,
    steps,
    group,
    estimatedMinutes
) {
    steps.forEach(s => {
        s.recipeId = id;
        if (s.children?.length) s.children.forEach((child) => { child.recipeId = id; });
    });
    const ingredientsToLabel = collectIngredientsWithLabel(steps);
    /** @type {{ index: number; step: Step }[]} */
    const stepsToInsert = [];
    for (const ing of ingredientsToLabel) {
        const lastIndex = findLastStepIndexForIngredient(steps, ing);
        if (lastIndex !== -1) {
            const cleanupStep = generateCleanupLabels([ing])[0];
            stepsToInsert.push({ index: lastIndex, step: cleanupStep });
        }
    }
    stepsToInsert.sort((a, b) => b.index - a.index);
    for (const { index, step } of stepsToInsert) steps.splice(index + 1, 0, step);
    insertEstimateChecks(steps, id);
    return { id, name, steps, group, estimatedMinutes };
}

/**
 * Copy a recipe and multiply every finite ingredient quantity by `factor`.
 * Amounts written with formatIngredient stay in the step text, plurals included
 * (1 cup becomes 2 cups, 1 Egg becomes 2 Eggs). Any other quantity is copied
 * unchanged, and the original recipe is left as it was.
 * @param {Recipe} recipe
 * @param {number} factor
 * @param {{ id?: string, name?: string }} [overrides]
 * @returns {Recipe}
 */
export function scale(recipe, factor, overrides = {}) {
    const id = overrides.id ?? recipe.id;
    const name = overrides.name ?? recipe.name;
    /** @type {Map<Ingredient, Ingredient>} */
    const copies = new Map();
    /**
     * @param {Ingredient} ing
     * @returns {Ingredient}
     */
    function copyIng(ing) {
        const hit = copies.get(ing);
        if (hit) return hit;
        const quantity = typeof ing.quantity === 'number' && Number.isFinite(ing.quantity) ? ing.quantity * factor : ing.quantity;
        const copy = /** @type {Ingredient} */ ({ ...ing, quantity });
        copy.rename = (newName) => { copy.name = newName; };
        copies.set(ing, copy);
        const parts = /** @type {{ _constituents?: Ingredient[] }} */ (ing)._constituents;
        if (Array.isArray(parts)) /** @type {{ _constituents?: Ingredient[] }} */ (copy)._constituents = parts.map(copyIng);
        return copy;
    }
    for (const step of walkSteps(recipe.steps)) for (const ing of step.ingredients ?? []) copyIng(ing);
    const pairs = [...copies].flatMap(([from, to]) => {
        const before = formatIngredient(from);
        const after = formatIngredient(to);
        return before && before !== after ? [{ before, after }] : [];
    }).sort((a, b) => b.before.length - a.before.length);
    const pattern = pairs.length === 0 ? null : new RegExp(pairs.map((pair) => pair.before.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
    /**
     * @param {string} text
     * @returns {string}
     */
    function rewrite(text) {
        if (!pattern) return text;
        return text.replace(pattern, (match) => pairs.find((pair) => pair.before === match)?.after ?? match);
    }
    /** @type {Map<number, number>} */
    const ids = new Map();
    /** @type {Map<Step, { waitForIds?: number[], startWhenIds?: number[] }>} */
    const links = new Map();
    /**
     * @param {Step} step
     * @returns {Step}
     */
    function copyStep(step) {
        const text = Object.getOwnPropertyDescriptor(step, 'text');
        /** @type {Partial<Step> & { type: StepType, text: string }} */
        const input = {
            type: step.type,
            text: text?.get ? '' : rewrite(step.text),
            equipment: [...(step.equipment ?? [])],
            ingredients: (step.ingredients ?? []).map(copyIng),
            children: (step.children ?? []).map(copyStep),
            recipeId: id,
        };
        if (step.durationSeconds !== undefined) input.durationSeconds = step.durationSeconds;
        if (step.periodicStir) input.periodicStir = { ...step.periodicStir };
        if (step.oneIn !== undefined) input.oneIn = step.oneIn;
        if (step.prep) input.prep = true;
        if (step.prepOnly) input.prepOnly = true;
        if (step.linkRecipeId) input.linkRecipeId = step.linkRecipeId;
        const created = createStep(input);
        if (text?.get) Object.defineProperty(created, 'text', text);
        ids.set(step.id, created.id);
        links.set(created, { waitForIds: step.waitForIds, startWhenIds: step.startWhenIds });
        return created;
    }
    const steps = recipe.steps.map(copyStep);
    for (const step of walkSteps(steps)) {
        const link = links.get(step);
        /** @param {number} oldId @returns {number} */
        const mapId = (oldId) => ids.get(oldId) ?? oldId;
        if (link?.waitForIds?.length) step.waitForIds = link.waitForIds.map(mapId);
        if (link?.startWhenIds?.length) step.startWhenIds = link.startWhenIds.map(mapId);
    }
    return { ...recipe, ...overrides, id, name, steps };
}

/** @param {Recipe} recipe */
export function registerRecipe(recipe) {
    state.recipes.set(recipe.id, recipe);
}

/** @param {string} id @returns {Recipe | undefined} */
export function recipeById(id) {
    return state.recipes.get(resolveRecipeRef(id).id);
}

/**
 * @param {Recipe} recipe
 * @param {{ planMinutes?: number; portable?: boolean; prepMinutes?: number; perishableDays?: number; sortOrder?: number; hidden?: boolean; scalable?: boolean; allowedScales?: number[]; defaultScale?: number; stepsByScale?: Record<number, Step[]>; preparedComponents?: PreparedComponent[] }} opts
 * @returns {Recipe}
 */
function withPlan(recipe, opts) {
    return Object.assign(recipe, opts);
}

/** Old ids that still resolve, with the serving count they used to mean. */
const RECIPE_ID_ALIASES = /** @type {Record<string, { id: string, servings: number }>} */ ({
    'blueprint-smoothie-nuwave': { id: 'blueprint-smoothie', servings: 2 },
    'ing-black-lentils-induction-195g': { id: 'ing-black-lentils-induction', servings: 3 },
});

/**
 * @param {string} recipeId
 * @returns {{ id: string, servings: number }}
 */
function resolveRecipeRef(recipeId) {
    return RECIPE_ID_ALIASES[recipeId] ?? { id: recipeId, servings: 1 };
}

/**
 * @param {unknown[]} ids
 * @returns {string[]}
 */
function expandSelectedIds(ids) {
    /** @type {string[]} */
    const out = [];
    for (const raw of ids) {
        if (typeof raw !== 'string') continue;
        const ref = resolveRecipeRef(raw);
        if (!state.recipes.has(ref.id)) continue;
        const recipe = state.recipes.get(ref.id);
        const copies = recipe?.scalable ? ref.servings : 1;
        for (let n = 0; n < copies; n++) {
            if (!recipe?.scalable && out.includes(ref.id)) break;
            out.push(ref.id);
        }
    }
    return out;
}

/**
 * @param {string} group
 * @param {Recipe[]} recipes
 */
export function registerGroup(group, recipes) {
    recipes.forEach((recipe) => registerRecipe({ ...recipe, group }));
}

/** @param {RecipeBundle} bundle */
export function registerBundle(bundle) {
    state.bundles.set(bundle.id, bundle);
}

// AD-HOC INGREDIENTS
const ADHOC_GROUP = 'Custom additions';

/**
 * @param {Ingredient} ingredient
 * @returns {Recipe}
 */
function createAdhocRecipe(ingredient) {
    const id  = `adhoc:${ingredient.name.toLowerCase().replace(/\s+/g, '-')}:${Date.now()}-${Math.floor(Math.random() * 1e4)}`;
    const step = instruction(`Have ${formatIngredient(ingredient)} on hand`, { ingredients: [ingredient] });
    step.recipeId = id;
    return { id, name: formatIngredient(ingredient), group: ADHOC_GROUP, steps: [step], adhoc: true };
}

/** @returns {Recipe[]} */
export function getSelectedRecipes() {
    return [...new Set(state.selectedRecipeIds)].flatMap(id => state.recipes.get(id) ?? []);
}

/**
 * How many times each id appears, in first-appearance order.
 * @param {string[]} ids
 * @returns {Map<string, number>}
 */
function countBy(ids) {
    const counts = /** @type {Map<string, number>} */ (new Map());
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
    return counts;
}

/**
 * @param {string} recipeId
 * @returns {number}
 */
export function getServings(recipeId) {
    const id = resolveRecipeRef(recipeId).id;
    return state.selectedRecipeIds.filter(selected => selected === id).length;
}

/**
 * Servings used for cooking, shopping, and prep. Non-scalable recipes stay at 1×.
 * @param {string} recipeId
 * @returns {number}
 */
export function getCookServings(recipeId) {
    const id = resolveRecipeRef(recipeId).id;
    const count = getServings(id);
    if (!count) return 0;
    return state.recipes.get(id)?.scalable ? count : 1;
}

/**
 * @param {Recipe} recipe
 * @param {number} count
 * @returns {boolean}
 */
function isLowestScale(recipe, count) {
    const lowest = recipeAllowedScales(recipe)[0] ?? 1;
    return count > 0 && count <= lowest;
}

/**
 * @param {Recipe | undefined} recipe
 * @returns {number[]}
 */
function recipeAllowedScales(recipe) {
    if (recipe?.allowedScales?.length) return [...recipe.allowedScales].sort((a, b) => a - b);
    return [];
}

/**
 * @param {Recipe | undefined} recipe
 * @returns {number}
 */
function recipeDefaultScale(recipe) {
    const allowed = recipeAllowedScales(recipe);
    const fallback = recipe?.defaultScale ?? 1;
    if (allowed.length && !allowed.includes(fallback)) return allowed[allowed.length - 1];
    return fallback;
}

/**
 * @param {Recipe | undefined} recipe
 * @param {number} current
 * @param {number} direction
 * @returns {number}
 */
function steppedScale(recipe, current, direction) {
    const allowed = recipeAllowedScales(recipe);
    if (!allowed.length) return Math.max(1, current + direction);
    if (direction > 0) return allowed.find((scale) => scale > current) ?? current;
    return [...allowed].reverse().find((scale) => scale < current) ?? current;
}

/**
 * Steps for the current cook scale. Explicit per-scale recipes already contain
 * the right weights, heat, and timers, so callers must not multiply them again.
 * @param {Recipe} recipe
 * @param {number} [servings]
 * @returns {Step[]}
 */
function cookSteps(recipe, servings = getCookServings(recipe.id) || recipeDefaultScale(recipe)) {
    return recipe.stepsByScale?.[servings] ?? recipe.steps;
}

/** @type {Map<string, { checked: Set<string>, locked: boolean }>} */
const preparedSessions = new Map();

/** @param {string} recipeId */
function preparedSession(recipeId) {
    let session = preparedSessions.get(recipeId);
    if (!session) {
        session = { checked: new Set(), locked: false };
        preparedSessions.set(recipeId, session);
    }
    return session;
}

/** @param {string} recipeId */
function lockPreparedChoice(recipeId) {
    const recipe = state.recipes.get(recipeId);
    if (!recipe?.preparedComponents?.length) return;
    preparedSession(recipeId).locked = true;
    if (typeof document !== 'undefined') {
        document.querySelector(`[data-testid="prepared-${recipeId}"]`)?.remove();
    }
}

function clearPreparedSessions() {
    preparedSessions.clear();
    milkSwapSessions.clear();
}

/** @type {Map<string, boolean>} */
const milkSwapSessions = new Map();

/** @param {Recipe} recipe */
function recipeUsesDairyMilk(recipe) {
    return [...stepIngredients(recipe.steps)].some((ing) => ing.milkSubstitute);
}

/** @param {Ingredient} ing */
function macadamiaMilkFromDairy(ing) {
    const cups = convertUnits(ing.quantity ?? 0, ing.unit?.name ?? '', u.cup.name)
        ?? convertWithDensity(ing.quantity ?? 0, ing.unit?.name ?? '', u.cup.name, ing.conversions);
    const grams = (cups ?? 0) * 240;
    return i.macadamiaNutMilk(grams, u.gram);
}

/**
 * @param {Recipe} recipe
 * @param {Step[]} steps
 * @returns {Step[]}
 */
function milkSwapSteps(recipe, steps) {
    if (!milkSwapSessions.get(recipe.id) || !recipeUsesDairyMilk(recipe)) return steps;
    const copies = steps.map(copyStepTree);
    for (const step of walkSteps(copies)) {
        if (!step.ingredients?.some((ing) => ing.milkSubstitute)) continue;
        const replacements = step.ingredients.map((ing) => ing.milkSubstitute ? macadamiaMilkFromDairy(ing) : ing);
        for (let index = 0; index < step.ingredients.length; index++) {
            const from = formatIngredient(step.ingredients[index]);
            const to = formatIngredient(replacements[index]);
            if (from && from !== to) step.text = step.text.split(from).join(to);
        }
        step.ingredients = replacements;
    }
    return copies;
}

/**
 * @param {Recipe} recipe
 * @param {() => void} rerender
 * @returns {HTMLElement | null}
 */
function milkSwapCheck(recipe, rerender) {
    if (!recipeUsesDairyMilk(recipe)) return null;
    const form = h('form', { class: 'prepared-components milk-swap', testid: `milk-swap-${recipe.id}` });
    const inputId = `milk-swap-${recipe.id}`;
    const input = h('input', {
        testid: `milk-swap-check-${recipe.id}`,
        attrs: { type: 'checkbox', id: inputId, name: 'milk-swap' },
    });
    input.checked = milkSwapSessions.get(recipe.id) === true;
    input.addEventListener('change', () => {
        milkSwapSessions.set(recipe.id, input.checked);
        rerender();
    });
    form.appendChild(h('label', { class: 'prepared-component', attrs: { for: inputId } }, input, 'Use macadamia milk instead'));
    return form;
}

/**
 * @param {Step} step
 * @returns {Step}
 */
function copyStepTree(step) {
    return { ...step, children: step.children?.map(copyStepTree), waitForIds: step.waitForIds ? [...step.waitForIds] : undefined, startWhenIds: step.startWhenIds ? [...step.startWhenIds] : undefined };
}

/**
 * Cook and prep steps with already-made components removed. Shopping and nutrition keep the original steps.
 * @param {Recipe} recipe
 * @param {number} [servings]
 * @returns {Step[]}
 */
function preparedCookSteps(recipe, servings = getCookServings(recipe.id) || recipeDefaultScale(recipe)) {
    const steps = milkSwapSteps(recipe, cookSteps(recipe, servings));
    const checked = preparedSessions.get(recipe.id)?.checked;
    if (!checked?.size || !recipe.preparedComponents?.length) return steps;
    const copies = steps.map(copyStepTree);
    const removed = new Set();
    for (const step of walkSteps(copies)) {
        if (step.component && checked.has(step.component)) removed.add(step.id);
    }
    /** @param {Step} step */
    const rewrite = (step) => {
        for (const id of checked) {
            const replacement = step.preparedWhen?.[id];
            if (replacement) step.text = replacement;
        }
        for (const component of recipe.preparedComponents ?? []) {
            if (!checked.has(component.id) || !component.ingredientName) continue;
            if (step.preparedWhen?.[component.id]) continue;
            const needle = component.ingredientName;
            if (step.text.includes(needle) && !step.text.includes('(already made)')) {
                step.text = step.text.replace(needle, `${needle} (already made)`);
            }
        }
        if (step.waitForIds) step.waitForIds = step.waitForIds.filter((id) => !removed.has(id));
        if (step.startWhenIds) step.startWhenIds = step.startWhenIds.filter((id) => !removed.has(id));
        step.children?.forEach(rewrite);
    };
    const kept = copies.filter((step) => !removed.has(step.id));
    kept.forEach(rewrite);
    return kept;
}

/**
 * @param {Recipe} recipe
 * @param {() => void} rerender
 * @returns {HTMLElement | null}
 */
function preparedComponentChecks(recipe, rerender) {
    if (!recipe.preparedComponents?.length) return null;
    const session = preparedSession(recipe.id);
    if (session.locked) return null;
    const form = h('form', { class: 'prepared-components', testid: `prepared-${recipe.id}` });
    for (const component of recipe.preparedComponents) {
        const inputId = `prepared-${recipe.id}-${component.id}`;
        const input = h('input', {
            testid: `prepared-check-${recipe.id}-${component.id}`,
            attrs: { type: 'checkbox', id: inputId, name: component.id },
        });
        input.checked = session.checked.has(component.id);
        input.addEventListener('change', () => {
            if (input.checked) session.checked.add(component.id);
            else session.checked.delete(component.id);
            rerender();
        });
        form.appendChild(h('label', { class: 'prepared-component', attrs: { for: inputId } }, input, `I already have the ${component.label} made`));
    }
    return form;
}

/**
 * @param {Recipe} recipe
 * @returns {boolean}
 */
function recipeHasExplicitScales(recipe) {
    return !!recipe.stepsByScale;
}

/**
 * @param {Recipe} recipe
 * @returns {string}
 */
function scaleBadgeLabel(recipe) {
    const fallback = recipeDefaultScale(recipe);
    return fallback > 1 ? `${fallback}× · Scalable` : 'Scalable';
}

/**
 * @param {HTMLButtonElement} button
 * @param {boolean} disabled
 */
function setStepperDisabled(button, disabled) {
    button.setAttribute('aria-disabled', disabled ? 'true' : 'false');
    button.classList.toggle('is-disabled', disabled);
}

/**
 * @param {string} recipeId
 * @param {number} scale
 */
function setCookScale(recipeId, scale) {
    const id = resolveRecipeRef(recipeId).id;
    const recipe = state.recipes.get(id);
    if (!recipe) return;
    const next = Math.max(0, Math.round(scale));
    state.selectedRecipeIds = state.selectedRecipeIds.filter((selected) => selected !== id);
    for (let n = 0; n < next; n++) state.selectedRecipeIds.push(id);
    if (!next) delete state.nutritionServings[id];
    else if (recipe.allowedScales?.length) state.nutritionServings[id] = next;
    saveAppState();
}

/**
 * Servings used on the Nutrition screen. Independent of cooking, in whole servings.
 * @param {string} recipeId
 * @returns {number}
 */
export function getNutritionServings(recipeId) {
    const id = resolveRecipeRef(recipeId).id;
    const stored = state.nutritionServings[id];
    if (Number.isFinite(stored) && stored > 0) {
        const rounded = Math.max(1, Math.round(stored));
        const allowed = recipeAllowedScales(state.recipes.get(id));
        if (allowed.length) return allowed.includes(rounded) ? rounded : recipeDefaultScale(state.recipes.get(id));
        return rounded;
    }
    return getCookServings(id);
}

/**
 * @param {string} recipeId
 * @param {number} value
 */
function setNutritionServings(recipeId, value) {
    const id = resolveRecipeRef(recipeId).id;
    if (!getServings(id)) return;
    const rounded = Math.max(1, Math.round(value));
    const allowed = recipeAllowedScales(state.recipes.get(id));
    state.nutritionServings[id] = allowed.length
        ? (allowed.includes(rounded) ? rounded : steppedScale(state.recipes.get(id), getNutritionServings(id), rounded > getNutritionServings(id) ? 1 : -1))
        : rounded;
    saveAppState();
}


/**
 * Recipes matching a name query, in catalog order.
 * Hidden recipes are excluded from both the catalog and search results unless
 * "Show hidden" is on. Ad-hoc recipes are included unless includeAdhoc is false.
 * @param {string} query
 * @param {{ includeAdhoc?: boolean }} [opts]
 * @returns {Recipe[]}
 */
function searchRecipes(query, opts = {}) {
    const includeAdhoc = opts.includeAdhoc !== false;
    const q = query.toLowerCase();
    return [...state.recipes.values()].filter((recipe) => {
        if (!includeAdhoc && recipe.adhoc) return false;
        if (recipe.hidden && !state.showHidden) return false;
        return q ? recipe.name.toLowerCase().includes(q) : true;
    });
}

/** @returns {string} */
function showHiddenToggleLabel() {
    if (state.showHidden) return 'Hide hidden recipes';
    const q = state.searchQuery.toLowerCase();
    const count = q ? [...state.recipes.values()].filter(recipe => recipe.hidden && recipe.name.toLowerCase().includes(q)).length : 0;
    return count > 0 ? `Show hidden recipes (${count})` : 'Show hidden recipes';
}

/** @returns {Recipe[]} */
function getFilteredRecipes() {
    // Hidden recipes are excluded from both the list and search results until
    // "Show hidden" has been toggled on.
    return searchRecipes(state.searchQuery).sort((a, b) => {
        const aAdhoc = a.adhoc ? 0 : 1;
        const bAdhoc = b.adhoc ? 0 : 1;
        if (aAdhoc !== bAdhoc) return aAdhoc - bAdhoc;
        if (a.sortOrder !== undefined && b.sortOrder !== undefined) return a.sortOrder - b.sortOrder;
        return a.name.localeCompare(b.name);
    });
}

/**
 * Like getFilteredRecipes(), but keyed off its own search string rather than the Select
 * screen's `state.searchQuery` - used by the Nutrition screen's "Add a recipe" search so
 * typing there doesn't clobber (or get clobbered by) whatever's typed on Select. Ad-hoc
 * recipes are excluded: they're synthetic one-offs created by the ingredient picker, not
 * reusable catalog entries to search for.
 * @param {string} query
 * @returns {Recipe[]}
 */
function getNutritionAddableRecipes(query) {
    return searchRecipes(query.trim(), { includeAdhoc: false }).sort((a, b) => a.name.localeCompare(b.name));
}

// COOK TIME
/**
 * @param {Recipe} recipe
 * @returns {number}
 */
function recipeCookSeconds(recipe) {
    const releaseAt = /** @type {Map<string, number>} */ (new Map());
    /**
     * @param {Step} step
     * @returns {string[]}
     */
    function claimKeysForStep(step) {
        /** @type {string[]} */
        const keys = [];
        for (const eq of (step.equipment ?? [])) keys.push(`eq::${eq}`);
        for (const ing of (step.ingredients ?? [])) keys.push(`ing::${ing.name}`);
        return keys;
    }
    let totalTime = 0;
    let parallelStart = 0;
    let parallelEnd = 0;
    for (const step of preparedCookSteps(recipe)) {
        if (step.prepOnly) continue;
        if (!randomStepIncluded(step)) continue;
        if (step.type !== 'timer' && step.type !== 'gate') continue;
        if (step.periodicStir) {
            const keys = claimKeysForStep(step);
            if (step.periodicStir.index === 1) {
                parallelStart = keys.reduce((m, k) => Math.max(m, releaseAt.get(k) ?? 0), 0);
                parallelEnd = parallelStart;
            }
            parallelEnd = Math.max(parallelEnd, parallelStart + (step.durationSeconds ?? 0));
            for (const k of keys) releaseAt.set(k, parallelEnd);
            totalTime = Math.max(totalTime, parallelEnd);
            continue;
        }
        const keys    = claimKeysForStep(step);
        const startAt = keys.reduce((m, k) => Math.max(m, releaseAt.get(k) ?? 0), 0);
        const endAt   = startAt + (step.durationSeconds ?? 0);
        for (const k of keys) releaseAt.set(k, endAt);
        totalTime = Math.max(totalTime, endAt);
    }
    return totalTime;
}

// COOKING PLAN
/**
 * @param {Recipe[]} recipes
 * @returns {Step[]}
 */
function buildCookingPlan(recipes) {
    const steps = recipes.flatMap(r => preparedCookSteps(r).filter(s => !s.prepOnly));
    const manualWaits = /** @type {Map<number, number[]>} */ (new Map());
    const manualStartWhens = /** @type {Map<number, number[]>} */ (new Map());
    steps.forEach(s => {
        if (s.waitForIds && s.waitForIds.length > 0) manualWaits.set(s.id, [...s.waitForIds]);
        s.waitForIds = undefined;
        if (s.startWhenIds && s.startWhenIds.length > 0) manualStartWhens.set(s.id, [...s.startWhenIds]);
        s.startWhenIds = undefined;
    });
    /** @type {Map<string, number>} */
    const equipClaims     = new Map();
    /** @type {Map<Ingredient, number>} */
    const ingClaims = new Map();
    /**
     * @param {Ingredient} ing
     * @returns {boolean}
     */
    const claimableIng = (ing) => ing.name !== 'Water';
    /**
     * @param {Step} step
     * @returns {number[]}
     */
    function getBlockingIds(step) {
        const blocking = /** @type {Set<number>} */ (new Set());
        for (const eq of (step.equipment ?? [])) {
            const id = equipClaims.get(`${step.recipeId}::eq::${eq}`);
            if (id !== undefined) blocking.add(id);
        }
        for (const ing of (step.ingredients ?? [])) {
            if (!claimableIng(ing)) continue;
            const id = ingClaims.get(ing);
            if (id !== undefined) blocking.add(id);
        }
        return [...blocking];
    }
    /** @param {Step} step */
    function setClaims(step) {
        for (const eq of (step.equipment ?? [])) equipClaims.set(`${step.recipeId}::eq::${eq}`, step.id);
        for (const ing of (step.ingredients ?? [])) {
            if (!claimableIng(ing)) continue;
            ingClaims.set(ing, step.id);
        }
    }
    /** @type {Map<number, number[]>} */
    const parallelExits = new Map();
    for (const step of steps) {
        const startWhen = /** @type {Set<number>} */ (new Set());
        for (const id of (manualStartWhens.get(step.id) ?? [])) startWhen.add(id);
        if (startWhen.size > 0) step.startWhenIds = [...startWhen];
        const waitFor = /** @type {Set<number>} */ (new Set());
        for (const id of (manualWaits.get(step.id) ?? [])) waitFor.add(id);
        const periodic = step.periodicStir;
        if (!periodic || (periodic.index === 1 && periodic.role === 'timer')) {
            for (const id of getBlockingIds(step)) {
                for (const dependency of parallelExits.get(id) ?? [id]) waitFor.add(dependency);
            }
        }
        if (waitFor.size > 0) step.waitForIds = [...waitFor];
        if (periodic) {
            if (periodic.role === 'done') {
                const group = periodicStirGroup(step, steps);
                parallelExits.set(step.id, group.map((member) => member.id));
                for (const member of group) {
                    for (const eq of member.equipment ?? []) equipClaims.set(`${member.recipeId}::eq::${eq}`, step.id);
                    for (const ing of member.ingredients ?? []) {
                        if (ing.name !== 'Water') ingClaims.set(ing, step.id);
                    }
                }
            }
        } else setClaims(step);
    }
    if (!steps.some((step) => step.oneIn)) return addCookCleanupSteps(steps);
    const excluded = new Set(steps.filter((step) => !randomStepIncluded(step)).map((step) => step.id));
    const kept = steps.filter((step) => !excluded.has(step.id));
    /**
     * @param {number} id
     * @param {Set<number>} [seen]
     * @returns {number[]}
     */
    function standIns(id, seen = new Set()) {
        if (!excluded.has(id)) return [id];
        if (seen.has(id)) return [];
        seen.add(id);
        const source = steps.find((step) => step.id === id);
        return [...(source?.waitForIds ?? []), ...(source?.startWhenIds ?? [])].flatMap((dep) => standIns(dep, seen));
    };
    for (const step of kept) {
        for (const key of /** @type {const} */ (['waitForIds', 'startWhenIds'])) {
            if (!step[key]?.some((id) => excluded.has(id))) continue;
            const ids = [...new Set(step[key].flatMap((id) => standIns(id)))];
            if (ids.length) step[key] = ids;
            else delete step[key];
        }
    }
    return addCookCleanupSteps(kept);
}

/** @param {Step} step */
function isCookCleanup(step) {
    return step.type === 'cleanup' || /^Rinse pot and wipe dry/i.test(step.text);
}

/** @param {Step[]} steps */
function addCookCleanupSteps(steps) {
    const result = [...steps];
    let generatedId = 0;
    for (const recipeId of new Set(steps.map((step) => step.recipeId))) {
        const recipeSteps = steps.filter((step) => step.recipeId === recipeId);
        /** @type {Map<string, Step>} */
        const lastUses = new Map();
        for (const step of recipeSteps) {
            if (step.type === 'info' || isCookCleanup(step)) continue;
            for (const child of walkSteps([step])) {
                for (const tool of matchStepTools(child)) lastUses.set(tool, step);
            }
        }
        if (recipeId === 'steakhouse-roasted-vegetables') lastUses.delete('skillet');
        for (const [tool, last] of lastUses) {
            const existing = recipeSteps.find((step) => isCookCleanup(step) && matchStepTools(step).includes(tool));
            if (existing) {
                if (!(existing.waitForIds ?? []).includes(last.id)) existing.waitFor(last);
            } else {
                const step = Object.assign(cleanup(tool), { id: --generatedId, recipeId });
                step.waitFor(last);
                result.splice(result.indexOf(recipeSteps[recipeSteps.length - 1]) + 1, 0, step);
            }
        }
        const cooldown = recipeSteps.find((step) => step.type === 'timer' && step.text === 'Let lentils cool before portioning');
        if (cooldown) {
            for (const step of result) {
                if (step.recipeId !== recipeId || !isCookCleanup(step)) continue;
                if (!matchStepTools(step).some((tool) => tool === 'pot' || tool === 'strainer')) continue;
                if (!(step.waitForIds ?? []).includes(cooldown.id)) step.waitFor(cooldown);
            }
        }
    }
    return result;
}

// SHOPPING LIST
/** @returns {Ingredient[]} */
function buildShoppingList() {
    const combined = /** @type {Map<string, Ingredient>} */ (new Map());
    getSelectedRecipes().forEach((recipe) => {
        const servings = getCookServings(recipe.id);
        const factor = recipeHasExplicitScales(recipe) ? 1 : servings;
        for (const ingredient of stepIngredients(milkSwapSteps(recipe, cookSteps(recipe, servings)))) {
            if (isComposite(ingredient)) continue;
            const key      = `${ingredient.name}-${ingredient.unit?.name ?? ''}${ingredient.defaultVariant ?? ''}`;
            const addQty   = (ingredient.quantity ?? 0) * factor;
            const existing = combined.get(key);
            if (!existing) {
                combined.set(key, /** @type {Ingredient} */ ({ ...ingredient, quantity: addQty }));
            } else {
                (/** @type {any} */ (existing)).quantity = (existing.quantity ?? 0) + addQty;
            }
        }
    });
    return [...combined.values()];
}

// PANTRY INVENTORY
// On-hand quantities, persisted in localStorage.
const INVENTORY_KEY = 'recipe-inventory';

/**
 * @param {unknown} value
 * @returns {Record<string, number>}
 */
export function normalizeInventory(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    /** @type {Record<string, number>} */
    const inventory = {};
    for (const [key, amount] of Object.entries(value)) {
        if (typeof amount === 'number' && Number.isFinite(amount)) inventory[key] = amount;
    }
    return inventory;
}

/** @returns {Record<string, number>} */
function loadInventory() {
    const raw = storageGet(INVENTORY_KEY);
    if (!raw) return {};
    try {
        return normalizeInventory(JSON.parse(raw));
    } catch {
        return {};
    }
}

/** @param {Record<string, number>} inventory */
function saveInventory(inventory) {
    storageSet(INVENTORY_KEY, JSON.stringify(inventory));
}

/**
 * Same key shape buildShoppingList() combines on, so "have" quantities line up
 * with combined shopping-list quantities regardless of which recipes contributed them.
 * byPackage gets its own key suffix so a value entered as "packages" is never
 * misread as raw recipe-unit quantity (or vice versa) if the tracking mode changes.
 * @param {Ingredient} ingredient
 * @param {boolean} byPackage
 * @returns {string}
 */
function inventoryKey(ingredient, byPackage) {
    const base = `${ingredient.name}-${ingredient.unit?.name ?? ''}${ingredient.defaultVariant ?? ''}`;
    return byPackage ? `${base}::pkg` : base;
}

// PANTRY STAPLES
// Always-on-hand ingredients, keyed by name.
const PANTRY_STAPLES_KEY = 'recipe-pantry-staples';
const DEFAULT_PANTRY_STAPLES = ['Water', 'Ice Cube'];
/** @type {Set<string>} */
const shoppingChecked = new Set();
let pantrySectionOpen = false;

/**
 * @param {unknown} value
 * @returns {string[]}
 */
export function normalizePantryStaples(value) {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((name) => typeof name === 'string' && name))];
}

/** @returns {Set<string>} */
function loadPantryStaples() {
    const raw = storageGet(PANTRY_STAPLES_KEY);
    if (!raw) return new Set(DEFAULT_PANTRY_STAPLES);
    try {
        return new Set(normalizePantryStaples(JSON.parse(raw)));
    } catch {
        return new Set(DEFAULT_PANTRY_STAPLES);
    }
}

/** @param {Set<string>} staples */
function savePantryStaples(staples) {
    storageSet(PANTRY_STAPLES_KEY, JSON.stringify([...staples]));
}

/** @param {Ingredient} ingredient */
function pantryKey(ingredient) {
    return ingredient.name;
}

/** @param {Ingredient} ingredient */
function shoppingCheckKey(ingredient) {
    return `${ingredient.name}-${ingredient.unit?.name ?? ''}${ingredient.defaultVariant ?? ''}`;
}

// NUTRITION + COST
/**
 * @typedef {{ status: 'ok'; totals: NutritionTotals; brand?: string }
 *     | { status: 'missing' }
 *     | { status: 'uncomputable'; reason: string }} NutritionResult
 */

/**
 * @typedef {{ status: 'ok'; cost: number; brand?: string }
 *     | { status: 'missing' }
 *     | { status: 'uncomputable'; reason: string }} CostResult
 */

/**
 * @param {(key: keyof NutritionTotals) => number} fn
 * @returns {NutritionTotals}
 */
const mapTotals = (fn) => {
    const totals = /** @type {NutritionTotals} */ (Object.fromEntries(NUTRIENT_KEYS.map(key => [key, fn(key)])));
    for (const key of MICRO_KEYS) {
        const value = fn(key);
        if (value) totals[key] = value;
    }
    return totals;
};
/** @returns {NutritionTotals} */
const emptyTotals = () => mapTotals(() => 0);
/**
 * @param {NutritionTotals} a
 * @param {NutritionTotals} b
 * @returns {NutritionTotals}
 */
const addTotals   = (a, b) => mapTotals(key => (a[key] ?? 0) + (b[key] ?? 0));
/**
 * @param {NutritionTotals} t
 * @param {number} n
 * @returns {NutritionTotals}
 */
const scaleTotals = (t, n) => mapTotals(key => (t[key] ?? 0) * n);

/**
 * @param {Ingredient} ing
 * @returns {boolean}
 */
function isComposite(ing) {
    return Array.isArray((/** @type {any} */ (ing))._constituents);
}

/**
 * @param {Ingredient} ing
 * @returns {Product | undefined}
 */
function selectedProduct(ing) {
    const ps = ing.products ?? [];
    if (ps.length === 0) return undefined;
    const pinned = ing.defaultVariant ? ps.find(p => p.variant === ing.defaultVariant) : undefined;
    if (pinned) return pinned;
    return ps.find(p => p.brand === ing.defaultBrand) ?? ps[0];
}

/**
 * @param {Ingredient} ing
 * @returns {{ label?: NutritionLabel; brand?: string }}
 */
function nutritionSource(ing) {
    const product = selectedProduct(ing);
    if (product?.nutrition) return { label: product.nutrition, brand: product.brand };
    return { label: ing.nutrition };
}

/**
 * @param {Ingredient} ing
 * @param {NutritionLabel} label
 * @returns {{ facts: NutritionLabel[string]; convertedQty: number; matchedUnit: string } | null}
 */
function resolveNutritionFacts(
    ing,
    label
) {
    const recipeUnit = ing.unit?.name ?? '';
    const qty        = ing.quantity ?? 0;

    // 1. Exact match
    if (label[recipeUnit]) {
        return { facts: label[recipeUnit], convertedQty: qty, matchedUnit: recipeUnit };
    }

    // 2. Physical or density conversion into each keyed unit
    for (const keyedUnit of Object.keys(label)) {
        const converted = convertWithDensity(qty, recipeUnit, keyedUnit, ing.conversions);
        if (converted !== null) {
            return { facts: label[keyedUnit], convertedQty: converted, matchedUnit: keyedUnit };
        }
    }

    return null;
}

/**
 * @param {Ingredient} ing
 * @returns {NutritionResult}
 */
function ingredientNutrition(ing) {
    const { label, brand } = nutritionSource(ing);
    if (!label || Object.keys(label).length === 0) return { status: 'missing' };
    if (!ing.unit || !ing.unit.name) {
        return { status: 'uncomputable', reason: 'no unit on the recipe ingredient' };
    }

    const resolved = resolveNutritionFacts(ing, label);
    if (!resolved) {
        const keyed = Object.keys(label).map(k => `"${k}"`).join(', ');
        return {
            status: 'uncomputable',
            reason: `recipe uses "${ing.unit.name}" but ${brand ? `${brand}'s ` : ''}data is keyed by ${keyed} (no conversion path)`,
        };
    }

    const { facts, convertedQty } = resolved;
    const servingSize = facts.servingSize ?? 0;
    if (servingSize <= 0) return { status: 'uncomputable', reason: 'serving size is missing or zero' };

    const servingsUsed = convertedQty / servingSize;
    return {
        status: 'ok',
        brand,
        totals: mapTotals(key => ((/** @type {Partial<NutritionTotals>} */ (facts)[key] ?? 0) * servingsUsed)),
    };
}

/**
 * @param {Ingredient} ing
 * @returns {CostResult}
 */
function ingredientCost(ing) {
    const preferred = preferredPurchase(ing);
    const product = preferred?.product;
    if (!product) return { status: 'missing' };
    const listing = preferred?.listing;
    if (!listing || listing.price === undefined || product.size === undefined || !product.sizeUnit) {
        return { status: 'missing' };
    }
    if (!ing.unit || !ing.unit.name) {
        return { status: 'uncomputable', reason: 'no unit on the recipe ingredient' };
    }

    const recipeUnit  = ing.unit.name;
    const packageUnit = product.sizeUnit.name;
    const qty         = ing.quantity ?? 0;

    const convertedQty = convertWithDensity(qty, recipeUnit, packageUnit, ing.conversions);
    if (convertedQty === null) {
        return {
            status: 'uncomputable',
            reason: `recipe uses "${recipeUnit}" but package is in "${packageUnit}" (no conversion path)`,
        };
    }

    return {
        status: 'ok',
        brand:  product.brand,
        cost:   (listing.price / product.size) * convertedQty,
    };
}

/**
 * How many recipe-unit quantities (e.g. cups) a single package (e.g. a 13.4oz can)
 * contains - the inverse of the recipeUnit → packageUnit conversion used above, derived
 * from the same physical/density conversion data rather than a separately entered figure.
 * @param {Ingredient} ing
 * @param {Product} product
 * @returns {number | null}
 */
function unitsPerPackage(ing, product) {
    const recipeUnit = ing.unit?.name;
    if (!recipeUnit || product.size === undefined || !product.sizeUnit) return null;
    const packageUnit = product.sizeUnit.name;
    if (recipeUnit === packageUnit) return product.size;
    const packageUnitsPerRecipeUnit = convertWithDensity(1, recipeUnit, packageUnit, ing.conversions);
    if (!packageUnitsPerRecipeUnit) return null;
    return product.size / packageUnitsPerRecipeUnit;
}

/**
 * @typedef {Object} RecipeNutrition
 * @property {NutritionTotals} totals
 * @property {number} cost sum of ok ingredient costs (unscaled - multiply by servings)
 * @property {number} covered
 * @property {number} missing
 * @property {number} uncomputable
 * @property {number} costMissing ingredients with no price data (missing or uncomputable)
 * @property {number} total
 * @property {{ ing: Ingredient; result: NutritionResult; costResult: CostResult }[]} breakdown
 */

/**
 * @param {Recipe} recipe
 * @returns {RecipeNutrition}
 */
function recipeNutrition(recipe) {
    const breakdown = [...stepIngredients(milkSwapSteps(recipe, recipe.steps))]
        .filter(ing => !isComposite(ing))
        .map(ing => ({ ing, result: ingredientNutrition(ing), costResult: ingredientCost(ing) }));

    const totals = breakdown.reduce(
        (acc, b) => b.result.status === 'ok' ? addTotals(acc, b.result.totals) : acc,
        emptyTotals(),
    );
    const cost = breakdown.reduce(
        (acc, b) => b.costResult.status === 'ok' ? acc + b.costResult.cost : acc,
        0,
    );

    return {
        totals,
        cost,
        covered:     breakdown.filter(b => b.result.status === 'ok').length,
        missing:     breakdown.filter(b => b.result.status === 'missing').length,
        uncomputable:breakdown.filter(b => b.result.status === 'uncomputable').length,
        costMissing: breakdown.filter(b => b.costResult.status !== 'ok').length,
        total:       breakdown.length,
        breakdown,
    };
}

/**
 * @param {NutritionTotals} t
 * @param {number} [cost]
 * @returns {string}
 */
function formatTotals(t, cost) {
    const costStr = cost !== undefined ? `$${cost.toFixed(2)} · ` : '';
    return `${costStr}${Math.round(t.calories)} cal · ${Math.round(t.protein)} g protein · ` +
           `${Math.round(t.fat)} g fat (${Math.round(t.saturatedFat)} sat${t.transFat > 0 ? ` / ${Math.round(t.transFat)} trans` : ''}) · ` +
           `${Math.round(t.cholesterol)} mg chol · ` +
           `${Math.round(t.carbs)} g carbs · ` +
           `${Math.round(t.fiber)} g fiber · ${Math.round(t.sugar)} g sugar · ${Math.round(t.sodium)} mg sodium`;
}

/**
 * @param {number} covered
 * @param {number} total
 * @param {number} flagged
 * @returns {string}
 */
function coverageLabel(covered, total, flagged) {
    if (total === 0) return 'No ingredients';
    if (flagged === 0) return `All ${total} ingredients have data`;
    return `${covered} of ${total} ingredients have data · ${flagged} flagged`;
}

// DOM HELPERS
/**
 * @param {string} id
 * @returns {HTMLElement}
 */
function getElement(id) {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing element: ${id}`);
    return el;
}

/** @param {HTMLElement} el */
function clear(el) { el.innerHTML = ''; }

/** @typedef {Node | string | null | undefined | false} Child */
/**
 * @typedef {{
 *     class?: string;
 *     text?: string;
 *     testid?: string;
 *     attrs?: Record<string, string>;
 *     on?: { [K in keyof HTMLElementEventMap]?: (ev: HTMLElementEventMap[K]) => void };
 *     [prop: string]: unknown;
 * }} Props Any other key is a DOM property: id, type, value, htmlFor, href, min...
 */

/**
 * Build an element in one call: h('span', { class: 'badge', text: '×2' }, child, ...).
 * Buttons default to type="button".
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Props} [props]
 * @param {...Child} children
 * @returns {HTMLElementTagNameMap[K]}
 */
function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    const { class: className, text, testid, attrs, on, ...rest } = props;
    if (el instanceof HTMLButtonElement) el.type = 'button';
    Object.assign(el, rest);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    if (testid) el.setAttribute('data-testid', testid);
    for (const [name, value] of Object.entries(attrs ?? {})) el.setAttribute(name, value);
    for (const [type, listener] of Object.entries(on ?? {})) el.addEventListener(type, /** @type {EventListener} */ (listener));
    el.append(...children.filter(/** @returns {child is Node | string} */ (child) => child !== null && child !== undefined && child !== false));
    return el;
}

/**
 * Extra words for screen readers only, e.g. which recipe a "−" button belongs to.
 * @param {string} text
 * @returns {HTMLSpanElement}
 */
function srOnly(text) {
    return h('span', { class: 'visually-hidden', text: ` ${text}` });
}

/** @param {string} message */
function announce(message) {
    const region = document.getElementById('status-live');
    if (!region) return;
    region.textContent = '';
    window.setTimeout(() => { region.textContent = message; }, 50);
}

/**
 * Clear #app and give the screen its heading.
 * @param {string} title
 * @returns {HTMLElement}
 */
function screen(title) {
    const root = getElement('app');
    clear(root);
    root.className = '';
    root.appendChild(h('h1', { text: title }));
    return root;
}

/**
 * @param {string} id
 * @param {string} label
 * @param {string} placeholder
 * @param {string} value
 * @param {(value: string) => void} onInput
 * @returns {[HTMLLabelElement, HTMLInputElement]}
 */
function searchField(id, label, placeholder, value, onInput) {
    return [
        h('label', { htmlFor: id, class: 'search-label', text: label }),
        h('input', {
            id, type: 'search', placeholder, value, class: 'search-input', autocomplete: 'off', testid: id,
            on: { input: (ev) => onInput((/** @type {HTMLInputElement} */ (ev.target)).value) },
        }),
    ];
}

/**
 * @param {string} label
 * @param {() => void} onClick
 * @returns {HTMLButtonElement}
 */
function backButton(label, onClick) {
    return h('button', { class: 'start-over-btn', text: label, on: { click: onClick } });
}

/**
 * @param {() => void} onClick
 * @param {string} testid
 * @param {string} [extraClass]
 * @returns {HTMLButtonElement}
 */
function screenBackButton(onClick, testid, extraClass) {
    const btn = backButton('← Back', onClick);
    if (extraClass) btn.classList.add(extraClass);
    btn.setAttribute('data-testid', testid);
    return btn;
}

/**
 * Put a Back control directly under the screen heading.
 * @param {HTMLElement} root
 * @param {() => void} [onClick]
 */
function prependScreenBackButton(root, onClick = () => goBack()) {
    const top = screenBackButton(onClick, 'back-top', 'back-top');
    const heading = root.querySelector('h1');
    if (heading) heading.after(top);
    else root.prepend(top);
}

/**
 * Put a Back control after the screen content.
 * @param {HTMLElement} root
 * @param {() => void} [onClick]
 */
function appendScreenBackButton(root, onClick = () => goBack()) {
    root.appendChild(screenBackButton(onClick, 'back-bottom'));
}

/**
 * @param {string} recipeId
 * @param {number} [initialScale]
 */
function addServing(recipeId, initialScale) {
    const ref = resolveRecipeRef(recipeId);
    const recipe = state.recipes.get(ref.id);
    if (!recipe) return;
    if (!recipe.scalable) {
        if (getServings(ref.id) >= 1) return;
        state.selectedRecipeIds.push(ref.id);
        saveAppState();
        return;
    }
    const current = getServings(ref.id);
    if (!current) {
        const start = initialScale ?? (recipeId !== ref.id ? ref.servings : recipeDefaultScale(recipe));
        setCookScale(ref.id, start);
        return;
    }
    if (recipe.allowedScales?.length) {
        setCookScale(ref.id, steppedScale(recipe, current, 1));
        return;
    }
    const copies = recipeId !== ref.id ? ref.servings : 1;
    for (let n = 0; n < copies; n++) state.selectedRecipeIds.push(ref.id);
    saveAppState();
}

/** @param {string} recipeId */
function removeServing(recipeId) {
    const id = resolveRecipeRef(recipeId).id;
    const recipe = state.recipes.get(id);
    const current = getServings(id);
    if (recipe?.allowedScales?.length && current) {
        const prev = steppedScale(recipe, current, -1);
        setCookScale(id, prev === current ? 0 : prev);
        return;
    }
    const idx = state.selectedRecipeIds.lastIndexOf(id);
    if (idx !== -1) state.selectedRecipeIds.splice(idx, 1);
    if (!getServings(id)) delete state.nutritionServings[id];
    saveAppState();
}

// COPY TO CLIPBOARD
/**
 * @param {string} recipeId
 * @returns {string}
 */
function getRecipeURL(recipeId) {
    const baseURL = window.location.origin + window.location.pathname;
    const id = resolveRecipeRef(recipeId).id;
    const servings = getCookServings(id);
    return servings > 1 ? `${baseURL}?recipe=${id}&servings=${servings}` : `${baseURL}?recipe=${id}`;
}

/**
 * @param {string} recipeId
 * @param {string} [extraClass]
 * @returns {HTMLButtonElement}
 */
function createCopyButton(recipeId, extraClass) {
    const recipeName = state.recipes.get(recipeId)?.name ?? recipeId;
    const restingLabel = `Copy link to ${recipeName}`;
    /**
     * Show the result for 1.5s, then go back to "Copy".
     * @param {string} text
     * @param {string} label
     */
    const flash = (text, label) => {
        btn.textContent = text;
        btn.setAttribute('aria-label', label);
        announce(label);
        setTimeout(() => {
            btn.textContent = btn.dataset.copyLabel ?? 'Copy';
            btn.setAttribute('aria-label', restingLabel);
        }, 1500);
    };
    const btn = h('button', {
        class: extraClass ? `copy-link-btn ${extraClass}` : 'copy-link-btn',
        text: 'Copy', attrs: { 'aria-label': restingLabel }, testid: `copy-${recipeId}`,
        on: {
            click: (ev) => {
                ev.stopPropagation();
                Promise.resolve().then(() => navigator.clipboard.writeText(getRecipeURL(recipeId))).then(
                    () => flash('Copied', `Copied link to ${recipeName}`),
                    () => flash('Copy failed', `Copy failed for ${recipeName}`),
                );
            },
        },
    });
    return btn;
}

// AUDIO UNLOCK
function unlockAudioContext() {
    if (state.audioUnlocked) return;
    state.audioUnlocked = true;
    audio = getAudio();
    const alarm = /** @type {HTMLAudioElement} */ (audio);
    // Prime the shared alarm element during a user gesture so later timer play() calls work.
    const wasMuted = alarm.muted;
    alarm.muted = true;
    audio.play().then(() => {
        alarm.pause();
        alarm.currentTime = 0;
        alarm.muted = wasMuted;
    }).catch(() => { alarm.muted = wasMuted; });
}

// SCREEN: SELECT
function renderSelectScreen() {
    const root = screen('Recipes');
    root.appendChild(h('search', {}, ...searchField('recipe-search', 'Search recipes', 'Recipe name', state.searchQuery, (value) => {
        state.searchQuery = value;
        renderRecipeList();
    })));
    root.appendChild(volumeEquivalentToggle());

    if ([...state.recipes.values()].some(r => r.hidden)) {
        const toggleBtn = h('button', {
            class: 'show-hidden-toggle', text: showHiddenToggleLabel(),
            on: {
                click: () => {
                    setShowHidden(!state.showHidden);
                    renderRecipeList();
                },
            },
        });
        root.appendChild(toggleBtn);
    }

    root.append(h('div', { id: 'recipe-list' }), h('div', { id: 'actions', class: 'actions' }));
    refreshSelect();
}

function renderRecipeList() {
    const root = getElement('recipe-list');
    clear(root);
    const toggle = root.ownerDocument.querySelector('.show-hidden-toggle');
    if (toggle) toggle.textContent = showHiddenToggleLabel();

    const recipes = getFilteredRecipes();

    if (recipes.length === 0) {
        root.appendChild(h('p', { text: 'No recipes found.', class: 'empty' }));
        appendAddIngredientButton(root);
        appendBuildFooter(root);
        return;
    }

    if (state.bundles.size > 0 && !state.searchQuery) {
        root.appendChild(h('h2', { text: 'Bundles', class: 'group-heading' }));
        state.bundles.forEach((bundle) => {
            const names = [...countBy(bundle.recipeIds)]
                .map(([id, count]) => {
                    const name = state.recipes.get(id)?.name ?? id;
                    return count > 1 ? `${name} ×${count}` : name;
                })
                .join(' · ');
            root.appendChild(h('div', { class: 'bundle-row' },
                h('button', {
                    class: 'bundle-btn', testid: `bundle-${bundle.id}`, text: bundle.name,
                    on: {
                        click: () => {
                            if (!selectMultiple) clearSelectChoices();
                            for (const id of bundle.recipeIds) {
                                const recipe = state.recipes.get(resolveRecipeRef(id).id);
                                if (recipe && !recipe.scalable && getServings(recipe.id) >= 1) continue;
                                addServing(id, getServings(resolveRecipeRef(id).id) ? undefined : resolveRecipeRef(id).servings);
                            }
                            unlockAudioContext();
                            refreshSelect();
                        },
                    },
                }, h('span', { class: 'bundle-sub', text: names })),
            ));
        });
    }

    const groups = /** @type {Map<string, Recipe[]>} */ (new Map());
    recipes.forEach((recipe) => {
        const key = recipe.group ?? '';
        const group = groups.get(key);
        if (group) group.push(recipe);
        else groups.set(key, [recipe]);
    });

    groups.forEach((groupRecipes, groupName) => {
        if (groupName) root.appendChild(h('h2', { text: groupName, class: 'group-heading' }));

        groupRecipes.forEach((recipe) => {
            const count = getCookServings(recipe.id) || getServings(recipe.id);
            const btn = h('button', {
                class: 'recipe-btn', testid: `recipe-${recipe.id}`,
                on: {
                    click: () => {
                        if (!selectMultiple) keepOnlyRecipe(recipe.id);
                        addServing(recipe.id);
                        unlockAudioContext();
                        announce(recipe.scalable
                            ? `Added a serving of ${recipe.name}. ${getCookServings(recipe.id)} selected.`
                            : `Selected ${recipe.name}.`);
                        refreshSelect();
                    },
                },
            },
                h('span', { text: recipe.name }),
                recipe.scalable && h('span', { class: 'scale-badge' }, scaleBadgeLabel(recipe), srOnly('Supports batch scaling')),
                recipe.hidden && h('span', { class: 'hidden-badge', text: 'hidden' }),
                (count > 1 || (count === 1 && recipeDefaultScale(recipe) > 1)) && h('span', { class: 'count-badge', text: `×${count}` }),
            );
            btn.classList.toggle('selected', count > 0);
            btn.setAttribute('aria-pressed', count > 0 ? 'true' : 'false');
            if (count > 0) btn.appendChild(h('span', { class: 'selected-mark', text: 'Selected' }));

            const removeSelectRecipe = isLowestScale(recipe, getServings(recipe.id));
            const minusBtn = h('button', {
                class: removeSelectRecipe ? 'count-minus-btn nutrition-trash-btn select-trash-btn' : 'count-minus-btn',
                ...(removeSelectRecipe ? { attrs: { 'aria-label': `Remove ${recipe.name}` } } : { text: '−' }),
                testid: `remove-serving-${recipe.id}`,
                on: {
                    click: (ev) => {
                        ev.stopPropagation();
                        if (removeSelectRecipe) {
                            setCookScale(recipe.id, 0);
                            saveAppState();
                        } else {
                            removeServing(recipe.id);
                        }
                        announce(recipe.scalable
                            ? `Removed a serving of ${recipe.name}. ${getCookServings(recipe.id)} selected.`
                            : `Removed ${recipe.name}.`);
                        refreshSelect();
                    },
                },
            }, removeSelectRecipe ? nutritionTrashIcon() : srOnly(`Remove one serving of ${recipe.name}`));
            minusBtn.style.visibility = count > 0 ? 'visible' : 'hidden';

            const lastBtn = recipe.adhoc
                ? h('button', {
                    class: 'adhoc-remove-btn', text: '×',
                    on: {
                        click: (ev) => {
                            ev.stopPropagation();
                            state.selectedRecipeIds = state.selectedRecipeIds.filter(id => id !== recipe.id);
                            state.recipes.delete(recipe.id);
                            refreshSelect();
                        },
                    },
                }, srOnly(`Remove ${recipe.name}`))
                : createCopyButton(recipe.id);
            root.appendChild(h('div', { class: 'recipe-row' }, btn, minusBtn, lastBtn));
        });
    });

    appendAddIngredientButton(root);
    appendBuildFooter(root);
}

function refreshSelect() {
    renderRecipeList();
    updateActionButtons();
}

/** @param {HTMLElement} root */
function appendAddIngredientButton(root) {
    root.appendChild(h('div', { class: 'add-ingredient-row' },
        h('button', {
            class: 'add-ingredient-btn', testid: 'add-ingredient', text: '+ Add an ingredient',
            on: {
                click: () => {
                    adhocReturnScreen = state.screen;
                    navigateTo('add-ingredient');
                },
            },
        }),
    ));
}

function updateActionButtons() {
    const actions = getElement('actions');
    clear(actions);
    const selectedRecipes = getSelectedRecipes();
    if (state.selectedRecipeIds.length === 0) {
        actions.appendChild(h('button', {
            class: 'action-btn action-btn-nutrition', testid: 'open-nutrition', text: '📊 Nutrition',
            on: { click: () => navigateTo('nutrition') },
        }));
        return;
    }
    const hasPrep     = selectedRecipes.some(r => [...walkSteps(r.steps)].some(s => s.prep));
    const hasCookable = selectedRecipes.some(r => !r.adhoc);
    /**
     * Order matters: .action-btn:first-child / :last-child pick the blue and green colors.
     * @type {[label: string, screen: Screen, className: string, testid: string, show: boolean][]}
     */
    const buttons = [
        ['🛒 Go Shopping',   'shopping',  'action-btn',                      'go-shopping',   true],
        ['📊 Nutrition',     'nutrition', 'action-btn action-btn-nutrition', 'open-nutrition', true],
        ['Log recipes',      'nutrition', 'action-btn',                      'log-selected-recipes', true],
        ['📅 Plan',          'plan',      'action-btn action-btn-plan',      'open-plan',      true],
        ['🔪 Prep',          'prep',      'action-btn action-btn-prep',      'open-prep',      hasPrep],
        ['🍳 Start Cooking', 'cooking',   'action-btn',                      'start-cooking',  hasCookable],
    ];
    for (const [label, screen, className, testid, show] of buttons) {
        if (!show) continue;
        actions.appendChild(h('button', {
            class: className, testid, text: label,
            on: { click: () => testid === 'log-selected-recipes' ? logSelectedRecipes() : navigateTo(screen) },
        }));
    }
    const distinct = new Set(state.selectedRecipeIds).size;
    actions.prepend(h('div', { class: 'selection-bar', testid: 'selection-bar' },
        h('span', { class: 'selection-count', testid: 'selection-count', text: `${distinct} selected ·` }),
        h('button', {
            class: 'selection-clear', testid: 'clear-selection', text: 'Clear',
            attrs: { 'aria-label': `${distinct} selected · Clear` },
            on: { click: () => clearRecipeSelection() },
        }),
        h('button', {
            class: 'selection-multi', testid: 'select-multiple', text: 'Select multiple',
            attrs: { 'aria-pressed': selectMultiple ? 'true' : 'false' },
            on: { click: () => { selectMultiple = !selectMultiple; refreshSelect(); } },
        }),
    ));
}

function logSelectedRecipes() {
    for (const recipe of getSelectedRecipes()) logRecipeToTracker(recipe.id);
    navigateTo('nutrition');
}

// SCREEN: SHOPPING
/** @param {boolean} [keepChecks] */
function renderShoppingScreen(keepChecks = false) {
    const root = screen('Shopping List');
    prependScreenBackButton(root);
    root.appendChild(volumeEquivalentToggle());
    const inventory = loadInventory();
    const staples = loadPantryStaples();
    if (!keepChecks) shoppingChecked.clear();

    const clearBtn = h('button', {
        class: 'shop-clear-btn',
        text: 'Clear checked',
        testid: 'clear-checked',
        hidden: shoppingChecked.size === 0,
        on: {
            click: () => {
                shoppingChecked.clear();
                root.querySelectorAll('.shopping-item.completed').forEach((panel) => panel.classList.remove('completed'));
                clearBtn.hidden = true;
                announce('Cleared checked items');
            },
        },
    });
    root.appendChild(clearBtn);

    const active = /** @type {Ingredient[]} */ ([]);
    const pantry = /** @type {Ingredient[]} */ ([]);
    for (const ingredient of buildShoppingList()) {
        (staples.has(pantryKey(ingredient)) ? pantry : active).push(ingredient);
    }

    active.forEach((ingredient) => {
        const checkKey = shoppingCheckKey(ingredient);
        const panel = h('div', { class: shoppingChecked.has(checkKey) ? 'panel shopping-item completed' : 'panel shopping-item' }, h('span', { text: formatIngredientDisplay(ingredient) }));

        const required    = ingredient.quantity ?? 0;
        const product      = preferredPurchase(ingredient)?.product ?? selectedProduct(ingredient);
        // Track "have" in whole packages by default - size/sizeUnit already describe
        // one real container for almost every product. Bulk items (cabbage sold loose
        // per lb) opt out via `bulk`, falling back to entering the recipe unit directly
        // rather than guessing a fake "package".
        const packageUnit = product && !product.bulk ? (product.packageUnit ?? u.package) : undefined;
        const perPackage   = packageUnit && product ? unitsPerPackage(ingredient, product) : null;
        const trackByPackage = perPackage !== null && perPackage > 0;
        const key = inventoryKey(ingredient, trackByPackage);

        /**
         * @param {number} count
         * @returns {string}
         */
        const packageWord = (count) => {
            const unit = /** @type {Unit} */ (packageUnit);
            return count === 1 ? unit.name : (unit.plural || pluralize(unit.name, count));
        };

        const haveId = `have-${key.replace(/[^a-z0-9]+/gi, '-')}`;
        const neededEl = h('span', { class: 'inventory-needed' });
        /** @param {number} have */
        const updateNeeded = (have) => {
            const haveInRecipeUnits = trackByPackage ? have * (/** @type {number} */ (perPackage)) : have;
            const needed = Math.max(0, required - haveInRecipeUnits);
            if (needed <= 0 && required > 0) {
                neededEl.textContent = '✓ have enough';
                neededEl.classList.add('inventory-satisfied');
            } else {
                let text = `Need ${formatQuantityUnit(needed, ingredient.unit)} more`;
                if (trackByPackage) {
                    const packagesNeeded = Math.ceil(needed / (/** @type {number} */ (perPackage)));
                    if (packagesNeeded > 0) text += ` (~${packagesNeeded} more ${packageWord(packagesNeeded)})`;
                }
                neededEl.textContent = text;
                neededEl.classList.remove('inventory-satisfied');
            }
        };
        updateNeeded(inventory[key] ?? 0);

        const haveInput = h('input', {
            id: haveId, type: 'number', min: '0', step: 'any', class: 'inventory-have-input', placeholder: '0', autocomplete: 'off',
            value: inventory[key] ? String(inventory[key]) : '',
            on: {
                click: (ev) => ev.stopPropagation(),
                input: () => {
                    const v = parseFloat(haveInput.value);
                    const have = isNaN(v) || v < 0 ? 0 : v;
                    if (have > 0) inventory[key] = have;
                    else delete inventory[key];
                    saveInventory(inventory);
                    updateNeeded(have);
                },
            },
        });

        panel.appendChild(h('div', { class: 'inventory-row' },
            h('label', { class: 'inventory-have-label', htmlFor: haveId, text: trackByPackage ? `Have (${packageWord(2)}):` : 'Have:' }),
            haveInput,
            neededEl,
            trackByPackage && h('span', {
                class: 'inventory-package-hint',
                text: `1 ${packageWord(1)} ≈ ${formatQuantityUnit(/** @type {number} */ (perPackage), ingredient.unit)}${product?.variant ? ` (${product.variant})` : ''}`,
            }),
        ));

        const products = ingredient.products ?? [];
        const pairs = products.flatMap((product) => (product.listings ?? []).map((listing) => ({ product, listing })));
        if (pairs.length > 0) {
            const preferred = preferredPurchase(ingredient);
            const chosenProduct = preferred?.product;
            const chosenListing = preferred?.listing;
            /**
             * @param {number | undefined} price
             * @param {number | undefined} size
             * @returns {number}
             */
            const perUnit = (price, size) =>
                price !== undefined && size !== undefined ? price / size : Infinity;
            const sorted = [...pairs].sort((a, b) => perUnit(a.listing.price, a.product.size) - perUnit(b.listing.price, b.product.size));
            panel.appendChild(h('div', { class: 'purchase-links' }, ...sorted.map(({ product, listing }) => {
                const isChosen = product === chosenProduct && listing === chosenListing;
                const unitName = product.sizeUnit?.name ?? 'unit';
                const brandVariant = uniqueFoodName([product.brand, product.variant]);
                const where   = listing.subscribeAndSave ? ' · Subscribe & Save' : (listing.store ? ` · ${listing.store}` : '');
                const pkg     = listing.price !== undefined && product.size !== undefined
                    ? ` - $${listing.price} / ${product.size} ${product.sizeUnit?.name ?? ''}`.trimEnd()
                    : '';
                const ppu     = listing.price !== undefined && product.size !== undefined
                    ? ` ($${(listing.price / product.size).toFixed(2)}/${unitName})`
                    : '';
                const sasPercent = listing.store === stores.amazon ? subscribeAndSavePercent(listing.discount) : undefined;
                const sasPrice   = sasPercent !== undefined && listing.price !== undefined
                    ? listing.price * (1 - sasPercent / 100) : undefined;
                const sasPpu  = sasPrice !== undefined && product.size !== undefined
                    ? ` ($${(sasPrice / product.size).toFixed(2)}/${unitName})` : '';
                const sas     = sasPrice !== undefined
                    ? ` · S&S ${sasPercent}% $${sasPrice.toFixed(2)}${sasPpu}` : '';
                const pick    = isChosen ? ' ✓' : '';
                return h('a', {
                    href: listing.link ?? '#', target: '_blank', rel: 'noopener noreferrer',
                    class: isChosen ? 'purchase-link default-product' : 'purchase-link',
                    text: `${brandVariant}${where}${pkg}${ppu}${sas}${pick}`,
                });
            })));
        }

        panel.appendChild(h('button', {
            class: 'pantry-toggle',
            text: 'Pantry',
            attrs: { 'aria-label': `Mark ${ingredient.name} as pantry staple` },
            on: {
                click: (ev) => {
                    ev.stopPropagation();
                    staples.add(pantryKey(ingredient));
                    savePantryStaples(staples);
                    shoppingChecked.delete(checkKey);
                    announce(`${ingredient.name} moved to pantry staples`);
                    renderShoppingScreen(true);
                },
            },
        }));
        panel.addEventListener('click', (ev) => {
            if ((/** @type {HTMLElement} */ (ev.target)).closest('a, input, label, button')) return;
            panel.classList.toggle('completed');
            if (panel.classList.contains('completed')) shoppingChecked.add(checkKey);
            else shoppingChecked.delete(checkKey);
            clearBtn.hidden = shoppingChecked.size === 0;
        });
        root.appendChild(panel);
    });

    if (pantry.length > 0) {
        const details = h('details', { class: 'pantry-staples', testid: 'pantry-staples' },
            h('summary', { text: `Pantry staples (${pantry.length})` }),
        );
        if (pantrySectionOpen) details.setAttribute('open', '');
        details.addEventListener('toggle', () => { pantrySectionOpen = details.hasAttribute('open'); });
        pantry.forEach((ingredient) => {
            details.appendChild(h('div', { class: 'pantry-row' },
                h('span', { text: formatIngredientDisplay(ingredient) }),
                h('button', {
                    class: 'pantry-unmark',
                    text: 'Need it',
                    attrs: { 'aria-label': `Move ${ingredient.name} back to the shopping list` },
                    on: {
                        click: () => {
                            staples.delete(pantryKey(ingredient));
                            savePantryStaples(staples);
                            pantrySectionOpen = true;
                            announce(`${ingredient.name} moved back to the shopping list`);
                            renderShoppingScreen(true);
                        },
                    },
                }),
            ));
        });
        root.appendChild(details);
    }

    appendScreenBackButton(root);
}

/** @param {any} food @param {string} key */
function trackerNutrientValue(food, key) {
    const raw = food?.[key];
    const value = typeof raw === 'number' ? raw : Number(raw?.value);
    return Number.isFinite(value) ? value : 0;
}

/** @param {number} quantity */
function formatTrackerQty(quantity) {
    return String(Math.round(quantity * 1000) / 1000);
}

/** @param {number} value */
function formatMacro(value) {
    return String(Math.round(value * 10) / 10);
}

function trackerMenuGroups() {
    const catalog = trackerCatalog();
    return [
        { label: 'Staples', kind: 'staple', items: catalog.staples },
        { label: 'Products', kind: 'product', items: catalog.products },
        { label: 'Recipes', kind: 'recipe', items: catalog.recipes },
    ];
}

/** @param {'merge' | 'replace'} mode */
function applyPendingTrackerUrl(mode) {
    if (!trackerPendingUrl) return;
    trackerSelected = mode === 'merge' ? mergeTrackerSelections(trackerSelected, trackerPendingUrl) : { ...trackerPendingUrl };
    trackerPendingUrl = null;
    if (mode !== 'merge') {
        state.selectedRecipeIds = [];
        state.nutritionServings = {};
        nutritionExclusions.clear();
        saveAppState();
    }
    persistTrackerSelection();
    announce(mode === 'merge' ? 'Merged link foods into the log.' : 'Replaced the log with link foods.');
    renderNutritionScreen();
}

/** @param {string} recipeId */
function logRecipeToTracker(recipeId) {
    const recipe = state.recipes.get(recipeId);
    const quantity = Math.max(1, getNutritionServings(recipeId) || 1);
    addTrackerFood(`recipe:${recipeId}`, quantity);
    announce(`Logged ${recipe?.name ?? recipeId} to today's food log.`);
}

/** @param {string} key @param {number} [quantity] */
function addTrackerFood(key, quantity = 1) {
    const food = resolveTrackerFood(trackerFoods(), key);
    if (!food?.key) return;
    trackerSelected[food.key] = (trackerSelected[food.key] || 0) + quantity;
    persistTrackerSelection();
    announce(`Added ${/** @type {any} */ (food).name ?? food.key}. Quantity ${formatTrackerQty(trackerSelected[food.key])}.`);
    if (state.screen === 'nutrition') renderNutritionScreen();
}

/** @param {string} key @param {number} quantity */
function setTrackerFoodQuantity(key, quantity) {
    const food = resolveTrackerFood(trackerFoods(), key);
    if (!food?.key) return;
    if (!(quantity > 0)) delete trackerSelected[food.key];
    else trackerSelected[food.key] = quantity;
    persistTrackerSelection();
    if (state.screen === 'nutrition') renderNutritionScreen();
}

/**
 * @param {any} food
 * @param {number} quantity
 * @returns {NutritionTotals}
 */
function trackerFoodTotals(food, quantity) {
    /** @type {NutritionTotals} */
    const totals = {
        calories: trackerNutrientValue(food, 'calories') * quantity,
        fat: trackerNutrientValue(food, 'total_fat') * quantity,
        saturatedFat: trackerNutrientValue(food, 'saturated_fat') * quantity,
        transFat: 0,
        cholesterol: 0,
        carbs: trackerNutrientValue(food, 'carbs') * quantity,
        sodium: trackerNutrientValue(food, 'sodium') * quantity,
        sugar: trackerNutrientValue(food, 'sugar') * quantity,
        protein: trackerNutrientValue(food, 'protein') * quantity,
        fiber: trackerNutrientValue(food, 'fiber') * quantity,
    };
    for (const key of MICRO_KEYS) {
        const value = trackerNutrientValue(food, key) * quantity;
        if (value) totals[key] = value;
    }
    return totals;
}

/** @param {string} recipeId */
function dropNutritionRecipe(recipeId) {
    const id = resolveRecipeRef(recipeId).id;
    state.selectedRecipeIds = state.selectedRecipeIds.filter(selected => selected !== id);
    delete state.nutritionServings[id];
    nutritionExclusions.delete(id);
    if (state.recipes.get(id)?.adhoc) state.recipes.delete(id);
    saveAppState();
    renderNutritionScreen();
}

/**
 * @param {string} cls
 * @param {string} text
 * @param {string} hidden
 * @param {() => void} onClick
 * @param {string} [testid]
 */
function nutritionControl(cls, text, hidden, onClick, testid) {
    return h('button', {
        class: cls, text, testid,
        on: { click: onClick },
    }, srOnly(hidden));
}

/** @returns {SVGSVGElement} */
function nutritionTrashIcon() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    for (const d of ['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6', 'M10 11v6', 'M14 11v6']) {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', d);
        svg.appendChild(path);
    }
    return svg;
}

/**
 * @param {string} name
 * @param {() => void} onClick
 * @param {string} testid
 */
function nutritionTrashControl(name, onClick, testid) {
    return h('button', {
        class: 'nutrition-serving-btn nutrition-trash-btn',
        testid,
        attrs: { 'aria-label': `Remove ${name}` },
        on: { click: onClick },
    }, nutritionTrashIcon());
}

/**
 * @param {number} quantity
 * @param {string} name
 * @param {() => void} onRemove
 * @param {() => void} onDecrement
 * @param {string} testid
 */
function nutritionMinusOrTrash(quantity, name, onRemove, onDecrement, testid) {
    if (quantity <= 1) return nutritionTrashControl(name, onRemove, testid);
    return nutritionControl('nutrition-serving-btn', '−', `Remove one serving of ${name}`, onDecrement, testid);
}

/**
 * @param {NutritionTotals} totals
 * @returns {HTMLTableCellElement[]}
 */
function nutritionMetricCells(totals) {
    return [
        h('td', { text: String(Math.round(totals.calories)) }),
        h('td', { text: formatMacro(totals.protein) }),
        h('td', { text: formatMacro(totals.carbs) }),
        h('td', { text: formatMacro(totals.fat) }),
    ];
}

// SCREEN: NUTRITION
/** @param {string} key @param {{ kind?: string } | undefined} [food] @returns {'bundle' | 'recipe' | 'ingredient'} */
function nutritionItemType(key, food) {
    if (key.startsWith('bundle:') || food?.kind === 'bundle') return 'bundle';
    if (key.startsWith('recipe:') || food?.kind === 'recipe') return 'recipe';
    if (NUTRITION_BUNDLE_STAPLES.has(key)) return 'bundle';
    return 'ingredient';
}

/** @param {'bundle' | 'recipe' | 'ingredient'} type */
function nutritionTypeBadge(type) {
    const label = type === 'bundle' ? 'Bundle' : type === 'recipe' ? 'Recipe' : 'Ingredient';
    return h('span', { class: `nutrition-type-badge nutrition-type-${type}`, text: label });
}

function readNutritionTypeFilter() {
    if (typeof location === 'undefined') return;
    const value = new URLSearchParams(location.search).get('nfilter');
    nutritionTypeFilter = value === 'bundles' || value === 'recipes' || value === 'ingredients' ? value : 'all';
}

/** @param {'all' | 'bundles' | 'recipes' | 'ingredients'} value */
function setNutritionTypeFilter(value) {
    nutritionTypeFilter = value;
    if (typeof location !== 'undefined' && typeof history !== 'undefined' && typeof history.replaceState === 'function') {
        const params = new URLSearchParams(location.search);
        if (value === 'all') params.delete('nfilter');
        else params.set('nfilter', value);
        const search = params.toString();
        history.replaceState(history.state, '', `${location.pathname}${search ? `?${search}` : ''}${location.hash}`);
    }
    renderNutritionScreen();
}

function nutritionTypeFilters() {
    const options = /** @type {const} */ ([
        ['all', 'All'],
        ['bundles', 'Bundles'],
        ['recipes', 'Recipes'],
        ['ingredients', 'Ingredients'],
    ]);
    return h('div', { class: 'nutrition-type-filters', testid: 'nutrition-type-filters', attrs: { role: 'group', 'aria-label': 'Filter nutrition items by type' } },
        ...options.map(([value, label]) => h('button', {
            class: 'nutrition-type-filter',
            text: label,
            testid: `nutrition-filter-${value}`,
            attrs: { 'aria-pressed': nutritionTypeFilter === value ? 'true' : 'false' },
            on: { click: () => setNutritionTypeFilter(value) },
        })),
    );
}

/** @param {string} a @param {string} b */
function nutritionNameCompare(a, b) {
    return a.localeCompare(b, undefined, { sensitivity: 'base' });
}

/** @param {{ type: 'bundle' | 'recipe' | 'ingredient', row: any }} entry */
function nutritionListedName(entry) {
    if ('bundle' in entry.row) return entry.row.bundle.name;
    if ('recipe' in entry.row) return entry.row.recipe.name;
    return entry.row.food?.name ?? '';
}

/** @param {'bundle' | 'recipe' | 'ingredient'} type */
function nutritionTypeVisible(type) {
    if (nutritionTypeFilter === 'all') return true;
    if (nutritionTypeFilter === 'bundles') return type === 'bundle';
    if (nutritionTypeFilter === 'recipes') return type === 'recipe';
    return type === 'ingredient';
}

/**
 * @param {HTMLTableSectionElement} body
 * @param {Recipe} recipe
 * @param {number} servings
 * @param {NutritionTotals} totals
 * @param {string | null} bundleId
 * @param {string | null} [loggedKey]
 */
/** @param {string} groupKey */
function nutritionGroupExpanded(groupKey) {
    return nutritionGroupOpen[groupKey] === true;
}

/**
 * @param {string} groupKey
 * @param {string} name
 * @param {'bundle' | 'recipe' | 'ingredient'} type
 * @param {boolean} modified
 */
function nutritionGroupToggle(groupKey, name, type, modified) {
    const open = nutritionGroupExpanded(groupKey);
    return h('button', {
        class: 'nutrition-group-toggle',
        testid: `nutrition-toggle-${groupKey}`,
        attrs: { type: 'button', 'aria-expanded': open ? 'true' : 'false' },
        on: { click: () => {
            nutritionGroupOpen[groupKey] = !nutritionGroupExpanded(groupKey);
            renderNutritionScreen();
        } },
    },
        h('span', { class: 'nutrition-group-chevron', text: open ? '▾' : '▸', attrs: { 'aria-hidden': 'true' } }),
        h('span', { class: 'nutrition-item-name', text: name }),
        h('span', { class: 'nutrition-group-meta' },
            nutritionTypeBadge(type),
            modified ? h('span', { class: 'nutrition-modified-tag', text: 'Modified' }) : null,
        ),
    );
}

/**
 * @param {HTMLTableSectionElement} body
 * @param {Recipe} recipe
 * @param {number} servings
 * @param {NutritionTotals} totals
 * @param {string | null} bundleId
 * @param {string | null} [loggedKey]
 */
function appendNutritionRecipeGroup(body, recipe, servings, totals, bundleId, loggedKey = null) {
    const groupKey = `recipe:${recipe.id}`;
    const modified = nutritionGroupModified(groupKey);
    const excluded = getNutritionExcluded(recipe.id);
    const open = nutritionGroupExpanded(groupKey);
    body.appendChild(h('tr', {
        class: `nutrition-item-row nutrition-type-recipe nutrition-group-header${modified ? ' nutrition-group-modified' : ''}`,
        testid: `nutrition-row-${recipe.id}`,
    },
        h('th', { attrs: { scope: 'row' } }, nutritionGroupToggle(groupKey, recipe.name, 'recipe', modified)),
        ...nutritionMetricCells(totals),
    ));
    const milkSwap = milkSwapCheck(recipe, () => renderNutritionScreen());
    if (milkSwap) {
        body.appendChild(h('tr', { class: 'nutrition-controls-row' },
            h('td', { colSpan: 5 }, milkSwap),
        ));
    }
    body.appendChild(h('tr', { class: `nutrition-controls-row nutrition-group-controls${modified ? ' nutrition-group-modified' : ''}` },
        h('td', { colSpan: 5 },
            h('div', { class: 'nutrition-serving-controls' },
                nutritionMinusOrTrash(loggedKey ? servings : (isLowestScale(recipe, servings) ? 1 : servings), recipe.name, () => {
                    if (loggedKey) {
                        setTrackerFoodQuantity(loggedKey, 0);
                        return;
                    }
                    if (bundleId) {
                        nutritionRemovedRecipes[bundleId] = [...new Set([...(nutritionRemovedRecipes[bundleId] ?? []), recipe.id])];
                        saveNutritionGroups();
                        renderNutritionScreen();
                        return;
                    }
                    dropNutritionRecipe(recipe.id);
                }, () => {
                    if (loggedKey) setTrackerFoodQuantity(loggedKey, stepTrackerQuantity(servings, -1));
                    else {
                        setNutritionServings(recipe.id, steppedScale(recipe, servings, -1));
                        renderNutritionScreen();
                    }
                }, loggedKey ? `tracker-minus-${loggedKey}` : `nutrition-remove-${recipe.id}`),
                h('span', { class: 'nutrition-serving-count', text: `×${servings}`, testid: `nutrition-servings-${recipe.id}` }),
                (() => {
                    const plus = nutritionControl('nutrition-serving-btn', '+', `Add a serving of ${recipe.name}`, () => {
                        if (plus.getAttribute('aria-disabled') === 'true') return;
                        if (loggedKey) setTrackerFoodQuantity(loggedKey, stepTrackerQuantity(servings, 1));
                        else {
                            setNutritionServings(recipe.id, steppedScale(recipe, servings, 1));
                            renderNutritionScreen();
                        }
                    }, loggedKey ? `tracker-plus-${loggedKey}` : `nutrition-add-${recipe.id}`);
                    const allowed = recipeAllowedScales(recipe);
                    setStepperDisabled(plus, allowed.length > 0 && servings >= allowed[allowed.length - 1]);
                    return plus;
                })(),
                modified ? h('button', {
                    class: 'nutrition-reset-btn',
                    text: 'Reset to original',
                    testid: `nutrition-reset-${recipe.id}`,
                    on: { click: () => { nutritionResetTarget = groupKey; renderNutritionScreen(); } },
                }) : null,
            ),
        ),
    ));
    if (!open) return;
    const nutrition = recipeNutrition(recipe);
    [...nutrition.breakdown].sort((a, b) => nutritionNameCompare(a.ing.name, b.ing.name)).forEach(({ ing, result }) => {
        const removed = excluded.has(ing);
        const kcal = result.status === 'ok' ? Math.round(scaleTotals(result.totals, servings).calories) : null;
        body.appendChild(h('tr', {
            class: `nutrition-group-ingredient${removed ? ' nutrition-group-removed' : ''}${modified ? ' nutrition-group-modified' : ''}`,
            testid: `nutrition-group-ing-${recipe.id}-${ing.name}`,
        },
            h('th', { attrs: { scope: 'row', colspan: '5' } }, h('div', { class: 'nutrition-group-line' },
                removed
                    ? nutritionControl('nutrition-restore-btn', 'Undo', `Restore ${ing.name}`, () => {
                        excluded.delete(ing);
                        saveNutritionGroups();
                        renderNutritionScreen();
                    }, `nutrition-restore-${recipe.id}-${ing.name}`)
                    : h('button', {
                        class: 'nutrition-ingredient-toggle nutrition-trash-btn',
                        testid: `nutrition-exclude-${recipe.id}-${ing.name}`,
                        on: { click: () => {
                            excluded.add(ing);
                            saveNutritionGroups();
                            renderNutritionScreen();
                        } },
                    }, nutritionTrashIcon(), srOnly(`Remove ${ing.name} from ${recipe.name}`)),
                h('span', { class: 'nutrition-group-ingredient-name', text: formatIngredientDisplay(/** @type {Ingredient} */ ({ ...ing, quantity: (ing.quantity ?? 0) * servings })) }),
                h('span', { class: 'nutrition-group-kcal', text: `${kcal === null ? '—' : kcal} kcal${removed ? ' · Removed' : ''}` }),
            )),
        ));
    });
    for (const add of [...(nutritionGroupAdds[groupKey] ?? [])].sort((a, b) => nutritionNameCompare(trackerFoods()[a.key]?.name ?? a.key, trackerFoods()[b.key]?.name ?? b.key))) {
        const food = trackerFoods()[add.key];
        if (!food) continue;
        const addTotalsForFood = trackerFoodTotals(food, add.quantity);
        body.appendChild(h('tr', { class: `nutrition-group-ingredient nutrition-group-added${modified ? ' nutrition-group-modified' : ''}`, testid: `nutrition-group-added-${recipe.id}-${add.key}` },
            h('th', { attrs: { scope: 'row', colspan: '5' } }, h('div', { class: 'nutrition-group-line' },
                h('button', {
                    class: 'nutrition-ingredient-toggle nutrition-trash-btn',
                    on: { click: () => {
                        nutritionGroupAdds[groupKey] = (nutritionGroupAdds[groupKey] ?? []).filter((item) => item.key !== add.key);
                        saveNutritionGroups();
                        renderNutritionScreen();
                    } },
                }, nutritionTrashIcon(), srOnly(`Remove ${food.name} from ${recipe.name}`)),
                h('span', { class: 'nutrition-group-ingredient-name', text: `${food.name} ×${formatTrackerQty(add.quantity)}` }),
                h('span', { class: 'nutrition-added-tag', text: 'Added' }),
                h('span', { class: 'nutrition-group-kcal', text: `${Math.round(addTotalsForFood.calories)} kcal` }),
            )),
        ));
    }
    body.appendChild(h('tr', { class: `nutrition-group-add-row${modified ? ' nutrition-group-modified' : ''}` },
        h('td', { colSpan: 5 },
            h('button', {
                class: 'nutrition-add-to-group',
                text: `+ Add ingredient to ${recipe.name}`,
                testid: `nutrition-add-to-${recipe.id}`,
                on: { click: () => {
                    nutritionAddTarget = groupKey;
                    renderNutritionScreen();
                    document.getElementById('nutrition-recipe-search')?.focus();
                } },
            }),
        ),
    ));
}

/**
 * @param {HTMLTableSectionElement} body
 * @param {{ bundle: { id: string, name: string, recipeIds: string[] }, recipeIds: string[], removed: Set<string>, totals: NutritionTotals }} row
 */
function appendNutritionBundleGroup(body, row) {
    const modified = nutritionGroupModified(`bundle:${row.bundle.id}`);
    const bundleKey = `bundle:${row.bundle.id}`;
    const bundleOpen = nutritionGroupExpanded(bundleKey);
    body.appendChild(h('tr', {
        class: `nutrition-item-row nutrition-type-bundle nutrition-group-header${modified ? ' nutrition-group-modified' : ''}`,
        testid: `nutrition-row-bundle-${row.bundle.id}`,
    },
        h('th', { attrs: { scope: 'row' } }, nutritionGroupToggle(bundleKey, row.bundle.name, 'bundle', modified)),
        ...nutritionMetricCells(row.totals),
    ));
    if (modified) {
        body.appendChild(h('tr', { class: 'nutrition-controls-row nutrition-group-modified' },
            h('td', { colSpan: 5 }, h('button', {
                class: 'nutrition-reset-btn',
                text: 'Reset to original',
                testid: `nutrition-reset-bundle-${row.bundle.id}`,
                on: { click: () => { nutritionResetTarget = `bundle:${row.bundle.id}`; renderNutritionScreen(); } },
            })),
        ));
    }
    if (!bundleOpen) return;
    for (const recipeId of [...row.recipeIds].sort((a, b) => nutritionNameCompare(state.recipes.get(a)?.name ?? a, state.recipes.get(b)?.name ?? b))) {
        const recipe = state.recipes.get(recipeId);
        if (!recipe) continue;
        if (row.removed.has(recipeId)) {
            body.appendChild(h('tr', { class: 'nutrition-group-ingredient nutrition-group-removed nutrition-group-modified' },
                h('th', { attrs: { scope: 'row' } },
                    nutritionControl('nutrition-restore-btn', 'Undo', `Restore ${recipe.name}`, () => {
                        nutritionRemovedRecipes[row.bundle.id] = (nutritionRemovedRecipes[row.bundle.id] ?? []).filter((id) => id !== recipeId);
                        saveNutritionGroups();
                        renderNutritionScreen();
                    }, `nutrition-restore-bundle-${row.bundle.id}-${recipeId}`),
                    h('span', { class: 'nutrition-group-ingredient-name', text: recipe.name }),
                ),
                h('td', { colSpan: 4, text: 'Removed' }),
            ));
            continue;
        }
        appendNutritionRecipeGroup(body, recipe, getNutritionServings(recipeId) || 1, recipeGroupTotals(recipeId, getNutritionServings(recipeId) || 1), row.bundle.id);
    }
}

/** @param {string} groupKey */
function resetNutritionGroup(groupKey) {
    if (groupKey.startsWith('bundle:')) {
        const bundleId = groupKey.slice('bundle:'.length);
        const bundle = state.bundles.get(bundleId);
        delete nutritionRemovedRecipes[bundleId];
        for (const id of bundle?.recipeIds ?? []) resetNutritionGroup(`recipe:${resolveRecipeRef(id).id}`);
        saveNutritionGroups();
        return;
    }
    if (groupKey.startsWith('staple:')) {
        const stapleKey = groupKey.slice('staple:'.length);
        delete nutritionStapleExcluded[stapleKey];
        delete nutritionGroupAdds[groupKey];
        saveNutritionGroups();
        return;
    }
    const recipeId = groupKey.slice('recipe:'.length);
    nutritionExclusions.delete(recipeId);
    delete nutritionGroupAdds[groupKey];
    saveNutritionGroups();
}

/** @param {any} food */
function stapleBundleParts(food) {
    return Array.isArray(food?.parts) ? food.parts : [];
}

/** @param {string} key @param {any} food @param {number} quantity */
function nutritionLoggedTotals(key, food, quantity) {
    if (food.kind === 'recipe' && nutritionGroupModified(key)) {
        const recipeId = resolveRecipeRef(key.slice('recipe:'.length)).id;
        return recipeGroupTotals(recipeId, quantity);
    }
    if (NUTRITION_BUNDLE_STAPLES.has(food.key) && nutritionGroupModified(`staple:${food.key}`)) {
        return stapleGroupTotals(food, quantity);
    }
    return trackerFoodTotals(food, quantity);
}

/** @param {any} food @param {number} quantity */
function stapleGroupTotals(food, quantity) {
    const excluded = new Set(nutritionStapleExcluded[food.key] ?? []);
    let totals = emptyTotals();
    for (const part of stapleBundleParts(food)) {
        if (excluded.has(part.key)) continue;
        const raw = TRACKER_STAPLE_PARTS[/** @type {keyof typeof TRACKER_STAPLE_PARTS} */ (part.key)];
        if (!raw) continue;
        totals = addTotals(totals, scaleTotals({
            ...emptyTotals(),
            calories: raw.calories || 0,
            protein: raw.protein || 0,
            carbs: raw.carbs || 0,
            fat: raw.fat || 0,
            saturatedFat: raw.saturatedFat || 0,
            fiber: raw.fiber || 0,
            sugar: raw.sugar || 0,
            sodium: raw.sodium || 0,
        }, part.quantity * quantity));
    }
    if (!stapleBundleParts(food).length) totals = trackerFoodTotals(food, quantity);
    for (const add of nutritionGroupAdds[`staple:${food.key}`] ?? []) {
        const added = trackerFoods()[add.key];
        if (added) totals = addTotals(totals, trackerFoodTotals(added, add.quantity));
    }
    return totals;
}

/**
 * @param {HTMLTableSectionElement} body
 * @param {any} food
 * @param {number} quantity
 * @param {NutritionTotals} totals
 */
function appendNutritionStapleGroup(body, food, quantity, totals) {
    const groupKey = `staple:${food.key}`;
    const modified = nutritionGroupModified(groupKey);
    const open = nutritionGroupExpanded(groupKey);
    const excluded = new Set(nutritionStapleExcluded[food.key] ?? []);
    body.appendChild(h('tr', {
        class: `nutrition-item-row nutrition-type-bundle nutrition-group-header${modified ? ' nutrition-group-modified' : ''}`,
        testid: `nutrition-row-${food.key}`,
    },
        h('th', { attrs: { scope: 'row' } }, nutritionGroupToggle(groupKey, food.name, 'bundle', modified)),
        ...nutritionMetricCells(totals),
    ));
    body.appendChild(h('tr', { class: `nutrition-controls-row nutrition-group-controls${modified ? ' nutrition-group-modified' : ''}` },
        h('td', { colSpan: 5 },
            h('div', { class: 'nutrition-serving-controls' },
                nutritionMinusOrTrash(quantity, food.name, () => setTrackerFoodQuantity(food.key, 0), () => {
                    setTrackerFoodQuantity(food.key, stepTrackerQuantity(quantity, -1));
                }, `tracker-minus-${food.key}`),
                h('span', { class: 'nutrition-serving-count', text: `×${formatTrackerQty(quantity)}`, testid: `tracker-qty-${food.key}` }),
                nutritionControl('nutrition-serving-btn', '+', `Increase ${food.name}`, () => {
                    setTrackerFoodQuantity(food.key, stepTrackerQuantity(quantity, 1));
                }, `tracker-plus-${food.key}`),
                modified ? h('button', {
                    class: 'nutrition-reset-btn',
                    text: 'Reset to original',
                    testid: `nutrition-reset-${food.key}`,
                    on: { click: () => { nutritionResetTarget = groupKey; renderNutritionScreen(); } },
                }) : null,
            ),
        ),
    ));
    if (!open) return;
    for (const part of [...stapleBundleParts(food)].sort((a, b) => nutritionNameCompare(
        STAPLE_PART_NAMES[/** @type {keyof typeof STAPLE_PART_NAMES} */ (a.key)] ?? a.key,
        STAPLE_PART_NAMES[/** @type {keyof typeof STAPLE_PART_NAMES} */ (b.key)] ?? b.key,
    ))) {
        const removed = excluded.has(part.key);
        const raw = TRACKER_STAPLE_PARTS[/** @type {keyof typeof TRACKER_STAPLE_PARTS} */ (part.key)];
        const kcal = raw ? Math.round((raw.calories || 0) * part.quantity * quantity) : null;
        const label = STAPLE_PART_NAMES[/** @type {keyof typeof STAPLE_PART_NAMES} */ (part.key)] ?? part.key;
        body.appendChild(h('tr', {
            class: `nutrition-group-ingredient${removed ? ' nutrition-group-removed' : ''}${modified ? ' nutrition-group-modified' : ''}`,
            testid: `nutrition-group-ing-${food.key}-${part.key}`,
        },
            h('th', { attrs: { scope: 'row', colspan: '5' } }, h('div', { class: 'nutrition-group-line' },
                removed
                    ? nutritionControl('nutrition-restore-btn', 'Undo', `Restore ${label}`, () => {
                        nutritionStapleExcluded[food.key] = (nutritionStapleExcluded[food.key] ?? []).filter((key) => key !== part.key);
                        saveNutritionGroups();
                        renderNutritionScreen();
                    }, `nutrition-restore-${food.key}-${part.key}`)
                    : h('button', {
                        class: 'nutrition-ingredient-toggle nutrition-trash-btn',
                        testid: `nutrition-exclude-${food.key}-${part.key}`,
                        on: { click: () => {
                            nutritionStapleExcluded[food.key] = [...new Set([...(nutritionStapleExcluded[food.key] ?? []), part.key])];
                            saveNutritionGroups();
                            renderNutritionScreen();
                        } },
                    }, nutritionTrashIcon(), srOnly(`Remove ${label} from ${food.name}`)),
                h('span', { class: 'nutrition-group-ingredient-name', text: part.quantity === 1 ? label : `${label} ×${part.quantity}` }),
                h('span', { class: 'nutrition-group-kcal', text: `${kcal === null ? '—' : kcal} kcal${removed ? ' · Removed' : ''}` }),
            )),
        ));
    }
    for (const add of nutritionGroupAdds[groupKey] ?? []) {
        const added = trackerFoods()[add.key];
        if (!added) continue;
        body.appendChild(h('tr', { class: `nutrition-group-ingredient nutrition-group-added${modified ? ' nutrition-group-modified' : ''}` },
            h('th', { attrs: { scope: 'row', colspan: '5' } }, h('div', { class: 'nutrition-group-line' },
                h('span', { class: 'nutrition-group-ingredient-name', text: `${added.name} ×${formatTrackerQty(add.quantity)}` }),
                h('span', { class: 'nutrition-added-tag', text: 'Added' }),
            )),
        ));
    }
    body.appendChild(h('tr', { class: `nutrition-group-add-row${modified ? ' nutrition-group-modified' : ''}` },
        h('td', { colSpan: 5 },
            h('button', {
                class: 'nutrition-add-to-group',
                text: `+ Add ingredient to ${food.name}`,
                testid: `nutrition-add-to-${food.key}`,
                on: { click: () => {
                    nutritionAddTarget = groupKey;
                    renderNutritionScreen();
                    document.getElementById('nutrition-recipe-search')?.focus();
                } },
            }),
        ),
    ));
}

function renderNutritionScreen() {
    readNutritionTypeFilter();
    loadTrackerSelection();
    const root = screen('Nutrition');
    root.classList.add('nutrition-screen');
    prependScreenBackButton(root);
    root.appendChild(volumeEquivalentToggle());

    if (trackerPendingUrl) {
        root.appendChild(h('div', { class: 'nutrition-url-choice', testid: 'tracker-url-choice' },
            h('p', { text: 'This link has foods that differ from the current list.' }),
            h('button', { testid: 'tracker-url-merge', text: 'Merge', on: { click: () => applyPendingTrackerUrl('merge') } }),
            h('button', { testid: 'tracker-url-replace', text: 'Replace', on: { click: () => applyPendingTrackerUrl('replace') } }),
        ));
    }
    if (trackerUnknown.length) {
        root.appendChild(h('p', { class: 'nutrition-unknown', testid: 'tracker-unknown', text: trackerUnknownNotice(trackerUnknown) }));
    }

    const recipes = getSelectedRecipes();
    const selectedIds = new Set(recipes.map(recipe => recipe.id));
    const foods = trackerFoods();
    const logged = Object.keys(trackerSelected).flatMap((key) => {
        const food = foods[key];
        if (!food) return [];
        if (food.kind === 'recipe' && selectedIds.has(key.slice('recipe:'.length))) return [];
        return [{ key, food, quantity: trackerSelected[key] }];
    });

    const bundledRecipeIds = new Set(nutritionBundleIds.flatMap((id) => (state.bundles.get(id)?.recipeIds ?? []).map((recipeId) => resolveRecipeRef(recipeId).id)));
    const recipeRows = recipes.filter((recipe) => !bundledRecipeIds.has(recipe.id)).map((recipe) => {
        const servings = getNutritionServings(recipe.id);
        const nutrition = recipeNutrition(recipe);
        const excluded = getNutritionExcluded(recipe.id);
        const totals = recipeGroupTotals(recipe.id, servings);
        const cost = nutrition.breakdown.reduce(
            (acc, row) => excluded.has(row.ing) || row.costResult.status !== 'ok' ? acc : acc + row.costResult.cost,
            0,
        ) * servings;
        return { recipe, servings, nutrition, excluded, totals, cost };
    });

    const foodRows = logged.map(({ key, food, quantity }) => ({
        key, food, quantity, totals: nutritionLoggedTotals(key, food, quantity),
    }));

    const bundleRows = nutritionBundleIds.flatMap((id) => {
        const bundle = state.bundles.get(id);
        if (!bundle) return [];
        const removed = new Set(nutritionRemovedRecipes[id] ?? []);
        const recipeIds = [...new Set(bundle.recipeIds.map((recipeId) => resolveRecipeRef(recipeId).id))];
        const totals = recipeIds.reduce((acc, recipeId) => removed.has(recipeId) ? acc : addTotals(acc, recipeGroupTotals(recipeId, getNutritionServings(recipeId) || 1)), emptyTotals());
        return [{ bundle, recipeIds, removed, totals }];
    });

    const grand = [...bundleRows, ...recipeRows, ...foodRows].reduce((acc, row) => addTotals(acc, row.totals), emptyTotals());
    const gCovered = recipeRows.reduce((sum, row) => sum + row.nutrition.covered, 0);
    const gFlagged = recipeRows.reduce((sum, row) => sum + row.nutrition.missing + row.nutrition.uncomputable, 0);
    const gTotal = recipeRows.reduce((sum, row) => sum + row.nutrition.total, 0);
    const gCostMissing = recipeRows.reduce((sum, row) => sum + row.nutrition.costMissing, 0);
    const grandCost = recipeRows.reduce((sum, row) => sum + row.cost, 0);
    const hasCostData = gTotal > gCostMissing;

    root.appendChild(nutritionTypeFilters());

    const table = h('table', { class: 'nutrition-main-table', testid: 'nutrition-main-table' },
        h('caption', { id: 'nutrition-main-caption', text: 'Main nutrition' }),
        h('thead', {}, h('tr', {},
            h('th', { attrs: { scope: 'col' }, text: 'Item' }),
            h('th', { attrs: { scope: 'col' }, text: 'Calories' }),
            h('th', { attrs: { scope: 'col' }, text: 'Protein' }),
            h('th', { attrs: { scope: 'col' }, text: 'Carbs' }),
            h('th', { attrs: { scope: 'col' }, text: 'Fat' }),
        )),
    );
    const body = h('tbody');
    body.appendChild(h('tr', { class: 'nutrition-total-row', testid: 'nutrition-total-row' },
        h('th', { attrs: { scope: 'row' }, text: 'Total' }),
        ...nutritionMetricCells(grand),
    ));

    const listedRows = [
        ...bundleRows.map((row) => ({ type: /** @type {const} */ ('bundle'), row })),
        ...recipeRows.map((row) => ({ type: /** @type {const} */ ('recipe'), row })),
        ...foodRows.map((row) => ({ type: nutritionItemType(row.key, row.food), row })),
    ].filter((entry) => nutritionTypeVisible(entry.type))
        .sort((a, b) => ['bundle', 'recipe', 'ingredient'].indexOf(a.type) - ['bundle', 'recipe', 'ingredient'].indexOf(b.type)
            || nutritionNameCompare(nutritionListedName(a), nutritionListedName(b)));

    listedRows.forEach((entry) => {
        if (entry.type === 'bundle' && 'bundle' in entry.row) {
            appendNutritionBundleGroup(body, entry.row);
            return;
        }
        if (entry.type === 'recipe' && 'recipe' in entry.row) {
            const { recipe, servings, totals } = entry.row;
            appendNutritionRecipeGroup(body, recipe, servings, totals, null);
            return;
        }
        if (!('food' in entry.row)) return;
        const { key, food, quantity, totals } = entry.row;
        if (food.kind === 'recipe') {
            const recipe = state.recipes.get(resolveRecipeRef(key.slice('recipe:'.length)).id);
            if (recipe) {
                appendNutritionRecipeGroup(body, recipe, quantity, totals, null, key);
                return;
            }
        }
        if (NUTRITION_BUNDLE_STAPLES.has(food.key)) {
            appendNutritionStapleGroup(body, food, quantity, totals);
            return;
        }
        body.appendChild(h('tr', { class: `nutrition-item-row nutrition-type-${entry.type}`, testid: `nutrition-row-${key}` },
            h('th', { attrs: { scope: 'row' } }, h('span', { class: 'nutrition-item-name', text: food.name }), nutritionTypeBadge(entry.type)),
            ...nutritionMetricCells(totals),
        ));
        body.appendChild(h('tr', { class: 'nutrition-controls-row' },
            h('td', { colSpan: 5 },
                h('div', { class: 'nutrition-serving-controls' },
                    nutritionMinusOrTrash(quantity, food.name, () => setTrackerFoodQuantity(key, 0), () => {
                        setTrackerFoodQuantity(key, stepTrackerQuantity(quantity, -1));
                    }, `tracker-minus-${key}`),
                    h('span', { class: 'nutrition-serving-count', text: `×${formatTrackerQty(quantity)}`, testid: `tracker-qty-${key}` }),
                    nutritionControl('nutrition-serving-btn', '+', `Increase ${food.name}`, () => {
                        setTrackerFoodQuantity(key, stepTrackerQuantity(quantity, 1));
                    }, `tracker-plus-${key}`),
                ),
            ),
        ));
    });
    table.appendChild(body);
    root.appendChild(h('div', {
        class: 'nutrition-table-wrap',
        attrs: { tabindex: '0', role: 'region', 'aria-labelledby': 'nutrition-main-caption' },
    }, table));

    const daily = { fat: 78, saturatedFat: 20, cholesterol: 300, sodium: 2300, carbs: 275, fiber: 28, protein: 50, sugar: 50 };
    /** @param {number} value @param {string} unit @param {number} [dv] */
    const metricLine = (value, unit, dv) => {
        const amount = `${formatMacro(value)} ${unit}`;
        return dv ? `${amount} · ${Math.round((value / dv) * 100)}% DV` : amount;
    };
    const advanced = h('details', { class: 'nutrition-advanced', testid: 'nutrition-advanced' },
        h('summary', { text: 'Advanced metrics' }),
        h('table', { class: 'nutrition-advanced-table', testid: 'nutrition-advanced-table' },
            h('caption', { text: 'Expanded nutrition' }),
            h('tbody', {},
                h('tr', {}, h('th', { attrs: { scope: 'row' }, text: 'Fiber' }), h('td', { text: metricLine(grand.fiber, 'g', daily.fiber) })),
                h('tr', {}, h('th', { attrs: { scope: 'row' }, text: 'Sugar' }), h('td', { text: metricLine(grand.sugar, 'g', daily.sugar) })),
                h('tr', {}, h('th', { attrs: { scope: 'row' }, text: 'Sodium' }), h('td', { text: metricLine(grand.sodium, 'mg', daily.sodium) })),
                h('tr', {}, h('th', { attrs: { scope: 'row' }, text: 'Saturated fat' }), h('td', { text: metricLine(grand.saturatedFat, 'g', daily.saturatedFat) })),
                h('tr', {}, h('th', { attrs: { scope: 'row' }, text: 'Cholesterol' }), h('td', { text: metricLine(grand.cholesterol, 'mg', daily.cholesterol) })),
                h('tr', {}, h('th', { attrs: { scope: 'row' }, text: 'Trans fat' }), h('td', { text: `${formatMacro(grand.transFat)} g` })),
                h('tr', {}, h('th', { attrs: { scope: 'row' }, text: 'Protein % DV' }), h('td', { text: metricLine(grand.protein, 'g', daily.protein) })),
                h('tr', {}, h('th', { attrs: { scope: 'row' }, text: 'Carbs % DV' }), h('td', { text: metricLine(grand.carbs, 'g', daily.carbs) })),
                h('tr', {}, h('th', { attrs: { scope: 'row' }, text: 'Fat % DV' }), h('td', { text: metricLine(grand.fat, 'g', daily.fat) })),
                ...MICRO_ROWS.flatMap(([label, key, unit]) => {
                    const value = grand[/** @type {typeof MICRO_KEYS[number]} */ (key)] ?? 0;
                    return value > 0 ? [h('tr', { testid: `nutrition-micro-${key}` }, h('th', { attrs: { scope: 'row' }, text: label }), h('td', { text: `${formatMacro(value)} ${unit}` }))] : [];
                }),
            ),
        ),
        hasCostData && h('p', { class: 'nutrition-cost-note', text: `Cost $${grandCost.toFixed(2)} · $${(grandCost * 30).toFixed(2)} / 30 days` }),
        gTotal > 0 && h('p', {
            class: 'nutrition-coverage' + (gFlagged > 0 ? ' flagged' : ''),
            text: coverageLabel(gCovered, gTotal, gFlagged) + (gCostMissing > 0 && hasCostData ? ` · ${gCostMissing} missing price` : ''),
        }),
    );

    recipeRows.forEach(({ recipe, servings, nutrition, excluded }) => {
        const block = h('div', { class: 'nutrition-recipe', testid: `nutrition-recipe-${recipe.id}` },
            h('h2', { text: recipe.name }),
        );
        nutrition.breakdown.forEach(({ ing, result, costResult }) => {
            const isExcluded = excluded.has(ing);
            const scaledIng = { ...ing, quantity: (ing.quantity ?? 0) * servings };
            const flagged = !isExcluded && result.status !== 'ok';
            const detail = isExcluded
                ? h('span', { class: 'nutrition-ingredient-value', text: '- excluded' })
                : result.status === 'ok'
                    ? h('span', { class: 'nutrition-ingredient-value', text: formatTotals(scaleTotals(result.totals, servings)) })
                    : result.status === 'missing'
                        ? h('span', { class: 'nutrition-flag', text: '⚠ no nutrition data' })
                        : h('span', { class: 'nutrition-flag', text: "⚠ can't compute", title: result.reason });
            const product = selectedProduct(ing);
            block.appendChild(h('div', { class: 'nutrition-ingredient-row' + (isExcluded ? ' nutrition-ingredient-excluded' : flagged ? ' flagged' : '') },
                h('button', {
                    class: isExcluded ? 'nutrition-ingredient-toggle' : 'nutrition-ingredient-toggle nutrition-trash-btn',
                    ...(isExcluded ? { text: '+' } : {}),
                    on: {
                        click: () => {
                            if (isExcluded) excluded.delete(ing); else excluded.add(ing);
                            renderNutritionScreen();
                        },
                    },
                }, isExcluded ? null : nutritionTrashIcon(), srOnly(isExcluded ? `Include ${ing.name} in totals` : `Exclude ${ing.name} from totals`)),
                h('span', { class: 'nutrition-ingredient-name', text: formatIngredientDisplay(/** @type {Ingredient} */ (scaledIng)) }),
                detail,
                !isExcluded && result.status === 'uncomputable' && h('div', { class: 'nutrition-flag-reason', text: result.reason }),
                !isExcluded && result.status === 'ok' && costResult.status !== 'ok' && h('div', {
                    class: 'nutrition-cost-flag',
                    text: costResult.status === 'missing' ? '⚠ no price data' : `⚠ cost can't compute - ${(/** @type {{ reason: string }} */ (costResult)).reason}`,
                }),
                !isExcluded && result.status === 'ok' && result.brand && h('div', {
                    class: 'nutrition-provenance',
                    text: `via ${result.brand}${product?.variant ? ` · ${product.variant}` : ''}`,
                }),
            ));
        });
        advanced.appendChild(block);
    });

    foodRows.forEach(({ food, quantity, totals }) => {
        advanced.appendChild(h('p', {
            class: 'nutrition-food-advanced',
            text: `${food.name} ×${formatTrackerQty(quantity)} · ${formatTotals(totals)}`,
        }));
    });

    advanced.open = nutritionAdvancedOpen;
    advanced.addEventListener('toggle', () => { nutritionAdvancedOpen = advanced.open; });
    root.appendChild(advanced);

    if (nutritionAddTarget) {
        const targetName = nutritionAddTarget.startsWith('recipe:')
            ? state.recipes.get(nutritionAddTarget.slice('recipe:'.length))?.name ?? 'group'
            : 'group';
        root.appendChild(h('p', {
            class: 'nutrition-add-target',
            testid: 'nutrition-add-target',
            text: `Adding an ingredient to ${targetName}`,
        }));
        root.appendChild(h('button', {
            class: 'nutrition-reset-btn',
            text: 'Cancel add',
            on: { click: () => { nutritionAddTarget = null; renderNutritionScreen(); } },
        }));
    }
    if (nutritionResetTarget) {
        const dialog = h('dialog', { class: 'nutrition-reset-dialog', testid: 'nutrition-reset-dialog', attrs: { 'aria-labelledby': 'nutrition-reset-title' } },
            h('h1', { id: 'nutrition-reset-title', text: 'Reset to original?' }),
            h('p', { text: 'This restores the original ingredients for this nutrition group. The recipe itself stays unchanged.' }),
            h('form', { attrs: { method: 'dialog' } },
                h('button', {
                    text: 'Keep changes',
                    attrs: { value: 'cancel', autofocus: '' },
                    on: { click: () => dialog.close('cancel') },
                }),
                h('button', {
                    text: 'Reset',
                    testid: 'nutrition-reset-confirm',
                    attrs: { value: 'reset' },
                    on: { click: () => dialog.close('reset') },
                }),
            ),
        );
        dialog.addEventListener('close', () => {
            const choice = dialog.returnValue;
            dialog.returnValue = '';
            if (choice === 'reset' && nutritionResetTarget) resetNutritionGroup(nutritionResetTarget);
            nutritionResetTarget = null;
            renderNutritionScreen();
        });
        root.appendChild(dialog);
        queueMicrotask(() => { if (dialog.isConnected && typeof dialog.showModal === 'function') dialog.showModal(); });
    }

    root.append(
        h('search', { class: 'nutrition-add' },
            h('h2', { text: 'Add ingredient / recipe' }),
            nutritionTypeFilters(),
            ...searchField('nutrition-recipe-search', 'Recipe or ingredient name', 'Recipe or ingredient', nutritionAddRecipeQuery, (value) => {
                nutritionAddRecipeQuery = value;
                renderNutritionAddList();
            }),
            h('div', { id: 'nutrition-add-recipe-list' }),
        ),
    );
    renderNutritionAddList();
    appendScreenBackButton(root);
}

function renderNutritionAddList() {
    const root = getElement('nutrition-add-recipe-list');
    clear(root);
    const query = nutritionAddRecipeQuery.trim();
    if (!query) {
        root.appendChild(h('p', { class: 'empty', text: 'Type a recipe or ingredient name.' }));
        return;
    }
    const recipes = getNutritionAddableRecipes(query).slice(0, 8);
    const foods = filterTrackerMenu(trackerMenuGroups(), query, 'all').flatMap((/** @type {any} */ group) => group.items)
        .filter((/** @type {any} */ item) => item.kind !== 'recipe')
        .slice(0, 8);
    const ingredients = getAdhocCatalog().filter(item => item.name.toLowerCase().includes(query.toLowerCase())).slice(0, 8);
    const bundles = [...state.bundles.values()].filter((bundle) => bundle.name.toLowerCase().includes(query.toLowerCase()));

    /** @type {{ type: 'bundle' | 'recipe' | 'ingredient', node: HTMLElement }[]} */
    const rows = [];
    bundles.forEach((bundle) => {
        rows.push({
            type: 'bundle',
            node: h('div', { class: 'suggestion-row nutrition-type-bundle' },
                h('div', { class: 'suggestion-info' },
                    h('span', { class: 'suggestion-name' }, h('span', { text: bundle.name }), nutritionTypeBadge('bundle')),
                ),
                h('button', {
                    class: 'suggestion-add-btn', text: '+ Add', testid: `nutrition-add-bundle-${bundle.id}`,
                    on: { click: () => {
                        if (!nutritionBundleIds.includes(bundle.id)) nutritionBundleIds.push(bundle.id);
                        for (const id of bundle.recipeIds) {
                            const recipe = state.recipes.get(resolveRecipeRef(id).id);
                            if (recipe && !recipe.scalable && getNutritionServings(recipe.id) >= 1) continue;
                            addServing(id);
                        }
                        saveNutritionGroups();
                        renderNutritionScreen();
                    } },
                }, srOnly(bundle.name)),
            ),
        });
    });
    recipes.forEach((recipe) => {
        rows.push({
            type: 'recipe',
            node: h('div', { class: 'suggestion-row nutrition-type-recipe' },
                h('div', { class: 'suggestion-info' },
                    h('span', { class: 'suggestion-name' }, h('span', { text: recipe.name }), nutritionTypeBadge('recipe')),
                ),
                h('button', {
                    class: 'suggestion-add-btn', text: '+ Add', testid: `nutrition-add-recipe-${recipe.id}`,
                    on: { click: () => { addServing(recipe.id); renderNutritionScreen(); } },
                }, srOnly(recipe.name)),
            ),
        });
    });
    foods.forEach((/** @type {any} */ item) => {
        const food = trackerFoods()[item.key];
        if (!food) return;
        const type = nutritionItemType(food.key, food);
        rows.push({
            type,
            node: h('div', { class: `suggestion-row nutrition-type-${type}` },
                h('div', { class: 'suggestion-info' },
                    h('span', { class: 'suggestion-name' }, h('span', { text: food.name }), nutritionTypeBadge(type)),
                    h('span', { class: 'suggestion-stats', text: `${Math.round(food.calories.value)} cal` }),
                ),
                h('button', {
                    class: 'suggestion-add-btn', text: '+ Add', testid: `tracker-add-${food.key}`,
                    on: { click: () => {
                        if (nutritionAddTarget) {
                            const adds = nutritionGroupAdds[nutritionAddTarget] ?? [];
                            if (!adds.some((item) => item.key === food.key)) adds.push({ key: food.key, quantity: 1 });
                            nutritionGroupAdds[nutritionAddTarget] = adds;
                            saveNutritionGroups();
                            renderNutritionScreen();
                            return;
                        }
                        addTrackerFood(food.key);
                    } },
                }, srOnly(food.name)),
            ),
        });
    });
    ingredients.forEach(({ key, name, sample }) => {
        rows.push({
            type: 'ingredient',
            node: h('div', { class: 'suggestion-row nutrition-type-ingredient' },
                h('div', { class: 'suggestion-info' },
                    h('span', { class: 'suggestion-name' }, h('span', { text: name }), nutritionTypeBadge('ingredient')),
                ),
                h('button', {
                    class: 'suggestion-add-btn', text: '+ Add', testid: `nutrition-add-ingredient-${key}`,
                    on: {
                        click: () => {
                            const factory = /** @type {(q?: number, u?: Unit) => Ingredient} */ ((/** @type {any} */ (i))[key]);
                            const recipe = createAdhocRecipe(factory(1, pickDefaultUnit(sample)));
                            registerRecipe(recipe);
                            if (nutritionAddTarget) {
                                const adds = nutritionGroupAdds[nutritionAddTarget] ?? [];
                                adds.push({ key: `recipe:${recipe.id}`, quantity: 1 });
                                nutritionGroupAdds[nutritionAddTarget] = adds;
                                saveNutritionGroups();
                                renderNutritionScreen();
                                return;
                            }
                            addServing(recipe.id);
                            renderNutritionScreen();
                        },
                    },
                }, srOnly(name)),
            ),
        });
    });
    const visible = rows
        .filter((row) => nutritionTypeVisible(row.type))
        .sort((a, b) => ['bundle', 'recipe', 'ingredient'].indexOf(a.type) - ['bundle', 'recipe', 'ingredient'].indexOf(b.type)
            || nutritionNameCompare(a.node.textContent ?? '', b.node.textContent ?? ''));
    visible.forEach((row) => root.appendChild(row.node));
    if (!visible.length) {
        root.appendChild(h('p', { class: 'empty', text: 'No matching recipes or ingredients.' }));
    }
}

// SCREEN: ADD INGREDIENT
let adhocSearchQuery = '';
/** @type {string | null} */
let adhocSelectedKey = null;
let adhocQuantity   = 1;
let adhocUnitName   = '';
/**
 * Which screen opened the ingredient picker (Select or Nutrition) - Back/Add to list return
 * here instead of always landing on Select, so adding from Nutrition doesn't strand the user
 * somewhere they didn't ask to go.
 * @type {Screen}
 */
let adhocReturnScreen = 'select';

function resetAdhoc() {
    adhocSearchQuery = '';
    adhocSelectedKey = null;
    adhocQuantity    = 1;
    adhocUnitName    = '';
}

/**
 * @param {Ingredient} ing
 * @returns {Unit}
 */
function pickDefaultUnit(ing) {
    const productUnits = ing.products?.[0]?.nutrition && Object.keys(ing.products[0].nutrition);
    const ownUnits     = ing.nutrition && Object.keys(ing.nutrition);
    const hint = productUnits?.[0] ?? ownUnits?.[0];
    if (hint) {
        const match = Object.values(u).find(unit => unit.name === hint);
        if (match) return match;
    }
    return u.unit;
}

/** @type {{ key: string; name: string; sample: Ingredient }[] | null} */
let adhocCatalog = null;
/** @returns {{ key: string; name: string; sample: Ingredient }[]} */
function getAdhocCatalog() {
    if (adhocCatalog) return adhocCatalog;
    adhocCatalog = Object.entries(i).map(([key, factory]) => {
        const sample = (/** @type {(q?: number, u?: Unit) => Ingredient} */ (factory))();
        return { key, name: sample.name, sample };
    }).sort((a, b) => a.name.localeCompare(b.name));
    return adhocCatalog;
}

function renderAddIngredientScreen() {
    const root = screen('Add an ingredient');
    const leaveAddIngredient = () => {
        resetAdhoc();
        navigateTo(adhocReturnScreen);
    };
    prependScreenBackButton(root, leaveAddIngredient);
    root.append(
        h('p', { class: 'adhoc-sub', text: 'Pick an ingredient to add to your shopping list and nutrition totals.' }),
        ...searchField('ingredient-search', 'Search ingredients', 'Ingredient name', adhocSearchQuery, (value) => {
            adhocSearchQuery = value;
            renderAdhocList();
        }),
        h('div', { id: 'adhoc-list' }),
        h('div', { id: 'adhoc-detail', class: 'adhoc-detail' }),
    );
    renderAdhocList();
    renderAdhocDetail();
    appendScreenBackButton(root, leaveAddIngredient);
}

function renderAdhocList() {
    const root = getElement('adhoc-list');
    clear(root);

    const q   = adhocSearchQuery.toLowerCase().trim();
    const all = getAdhocCatalog();
    const matched = q ? all.filter(c => c.name.toLowerCase().includes(q)) : all;

    if (matched.length === 0) {
        root.appendChild(h('p', { class: 'empty', text: 'No matching ingredients.' }));
        return;
    }

    root.append(...matched.map(({ key, name, sample }) => h('button', {
        class: adhocSelectedKey === key ? 'adhoc-item selected' : 'adhoc-item', text: name,
        on: {
            click: () => {
                adhocSelectedKey = key;
                adhocQuantity = 1;
                adhocUnitName = pickDefaultUnit(sample).name;
                renderAdhocList();
                renderAdhocDetail();
            },
        },
    })));
}

function renderAdhocDetail() {
    const root = getElement('adhoc-detail');
    clear(root);
    if (!adhocSelectedKey) return;

    const catalogEntry = getAdhocCatalog().find(c => c.key === adhocSelectedKey);
    if (!catalogEntry) return;

    root.append(
        h('div', { class: 'adhoc-detail-label', text: `How much ${catalogEntry.name}?` }),
        h('input', {
            type: 'number', min: '0', step: '0.25', value: String(adhocQuantity), class: 'adhoc-qty',
            on: {
                input: (ev) => {
                    const v = parseFloat((/** @type {HTMLInputElement} */ (ev.target)).value);
                    adhocQuantity = isNaN(v) ? 0 : v;
                },
            },
        }),
        h('select', { class: 'adhoc-unit', on: { change: (ev) => { adhocUnitName = (/** @type {HTMLSelectElement} */ (ev.target)).value; } } },
            ...Object.values(u).map(unit => h('option', { value: unit.name, text: unit.name || '(none)', selected: unit.name === adhocUnitName }))),
        h('button', {
            class: 'adhoc-confirm', text: 'Add to list',
            on: {
                click: () => {
                    const factory  = /** @type {(q?: number, u?: Unit) => Ingredient} */ ((/** @type {any} */ (i))[/** @type {string} */ (adhocSelectedKey)]);
                    const unit     = Object.values(u).find(uu => uu.name === adhocUnitName) ?? u.unit;
                    const recipe   = createAdhocRecipe(factory(adhocQuantity, unit));
                    registerRecipe(recipe);
                    if (!selectMultiple && adhocReturnScreen === 'select') clearSelectChoices();
                    addServing(recipe.id);
                    resetAdhoc();
                    navigateTo(adhocReturnScreen);
                },
            },
        }),
    );
}

// SCREEN: COOKING
function cookingHasStarted() {
    return cookingDone.size > 0 || cookingSkipped.size > 0 || cookingTimers.size > 0 ||
        [...state.timers.keys()].some((id) => !!document.getElementById(`step-${id}`)?.closest('.cook-sections')) ||
        state.ringingAlarms.size > 0;
}

let cookingElapsedActive = false;
/** @type {(() => void)[]} */
let cookTimeUpdaters = [];

function syncCookElapsedStart() {
    const started = typeof document !== 'undefined' && cookingHasStarted();
    if (started && !cookingElapsedActive) state.cookingStartedAt = Date.now();
    cookingElapsedActive = started;
}

/** @param {number} seconds */
function formatElapsed(seconds) {
    const secs = Math.max(0, seconds);
    return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
}

/** Fit Cook-mode recipe titles synchronously, before the browser paints. */
function fitCookTitles() {
    for (const el of document.querySelectorAll('#app.cook-screen .recipe-title-row > h2')) {
        const title = /** @type {HTMLElement} */ (el);
        if (!title.clientWidth) continue;
        title.style.fontSize = '18px';
        for (let size = 18; size > 14; size -= 0.5) {
            const lineHeight = parseFloat(window.getComputedStyle(title).lineHeight);
            if (title.getBoundingClientRect().height <= lineHeight * 2 + 1) break;
            title.style.fontSize = `${size - 0.5}px`;
        }
    }
}

if (typeof window !== 'undefined') window.addEventListener('resize', fitCookTitles);

const COOK_IDLE_MS = 30 * 60 * 1000;

/** @type {[string, RegExp][]} */
const TOOL_MATCHERS = [
    ['measuring spoon', /\bmeasuring spoons?\b/i],
    ['measuring cup', /\bmeasuring cups?\b/i],
    ['cutting board', /\bcutting boards?\b/i],
    ['baking sheet', /\b(?:baking sheets?|sheet pans?)\b/i],
    ['mixing bowl', /\b(?:mixing bowls?|bowls?)\b/i],
    ['strainer', /\b(?:strainers?|colanders?|fine-mesh strainer)\b/i],
    ['blender', /\b(?:blenders?|bullet mixers?|nutribullet)\b/i],
    ['skillet', /\b(?:skillets?|frying pans?|nuwave pans?|pans?)\b/i],
    ['pot', /\b(?:saucepans?|pots?)\b/i],
    ['thermometer', /\bthermometers?\b/i],
    ['handheld electric mixer', /\bhandheld electric mixers?\b/i],
    ['rubber spatula', /\brubber spatulas?\b/i],
    ['spatula', /\bspatulas?\b/i],
    ['grater', /\bgraters?\b/i],
    ['peeler', /\bpeelers?\b/i],
    ['ladle', /\bladles?\b/i],
    ['whisk', /\bwhisks?\b/i],
    ['tongs', /\btongs\b/i],
    ['knife', /\b(?:knives|knife)\b/i],
];

/**
 * @param {string} name
 * @returns {string}
 */
export function canonicalTool(name) {
    const raw = String(name || '').trim().toLowerCase();
    for (const [tool, pattern] of TOOL_MATCHERS) {
        if (pattern.test(raw) || raw === tool) return tool;
    }
    return raw;
}

/**
 * @param {Step} step
 * @returns {string[]}
 */
export function matchStepTools(step) {
    const found = new Set();
    for (const tool of step.tools ?? []) found.add(canonicalTool(tool));
    for (const eq of step.equipment ?? []) {
        const tool = canonicalTool(eq);
        if (TOOL_MATCHERS.some(([name]) => name === tool)) found.add(tool);
    }
    let text = step.text || '';
    if (found.has('rubber spatula') || /\brubber spatulas?\b/i.test(text)) {
        text = text.replace(/\brubber spatulas?\b/gi, '');
        found.add('rubber spatula');
    }
    for (const [tool, pattern] of TOOL_MATCHERS) {
        if (pattern.test(text)) found.add(tool);
    }
    return [...found];
}

/**
 * @param {Step} step
 * @returns {boolean}
 */
function isCookStepDone(step) {
    if (cookingDone.has(step.id)) return true;
    if (typeof document === 'undefined') return false;
    const el = document.getElementById(`step-${step.id}`);
    if (!el) return true;
    return el.matches('.completed, .skipped, .ringing, .done-child');
}

/**
 * @param {Step[]} steps
 * @param {(step: Step) => boolean} [isDone]
 * @param {Iterable<string>} [washed]
 * @returns {string[]}
 */
export function safeToWashTools(steps, isDone = isCookStepDone, washed = []) {
    const washedSet = washed instanceof Set ? washed : new Set(washed);
    /** @type {Map<string, boolean>} */
    const pending = new Map();
    for (const step of steps) {
        if (step.type === 'info') continue;
        for (const tool of matchStepTools(step)) {
            pending.set(tool, (pending.get(tool) ?? false) || !isDone(step));
        }
    }
    return [...pending.entries()].filter(([tool, stillUsed]) => !stillUsed && !washedSet.has(tool)).map(([tool]) => tool);
}

/**
 * @param {number} totalSeconds
 * @returns {string}
 */
export function formatMmSs(totalSeconds) {
    const s = Math.max(0, Math.round(totalSeconds));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * @param {Step} step
 * @returns {boolean}
 */
function isCookStepBlocked(step) {
    if (typeof document === 'undefined') return false;
    return !!document.getElementById(`step-${step.id}`)?.classList.contains('step-locked');
}

/**
 * @param {Step[]} steps
 * @param {(step: Step) => boolean} [isDone]
 * @param {(step: Step) => boolean} [isBlocked]
 * @returns {{ kind: 'wash' | 'step', label: string, stepId?: number, tool?: string }[]}
 */
export function idleWaitActions(steps, isDone = isCookStepDone, isBlocked = isCookStepBlocked) {
    /** @type {{ kind: 'wash' | 'step', label: string, stepId?: number, tool?: string }[]} */
    const actions = [];
    for (const tool of safeToWashTools(steps, isDone)) {
        actions.push({ kind: 'wash', label: `Wash ${tool}`, tool });
        if (actions.length >= 3) return actions;
    }
    for (const step of steps) {
        if (step.type === 'info' || isDone(step) || isBlocked(step)) continue;
        if (!(step.prep || step.type === 'instruction' || step.type === 'cleanup')) continue;
        actions.push({ kind: 'step', label: scaledStepText(step), stepId: step.id });
        if (actions.length >= 3) break;
    }
    return actions;
}

function wakeLockSupported() {
    return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
}

function cookSessionActive() {
    return lastCookActivityAt > 0 && Date.now() - lastCookActivityAt < COOK_IDLE_MS;
}
function shouldHoldWakeLock() {
    return state.timers.size > 0 || (state.screen === 'cooking' && cookSessionActive());
}


function cookingPlanStepsFlat() {
    return [...walkSteps(state.cookingPlanSteps)];
}

function hideFinishedCookSteps() {
    for (const panel of document.querySelectorAll('#app .panel')) {
        /** @type {HTMLElement} */ (panel).hidden = panel.matches('.completed, .skipped, .done-child');
    }
    for (const { step, panel } of cookSectionEntries) {
        if ((step.periodicStir?.role === 'timer' || step.periodicStir?.role === 'done') && step.periodicStir.index > 1 && !cookingTimers.has(step.id)) {
            panel.hidden = true;
        }
        if (step.periodicStir?.role === 'stir') panel.hidden = true;
    }
    const undo = document.querySelector('[data-testid="cook-undo"]');
    if (undo) /** @type {HTMLButtonElement} */ (undo).disabled = cookingUndo.length === 0;
}

/** @param {number} id @param {CookUndoDetail | null} [detail] */
function rememberCookUndo(id, detail = null) {
    if (!cookingUndo.length) cookingUndoDetails = [];
    if (detail || !cookingUndo.includes(id)) {
        while (cookingUndoDetails.length < cookingUndo.length) cookingUndoDetails.push(null);
        cookingUndo.push(id);
        cookingUndoDetails.push(detail);
    }
}

/** @param {number} id */
function removeCookUndo(id) {
    cookingUndoDetails = cookingUndoDetails.filter((_, index) => cookingUndo[index] !== id);
    cookingUndo = cookingUndo.filter((entry) => entry !== id);
}

function undoLastCookStep() {
    const id = cookingUndo.pop();
    const detail = cookingUndoDetails.pop();
    if (id === undefined) return;
    const interval = state.timers.get(id);
    if (interval !== undefined) {
        window.clearInterval(interval);
        state.timers.delete(id);
    }
    if (state.ringingAlarms.has(id)) stopAlarm(id);
    cookingDone.delete(id);
    cookingSkipped.delete(id);
    cookingTimers.delete(id);
    if (detail?.kind === 'end' && detail.previous) {
        const previous = detail.previous;
        if (previous.status === 'paused' || (previous.status === 'running' && previous.endAt > Date.now())) {
            cookingTimers.set(id, previous);
        } else {
            for (let index = cookingUndo.length - 1; index >= 0; index--) {
                if (cookingUndo[index] !== id) continue;
                if (cookingUndoDetails[index]?.kind === 'start') {
                    cookingUndo.splice(index, 1);
                    cookingUndoDetails.splice(index, 1);
                }
                break;
            }
        }
    }
    const undone = state.cookingPlanSteps.find((step) => step.id === id);
    if (undone?.periodicStir?.role === 'timer') {
        const paired = pairedPeriodicStir(undone);
        if (paired) {
            cookingDone.delete(paired.id);
            cookingSkipped.delete(paired.id);
            removeCookUndo(paired.id);
        }
    }
    if (undone?.periodicStir?.role === 'timer') {
        const group = periodicStirGroup(undone, state.cookingPlanSteps);
        const leader = group[0];
        if (leader && leader.id === id && !cookingTimers.has(id)) {
            for (const member of group) {
                if (member === leader) continue;
                const timer = state.timers.get(member.id);
                if (timer !== undefined) {
                    window.clearInterval(timer);
                    state.timers.delete(member.id);
                }
                if (state.ringingAlarms.has(member.id)) stopAlarm(member.id);
                cookingTimers.delete(member.id);
                cookingDone.delete(member.id);
                cookingSkipped.delete(member.id);
                removeCookUndo(member.id);
                undoDependentCleanup(member.id);
            }
        }
    }
    if (detail?.kind === 'feedback') {
        const all = readCookFeedback();
        if (detail.previous) all[detail.key] = detail.previous;
        else delete all[detail.key];
        storageSet('recipe-cook-feedback', JSON.stringify(all));
        partialCookFeedback.delete(id);
    }
    for (const step of state.cookingPlanSteps) {
        if (step.children?.some((child) => child.id === id)) cookingDone.delete(step.id);
    }
    undoDependentCleanup(id);
    releaseWakeLockIfIdle();
    saveAppState();
    renderCookingScreen();
}

/** @param {number} id */
function undoDependentCleanup(id) {
    const steps = state.cookingPlanSteps;
    const removed = new Set([id]);
    for (const step of steps) {
        if (step.children?.some((child) => child.id === id)) removed.add(step.id);
    }
    let changed = true;
    while (changed) {
        changed = false;
        for (const step of steps) {
            if (removed.has(step.id)) continue;
            const dependencies = [...(step.waitForIds ?? []), ...(step.startWhenIds ?? [])];
            if (!dependencies.some((dependency) => removed.has(dependency))) continue;
            if (isCookCleanup(step)) {
                cookingDone.delete(step.id);
                cookingSkipped.delete(step.id);
                cookingTimers.delete(step.id);
                removeCookUndo(step.id);
                removed.add(step.id);
                changed = true;
            }
        }
    }
}

function refreshCookChrome() {
    if (typeof document === 'undefined' || state.screen !== 'cooking') return;
    hideFinishedCookSteps();
    syncCookScaleControls();
    syncCookElapsedStart();
    const started = cookingElapsedActive;
    cookTimeUpdaters.forEach((update) => update());
    for (const note of document.querySelectorAll('#app.cook-screen .info-step')) {
        /** @type {HTMLElement} */ (note).hidden = started;
    }
    arrangeCookSections();
}

/**
 * True once this recipe has a completed, skipped, or running cook step or timer.
 * @param {string} recipeId
 * @returns {boolean}
 */
function recipeHasCookProgress(recipeId) {
    for (const step of walkSteps(state.cookingPlanSteps)) {
        if (step.recipeId !== recipeId) continue;
        if (cookingDone.has(step.id) || cookingSkipped.has(step.id)) return true;
        if (cookingTimers.has(step.id) || state.timers.has(step.id) || state.ringingAlarms.has(step.id)) return true;
    }
    return false;
}

/**
 * Interactive scaler before cooking starts; a quiet ×N badge after that when scaled.
 * @param {Recipe} recipe
 * @returns {HTMLElement | null}
 */
function cookScaleControls(recipe) {
    if (!recipe.scalable) return null;
    const servings = getCookServings(recipe.id);
    if (recipeHasCookProgress(recipe.id)) {
        if (servings <= 1 && !(servings === 1 && recipeDefaultScale(recipe) > 1)) return null;
        return h('span', {
            class: 'cook-scale-badge',
            text: `×${servings}`,
            testid: `cook-servings-${recipe.id}`,
        });
    }
    const allowed = recipeAllowedScales(recipe);
    const removeCookRecipe = isLowestScale(recipe, servings);
    const minus = removeCookRecipe
        ? nutritionTrashControl(recipe.name, () => {
            setCookScale(recipe.id, 0);
            saveAppState();
            if (getSelectedRecipes().length) renderCookingScreen();
            else navigateTo('select');
        }, `cook-remove-${recipe.id}`)
        : h('button', {
            class: 'nutrition-serving-btn', text: '−', testid: `cook-remove-${recipe.id}`,
            on: { click: () => {
                lockPreparedChoice(recipe.id);
                removeServing(recipe.id);
                if (getServings(recipe.id)) renderCookingScreen();
                else navigateTo('select');
            } },
        }, srOnly(`Remove one serving of ${recipe.name}`));
    const plus = h('button', {
        class: 'nutrition-serving-btn', text: '+', testid: `cook-add-${recipe.id}`,
        on: { click: () => {
            if (plus.getAttribute('aria-disabled') === 'true') return;
            lockPreparedChoice(recipe.id);
            addServing(recipe.id);
            renderCookingScreen();
        } },
    }, srOnly(`Add one serving of ${recipe.name}`));
    setStepperDisabled(plus, allowed.length > 0 && servings >= allowed[allowed.length - 1]);
    return h('div', { class: 'nutrition-serving-controls' },
        minus,
        h('span', { class: 'nutrition-serving-count', text: `×${servings}`, testid: `cook-servings-${recipe.id}` }),
        plus,
    );
}

function syncCookScaleControls() {
    for (const row of document.querySelectorAll('.recipe-title-row[data-recipe-id]')) {
        const recipeId = row.getAttribute('data-recipe-id');
        const recipe = recipeId ? state.recipes.get(recipeId) : undefined;
        if (!recipe?.scalable) continue;
        const started = recipeHasCookProgress(recipe.id);
        const servings = getCookServings(recipe.id);
        const stepper = row.querySelector('.nutrition-serving-controls');
        const badge = row.querySelector('.cook-scale-badge');
        const stepperOk = !started && stepper && stepper.querySelector('.nutrition-serving-count')?.textContent === `×${servings}`;
        const showStatic = servings > 1 || (servings === 1 && recipeDefaultScale(recipe) > 1);
        const badgeOk = started && (!showStatic ? !stepper && !badge : badge?.textContent === `×${servings}` && !stepper);
        if (stepperOk || badgeOk) continue;
        stepper?.remove();
        badge?.remove();
        row.querySelector('.cook-scale-space')?.remove();
        row.appendChild(cookScaleControls(recipe) ?? h('span', { class: 'cook-scale-space' }));
    }
}

/** @type {{ step: Step, panel: HTMLElement }[]} */
let cookSectionEntries = [];
/** @type {Map<string, { section: HTMLElement, empty: HTMLElement, groups: Map<string, HTMLElement> }>} */
let cookSections = new Map();

const cookSectionExpanded = { future: false, completed: false };

/** @param {'future' | 'completed'} key @param {HTMLElement} section */
function syncCookSectionExpanded(key, section) {
    const expanded = cookSectionExpanded[key];
    section.classList.toggle('is-collapsed', !expanded);
    section.querySelector('.cook-section-toggle')?.setAttribute('aria-expanded', String(expanded));
}

/** @param {'future' | 'completed'} key @param {string} title */
function cookSectionToggle(key, title) {
    const button = h('button', { class: 'cook-section-toggle', testid: `cook-toggle-${key}`, attrs: {
        'aria-expanded': String(cookSectionExpanded[key]), 'aria-controls': `cook-section-${key}`,
    } }, h('span', { class: 'cook-section-count', text: `${title} (0)` }), h('span', { class: 'cook-section-caret', attrs: { 'aria-hidden': 'true' } }));
    button.addEventListener('click', () => {
        cookSectionExpanded[key] = !cookSectionExpanded[key];
        const section = button.closest('.cook-section');
        if (section) syncCookSectionExpanded(key, /** @type {HTMLElement} */ (section));
        saveAppState();
    });
    return h('h2', {}, button);
}

/** @param {HTMLElement} root @param {Recipe[]} recipes */
function createCookSections(root, recipes) {
    cookSections = new Map();
    const wrapper = h('div', { class: 'cook-sections', testid: 'cook-sections' });
    for (const [key, title, emptyText] of [
        ['next', 'Next steps', 'No steps available right now.'],
        ['timers', 'Timers', 'No active timers.'],
        ['future', 'Future steps', 'No future steps.'],
        ['completed', 'Completed', 'No completed steps.'],
    ]) {
        const empty = h('p', { class: 'cook-section-empty', text: emptyText });
        const collapsible = key === 'future' || key === 'completed';
        const section = h('section', { class: `cook-section cook-section-${key}${collapsible ? ' cook-collapsible' : ''}`, id: `cook-section-${key}`, testid: `cook-section-${key}`, attrs: { 'aria-label': title } },
            collapsible ? cookSectionToggle(/** @type {'future' | 'completed'} */ (key), title) : h('h2', { text: title }));
        if (collapsible) syncCookSectionExpanded(/** @type {'future' | 'completed'} */ (key), section);
        if (key === 'timers') section.appendChild(h('p', { class: 'cook-timers-hint', testid: 'cook-timers-hint', text: 'Tap a timer 3× to skip' }));
        section.appendChild(empty);
        /** @type {Map<string, HTMLElement>} */
        const groups = new Map();
        for (const id of [...recipes.map((r) => r.id), '']) {
            const recipe = recipes.find((r) => r.id === id);
            const group = h('div', { class: 'cook-section-group' });
            if (recipe && recipes.length > 1) group.appendChild(h('h3', { class: 'cook-section-recipe', text: recipe.name }));
            groups.set(id, group);
            section.appendChild(group);
        }
        if (collapsible) {
            for (const type of ['click', 'keydown']) {
                section.addEventListener(type, (ev) => {
                    const event = /** @type {KeyboardEvent} */ (ev);
                    if (/** @type {Element | null} */ (event.target)?.closest?.('.cook-section-toggle')) return;
                    if (type === 'click' || event.key === 'Enter' || event.key === ' ') {
                        ev.preventDefault();
                        ev.stopPropagation();
                    }
                }, true);
            }
        }
        cookSections.set(key, { section, empty, groups });
        wrapper.appendChild(section);
    }
    root.appendChild(wrapper);
    arrangeCookSections();
}

function arrangeCookSections() {
    if (!document.querySelector('.cook-sections')) return;
    /** @type {Map<HTMLElement, HTMLElement[]>} */
    const desired = new Map();
    for (const { groups } of cookSections.values()) {
        for (const group of groups.values()) {
            desired.set(group, [...group.querySelectorAll('.cook-section-recipe')].map((e) => /** @type {HTMLElement} */ (e)));
        }
    }
    for (const { step, panel } of cookSectionEntries) {
        let key = 'next';
        if (panel.matches('.timer, .ringing')) key = 'timers';
        else if (!panel.matches('.completed, .skipped')) {
            /** @param {number[] | undefined} ids @param {string} selector */
            const blocked = (ids, selector) => (ids ?? []).some((id) => {
                const dep = document.getElementById(`step-${id}`);
                return dep && !dep.matches(selector);
            });
            if (blocked(step.waitForIds, '.completed, .skipped, .ringing') ||
                blocked(step.startWhenIds, '.timer, .ringing, .completed, .skipped, .done-child')) key = 'future';
            else if (panel.classList.contains('step-locked')) {
                panel.classList.remove('step-locked');
                [...panel.children].find((child) => child.classList.contains('waiting-pill'))?.remove();
            }
        }
        const { groups } = /** @type {{ groups: Map<string, HTMLElement> }} */ (cookSections.get(key));
        const group = /** @type {HTMLElement} */ (groups.get(step.recipeId ?? '') ?? groups.get(''));
        /** @type {HTMLElement[]} */ (desired.get(group)).push(panel);
        const future = key === 'future';
        if (future) panel.setAttribute('aria-disabled', 'true');
        else panel.removeAttribute('aria-disabled');
        for (const control of panel.querySelectorAll('button, a, input, select, textarea')) {
            if (future) control.setAttribute('tabindex', '-1');
            else if (control.getAttribute('tabindex') === '-1') control.removeAttribute('tabindex');
        }
    }
    for (const { empty, groups } of cookSections.values()) {
        let count = 0;
        for (const group of groups.values()) {
            const nodes = /** @type {HTMLElement[]} */ (desired.get(group));
            nodes.forEach((node, index) => {
                if (group.children[index] !== node) group.insertBefore(node, group.children[index] ?? null);
            });
            const visible = nodes.filter((node) => !node.classList.contains('cook-section-recipe') && !node.hidden).length;
            group.hidden = !visible;
            count += visible;
        }
        empty.hidden = count !== 0;
    }
    const futureSection = /** @type {{ section: HTMLElement }} */ (cookSections.get('future')).section;
    const futureCount = [...futureSection.querySelectorAll('.panel[id^="step-"]')]
        .filter((panel) => !panel.classList.contains('container-step') && !/** @type {HTMLElement} */ (panel).hidden).length;
    const completed = [];
    for (const { step } of cookSectionEntries) {
        for (const child of walkSteps([step])) {
            const panel = document.getElementById(`step-${child.id}`);
            if (!panel || child.children?.length || !panel.matches('.completed, .skipped, .done-child')) continue;
            const text = panel.textContent || scaledStepText(child);
            completed.push({ id: child.id, recipeId: child.recipeId ?? step.recipeId ?? '',
                text: /^[✓⏭]/.test(text) ? text : `${panel.classList.contains('skipped') ? '⏭' : '✓'} ${text}` });
        }
    }
    const completedSection = /** @type {{ section: HTMLElement, empty: HTMLElement, groups: Map<string, HTMLElement> }} */ (cookSections.get('completed'));
    const signature = JSON.stringify(completed);
    if (completedSection.section.getAttribute('data-completed') !== signature) {
        completedSection.section.setAttribute('data-completed', signature);
        for (const [id, group] of completedSection.groups) {
            const items = completed.filter((item) => (completedSection.groups.has(item.recipeId) ? item.recipeId : '') === id);
            group.replaceChildren(
                ...[...group.children].filter((child) => child.classList.contains('cook-section-recipe')),
                ...items.map((item) => h('div', { class: 'panel cook-completed-step', text: item.text,
                    attrs: { 'aria-readonly': 'true', 'data-completed-step': String(item.id) } })));
            group.hidden = items.length === 0;
        }
        completedSection.empty.hidden = completed.length !== 0;
    }
    for (const [key, text] of [['future', `Future steps (${futureCount})`], ['completed', `Completed (${completed.length})`]]) {
        const label = cookSections.get(key)?.section.querySelector('.cook-section-count');
        if (label && label.textContent !== text) label.textContent = text;
    }
    const next = /** @type {{ section: HTMLElement, empty: HTMLElement }} */ (cookSections.get('next'));
    const done = cookSectionEntries.every(({ panel }) => panel.matches('.completed, .skipped'));
    next.section.classList.toggle('cook-all-done', done);
    const timers = /** @type {{ empty: HTMLElement }} */ (cookSections.get('timers')).empty;
    next.empty.textContent = done ? 'All done' : timers.hidden ? 'Waiting on timer' : 'No steps available right now.';
}

/**
 * @param {HTMLElement} panel
 * @param {Step} step
 */
function fillStepBody(panel, step) {
    panel.textContent = scaledStepText(step);
    if (step.periodicStir?.role === 'timer' && step.periodicStir.index === 1) {
        panel.textContent = step.periodicStir.label;
    }
    if (step.type === 'timer' && step.durationSeconds) {
        const secs = step.periodicStir?.role === 'timer' && step.periodicStir.index === 1
            ? step.periodicStir.totalSeconds : step.durationSeconds;
        const hrs  = Math.floor(secs / 3600);
        const mins = Math.floor((secs % 3600) / 60);
        const rest = secs % 60;
        const parts = [];
        if (hrs) parts.push(`${hrs}h`);
        if (mins) parts.push(`${mins}m`);
        if (rest || parts.length === 0) parts.push(`${rest}s`);
        panel.appendChild(h('span', { class: 'timer-duration-badge', text: parts.join(' ') }));
    }
}

function renderCookingScreen() {
    // Reattach active countdowns and alarms to the newly rendered panels.
    for (const step of walkSteps(state.cookingPlanSteps)) {
        const interval = state.timers.get(step.id);
        if (interval !== undefined && cookingTimers.has(step.id)) {
            window.clearInterval(interval);
            state.timers.delete(step.id);
        }
    }
    const root = screen('Cooking');
    root.classList.add('cook-screen');
    if (state.cookingStartedAt === null) state.cookingStartedAt = Date.now();

    const selected = getSelectedRecipes().filter(r => !r.adhoc);
    const topBar = h('div', { class: 'cook-top-bar', testid: 'cook-top-bar' },
        screenBackButton(() => goBack(), 'back-top', 'back-top'),
        h('div', { class: 'cook-top-actions' },
            h('button', {
                class: 'cook-undo', text: 'Undo', testid: 'cook-undo',
                attrs: cookingUndo.length ? {} : { disabled: '' },
                on: { click: undoLastCookStep },
            }),
            createCookMoreMenu(selected),
        ),
    );
    root.querySelector('h1')?.remove();
    root.appendChild(topBar);
    root.appendChild(volumeEquivalentToggle());

    state.cookingPlanSteps = buildCookingPlan(selected);
    beginCookWakeSession();

    /** @type {string | undefined} */
    let lastRecipeId;
    /** @type {(() => void)[]} */
    const badgeUpdaters = [];
    cookSections = new Map();
    cookSectionEntries = [];

    for (let idx = 0; idx < state.cookingPlanSteps.length; idx++) {
        const step = state.cookingPlanSteps[idx];
        if (step.recipeId && step.recipeId !== lastRecipeId) {
            lastRecipeId = step.recipeId;
            const recipe = state.recipes.get(step.recipeId);
            if (recipe) {
                const badge = h('span', { class: 'cook-time-badge' });

                const updateBadge = () => {
                    const minutes = recipe.estimatedMinutes ?? Math.ceil(recipeCookSeconds(recipe) / 60);
                    let text = `~${minutes} min`;
                    if (cookingElapsedActive) {
                        const start = /** @type {number} */ (state.cookingStartedAt);
                        const secs = Math.floor((Date.now() - start) / 1000);
                        text += ` · ${formatElapsed(secs)} in · done ~${timerClock(start + minutes * 60000)}`;
                    }
                    if (badge.textContent !== text) badge.textContent = text;
                };
                updateBadge();
                badgeUpdaters.push(updateBadge);

                root.appendChild(h('div', { class: 'recipe-title-row', attrs: { 'data-recipe-id': recipe.id } },
                    h('h2', { text: recipe.name, title: recipe.name }),
                    cookScaleControls(recipe)));
                root.appendChild(badge);
            }
        }

        if (step.type === 'info') {
            /** @type {Step[]} */
            const group = [step];
            while (
                idx + 1 < state.cookingPlanSteps.length &&
                state.cookingPlanSteps[idx + 1].type === 'info' &&
                state.cookingPlanSteps[idx + 1].recipeId === step.recipeId
            ) {
                idx++;
                group.push(state.cookingPlanSteps[idx]);
            }
            root.appendChild(notesBox('info', group));
            const recipeForChecks = step.recipeId ? state.recipes.get(step.recipeId) : undefined;
            const checks = recipeForChecks ? preparedComponentChecks(recipeForChecks, () => renderCookingScreen()) : null;
            if (checks) root.appendChild(checks);
            const milkSwap = recipeForChecks ? milkSwapCheck(recipeForChecks, () => renderCookingScreen()) : null;
            if (milkSwap) root.appendChild(milkSwap);
            continue;
        }

        const panel = renderStep(step);
        if (step.periodicStir?.role === 'stir') panel.hidden = true;
        root.appendChild(panel);
        cookSectionEntries.push({ step, panel });
    }
    addCookFeedbackNotes(root);
    createCookSections(root, selected);

    if (state.cookingElapsedInterval !== null) window.clearInterval(state.cookingElapsedInterval);
    state.cookingElapsedInterval = window.setInterval(() => {
        refreshCookChrome();
        if (!document.querySelector('#app .panel:not(.completed):not(.skipped):not(.done-child)')) {
            window.clearInterval(state.cookingElapsedInterval ?? undefined);
            state.cookingElapsedInterval = null;
            return;
        }
        badgeUpdaters.forEach(update => update());
    }, 1000);

    restoreCookingProgress();
    restoreCookingTimers();
    cookTimeUpdaters = badgeUpdaters;
    refreshCookChrome();
    fitCookTitles();
    root.appendChild(h('div', { class: 'cook-bottom-bar', testid: 'cook-bottom-bar' },
        screenBackButton(() => goBack(), 'back-bottom'),
        ...selected.map((recipe) => h('button', {
            class: 'cook-log-btn', testid: `log-recipe-${recipe.id}`, text: 'Log this recipe',
            on: { click: (ev) => { ev.stopPropagation(); logRecipeToTracker(recipe.id); } },
        })),
    ));
}

/**
 * A collapsed "Notes" box. Native <details> opens and closes it; CSS swaps the caret.
 * Info notes are a panel with one line per step plus recipe links; prep notes are a
 * lighter box. `inline` puts a single step's text straight into the body.
 * @param {'info' | 'prep'} kind
 * @param {Step[]} steps
 * @returns {HTMLDetailsElement}
 */
function notesBox(kind, steps, inline = false) {
    const prefix = kind === 'info' ? 'info-step' : 'prep-info';
    const body = h('div', { class: `${prefix}-body` });
    steps.forEach(step => {
        const line = inline ? body : body.appendChild(h('div', { class: kind === 'info' ? 'info-step-note' : 'prep-info-line' }));
        line.append(scaledStepText(step));
        if (kind === 'info' && step.linkRecipeId) {
            line.appendChild(h('a', {
                class: 'info-step-link', href: getRecipeURL(step.linkRecipeId),
                text: `→ ${state.recipes.get(step.linkRecipeId)?.name ?? 'Open recipe'}`,
            }));
        }
    });

    return h('details', { class: kind === 'info' ? 'panel info-step' : 'prep-info-note' },
        h('summary', { class: `${prefix}-header` },
            h('span', { class: `${prefix}-caret` }),
            kind === 'info' ? h('span', { class: 'info-step-label', text: 'Notes' }) : ' Notes'),
        body,
    );
}

// STEP LOCKING
/** @returns {Record<string, CookFeedback>} */
function readCookFeedback() {
    try {
        const data = JSON.parse(storageGet('recipe-cook-feedback') || '{}');
        return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch {
        return {};
    }
}

/** @param {Step} step */
function cookFeedbackKey(step) {
    const id = step.recipeId ?? '';
    return `${id}:${getCookServings(id) || 1}${step.feedbackIndex ? `:check-${step.feedbackIndex}` : ''}`;
}

/** @param {unknown} value @returns {value is CookFeedback} */
function validCookFeedback(value) {
    if (!value || typeof value !== 'object') return false;
    const v = /** @type {CookFeedback} */ (value);
    return Array.isArray(v.answers) && v.answers.length > 0 &&
        v.answers.every((a) => a && typeof a.id === 'string' && typeof a.answer === 'string' && typeof a.summary === 'string') &&
        typeof v.date === 'string';
}

/** @param {CookFeedback} feedback */
function cookFeedbackSummary(feedback) {
    return feedback.answers.map((a) => a.summary).join(', ');
}

/** @type {Map<number, Record<string, string>>} */
const partialCookFeedback = new Map();

/** @param {HTMLElement} panel @param {Step} step @param {() => void} [onDone] */
function renderCookFeedback(panel, step, onDone) {
    panel.textContent = '';
    panel.classList.add('cook-feedback');
    const partial = partialCookFeedback.get(step.id) ?? {};
    partialCookFeedback.set(step.id, partial);
    const questions = step.estimateQuestions ?? [];
    panel.appendChild(h('div', { class: 'cook-feedback-title', text: step.text }));
    for (const question of questions) {
        const row = h('div', { class: 'cook-feedback-options', attrs: { role: 'group', 'aria-label': question.question } });
        for (const option of question.options) {
            const button = h('button', { class: 'cook-feedback-option', text: option,
                attrs: { type: 'button', 'aria-pressed': String(partial[question.id] === option) } });
            button.addEventListener('click', (ev) => {
                ev.stopPropagation();
                if (panel.matches('.step-locked, .completed') || panel.closest('.cook-section-future')) return;
                partial[question.id] = option;
                for (const b of row.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === button));
                if (!questions.every((q) => partial[q.id])) return;
                const key = cookFeedbackKey(step);
                const all = readCookFeedback();
                const previous = validCookFeedback(all[key]) ? all[key] : null;
                const answers = questions.map((q) => {
                    const answer = partial[q.id];
                    const name = q.name.toLowerCase();
                    const summary = q.kind === 'timer' ? answer.toLowerCase()
                        : answer === 'None' ? `no leftover ${name}` : `${answer.toLowerCase()} of leftover ${name}`;
                    return { id: q.id, answer, summary };
                });
                const feedback = { answers, date: new Date().toISOString() };
                all[key] = feedback;
                storageSet('recipe-cook-feedback', JSON.stringify(all));
                partialCookFeedback.delete(step.id);
                panel.classList.add('completed', 'done-child');
                panel.textContent = `✓ Check: ${cookFeedbackSummary(feedback)}`;
                cookingDone.add(step.id);
                rememberCookUndo(step.id, { kind: 'feedback', key, previous });
                saveAppState();
                refreshCookChrome();
                onDone?.();
            });
            row.appendChild(button);
        }
        panel.appendChild(h('div', { class: 'cook-feedback-group' }, h('div', { text: question.question }), row));
    }
}

/** @param {HTMLElement} root */
function addCookFeedbackNotes(root) {
    const seen = new Set();
    for (const step of state.cookingPlanSteps) {
        if (step.type !== 'feedback' || !step.recipeId || seen.has(step.recipeId)) continue;
        seen.add(step.recipeId);
        const feedback = readCookFeedback()[cookFeedbackKey(step)];
        if (!validCookFeedback(feedback)) continue;
        const title = [...root.querySelectorAll('.recipe-title-row')].find((e) => e.getAttribute('data-recipe-id') === step.recipeId);
        if (!title) continue;
        /** @type {Element | null} */
        let sibling = title.nextElementSibling;
        /** @type {HTMLElement | null} */
        let notes = null;
        while (sibling && !sibling.matches('.recipe-title-row, .cook-sections')) {
            if (sibling.matches('.info-step')) { notes = /** @type {HTMLElement} */ (sibling); break; }
            sibling = sibling.nextElementSibling;
        }
        if (!notes) {
            const newNotes = h('details', { class: 'panel info-step' },
                h('summary', { class: 'info-step-header' }, h('span', { class: 'info-step-caret' }), h('span', { class: 'info-step-label', text: 'Notes' })));
            notes = newNotes;
            title.nextElementSibling?.after(newNotes);
        }
        const date = new Date(feedback.date);
        const label = `Last time: ${cookFeedbackSummary(feedback)}`;
        notes.querySelector('summary')?.appendChild(h('span', { class: 'cook-feedback-last', testid: 'cook-feedback-last',
            text: label, attrs: { title: Number.isNaN(date.getTime()) ? label : `${label} (${date.toLocaleDateString()})` } }));
    }
}

/**
 * @param {HTMLElement} panel
 * @param {Step} step
 */
function applyLock(panel, step) {
    const waitForIds = step.waitForIds;
    const startWhenIds = step.startWhenIds;
    if ((!waitForIds || waitForIds.length === 0) && (!startWhenIds || startWhenIds.length === 0)) return;

    const appEl = document.getElementById('app');
    if (!appEl) return;

    /**
     * @param {number} id
     * @param {string} selector
     * @returns {boolean}
     */
    const stepMatches = (id, selector) => {
        const el = document.getElementById(`step-${id}`);
        return !el || el.matches(selector);
    };
    /** @param {number} id */
    const isStarted  = (id) => stepMatches(id, '.timer, .ringing, .completed, .skipped, .done-child');
    /** @param {number} id */
    const isFinished = (id) => stepMatches(id, '.completed, .skipped, .ringing');

    const isUnlocked = () =>
        (!waitForIds || waitForIds.length === 0 || waitForIds.every(isFinished)) &&
        (!startWhenIds || startWhenIds.length === 0 || startWhenIds.every(isStarted));

    panel.classList.add('step-locked');
    const pill = panel.appendChild(h('div', { class: 'waiting-pill', text: '⏳ waiting…' }));

    const unlock = () => {
        if (!isUnlocked()) return;
        observer.disconnect();
        panel.classList.remove('step-locked');
        pill.remove();
        panel.classList.add('step-unlocked');
        setTimeout(() => panel.classList.remove('step-unlocked'), 800);
    };

    const observer = new MutationObserver(unlock);
    observer.observe(appEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    setTimeout(unlock, 0);
}

// STEP RENDERING
/** @param {Step} step */
function scaledStepText(step) {
    let text = baseScaledStepText(step);
    const recipe = step.recipeId ? state.recipes.get(step.recipeId) : undefined;
    const servings = step.recipeId ? getCookServings(step.recipeId) : 1;
    for (const ing of step.ingredients ?? []) {
        if (!ing.estimate) continue;
        const displayed = recipe && !recipeHasExplicitScales(recipe) && servings > 1
            ? formatIngredientDisplay(/** @type {Ingredient} */ ({ ...ing, quantity: ing.quantity * servings }))
            : formatIngredientDisplay(ing);
        text = text.replace(displayed, `~${displayed}`);
    }
    if (step.estimate) text += ' (est.)';
    return text;
}

/** @param {Step} step @returns {string} */
function baseScaledStepText(step) {
    const recipe = step.recipeId ? state.recipes.get(step.recipeId) : undefined;
    const servings = step.recipeId ? getCookServings(step.recipeId) : 1;
    const scale = recipe && recipeHasExplicitScales(recipe) ? 1 : servings;
    if (!step.ingredients?.length) return step.text;
    let text = step.text;
    for (const ing of step.ingredients) {
        const from = formatIngredient(ing);
        const shown = scale > 1
            ? formatIngredientDisplay(/** @type {Ingredient} */ ({ ...ing, quantity: (ing.quantity ?? 0) * scale }))
            : formatIngredientDisplay(ing);
        if (from && from !== shown) text = text.split(from).join(shown);
    }
    return text;
}

function restoreCookingProgress() {
    const steps = new Map(cookingPlanStepsFlat().map((step) => [step.id, step]));
    for (const step of steps.values()) {
        if (step.periodicStir?.role === 'timer' && cookingDone.has(step.id)) finishPairedPeriodicStir(step);
    }
    for (const id of cookingDone) {
        const panel = document.getElementById(`step-${id}`);
        const step = steps.get(id);
        if (!panel || !step) continue;
        panel.classList.remove('step-locked');
        if (step.type === 'timer' || step.type === 'gate') {
            panel.classList.add(cookingSkipped.has(id) ? 'skipped' : 'completed');
            panel.textContent = cookingSkipped.has(id)
                ? `⏭ ${scaledStepText(step)} - skipped`
                : `✓ ${scaledStepText(step)} - completed`;
        } else if (step.children?.length) {
            panel.classList.add('completed');
        } else if (step.type === 'feedback') {
            panel.classList.add('completed', 'done-child');
            const feedback = readCookFeedback()[cookFeedbackKey(step)];
            panel.textContent = validCookFeedback(feedback) ? `✓ Check: ${cookFeedbackSummary(feedback)}` : '✓ Check completed';
        } else {
            panel.classList.add('completed', 'done-child');
        }
    }
}

function restoreCookingTimers() {
    const steps = new Map(cookingPlanStepsFlat().map((step) => [step.id, step]));
    const now = Date.now();
    for (const [id, record] of cookingTimers) {
        if (cookingDone.has(id) || state.timers.has(id)) continue;
        const panel = document.getElementById(`step-${id}`);
        const step = steps.get(id);
        if (!panel || !step) continue;
        const onDone = cookStepCallbacks.get(id);
        if (record.status !== 'completed') {
            panel.classList.remove('step-locked');
            panel.querySelector(':scope > .waiting-pill')?.remove();
        }
        const alarm = activeAlarms.get(id);
        if (alarm && alarm.panel !== panel) {
            alarm.panel.classList.remove('ringing');
            const oldPanel = alarm.panel;
            panel.classList.add('ringing');
            panel.classList.remove('step-locked');
            panel.replaceChildren(...oldPanel.childNodes);
            alarm.panel = panel;
            alarm.onAcknowledge = alarm.gateRetry
                ? () => renderGateQuestion(step, panel, onDone)
                : () => completeTimer(step, panel, onDone, alarm.dueAt);
            continue;
        }
        const restored = cookingTimerRestore(record, now);
        if (restored.action === 'complete') {
            completeTimer(step, panel, onDone, restored.dueAt);
            continue;
        }
        if (restored.action === 'paused') {
            showPausedTimer(step, panel, restored.remainingMs);
            continue;
        }
        if (restored.action === 'resume') {
            resumeCountdown(step, panel, restored.endAt, restored.gateRetry, onDone);
        }
    }
}

/**
 * @param {Step} step
 * @param {HTMLElement} panel
 * @param {number} remainingMs
 */
function showPausedTimer(step, panel, remainingMs) {
    const remaining = Math.max(0, Math.round(remainingMs / 1000));
    panel.classList.add('timer');
    const startedAt = timerStartTime(step, Date.now() + remainingMs);
    const card = renderTimerCard(panel, startedAt, null, `${scaledStepText(step)} - paused - tap to resume`);
    card.left.textContent = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;
    refreshCookChrome();
}

/**
 * @param {Step} step
 * @param {() => void} [onDone]
 * @returns {HTMLElement}
 */

/** @type {Map<number, () => void>} */
const cookStepCallbacks = new Map();

/** @param {Step} step @param {() => void} [onDone] @returns {HTMLElement} */
function renderStep(step, onDone) {
    const panel = h('div', { class: 'panel', id: `step-${step.id}` });
    if (onDone) cookStepCallbacks.set(step.id, onDone);
    else cookStepCallbacks.delete(step.id);

    if (step.children && step.children.length > 0) {
        panel.classList.add('container-step');
        const childWrap = h('div', { class: 'container-children' });
        panel.append(h('div', { class: 'container-header', text: scaledStepText(step) }), childWrap);

        const checkDone = () => {
            // A child is "done" when it's been tapped (done-child) or, for a timer/gate
            // child, when its countdown finished (completed/skipped/ringing) - those
            // panels stay in the DOM but must still release the container.
            const remaining = childWrap.querySelectorAll(
                '.panel:not(.done-child):not(.completed):not(.skipped):not(.ringing)'
            ).length;
            if (remaining === 0) {
                panel.classList.add('completed');
                cookingDone.add(step.id);
                saveAppState();
                refreshCookChrome();
                onDone?.();
            } else panel.classList.remove('completed');
        };

        step.children.forEach((child) => {
            if (step.waitForIds && !child.waitForIds) child.waitForIds = step.waitForIds;
            if (step.startWhenIds && !child.startWhenIds) child.startWhenIds = step.startWhenIds;
            childWrap.appendChild(renderStep(child, checkDone));
        });

        applyLock(panel, step);
        return panel;
    }

    fillStepBody(panel, step);

    if (step.type === 'timer') {
        onTimerTaps(panel, step, () => startTimer(step, panel, onDone), () => skipTimer(step, panel, onDone));
        applyLock(panel, step);
        return panel;
    }

    if (step.type === 'gate') {
        onTimerTaps(panel, step, () => {
            const saved = cookingTimers.get(step.id);
            if (saved?.status === 'paused' && saved.remainingMs > 0) {
                resumeCountdown(step, panel, Date.now() + saved.remainingMs, true, onDone);
            }
        }, () => skipGateRetryTimer(step, panel, onDone));
        applyLock(panel, step);
        renderGateQuestion(step, panel, onDone);
        return panel;
    }

    if (step.type === 'feedback') {
        renderCookFeedback(panel, step, onDone);
        applyLock(panel, step);
        return panel;
    }

    if (step.type === 'info') {
        const box = notesBox('info', [step], true);
        box.id = panel.id;
        return box;
    }

    panel.addEventListener('click', () => {
        if (step.recipeId) lockPreparedChoice(step.recipeId);
        if (panel.classList.contains('step-locked')) return;
        if (panel.classList.contains('completed')) {
            panel.classList.remove('completed', 'done-child');
            cookingDone.delete(step.id);
            removeCookUndo(step.id);
            const parent = panel.closest('.container-step');
            if (parent) {
                parent.classList.remove('completed');
                const parentId = Number(parent.id.replace('step-', ''));
                if (parentId) cookingDone.delete(parentId);
            }
            undoDependentCleanup(step.id);
            saveAppState();
            renderCookingScreen();
            return;
        }
        panel.classList.add('completed', 'done-child');
        cookingDone.add(step.id);
        rememberCookUndo(step.id);
        saveAppState();
        refreshCookChrome();
        onDone?.();
    });

    applyLock(panel, step);
    return panel;
}

/**
 * `dueAt` - the timer's original deadline, if this completion followed a countdown (omitted
 * for a gate's immediate "Yes", which never ran one) - lets the card show not just when it
 * was acknowledged but how late that was, mirroring the overdue readout shown while ringing.
 * @param {Step} step
 * @param {HTMLElement} panel
 * @param {() => void} [onDone]
 * @param {number} [dueAt]
 */
function completeTimer(step, panel, onDone, dueAt) {
    const previous = cookingTimers.get(step.id);
    panel.classList.remove('timer');
    panel.classList.add('completed');
    const completedAtMs = Date.now();
    const completedAt   = formatClockTime(completedAtMs);
    const runCount = state.gateRunCounts.get(step.id) ?? 0;
    const checkedSuffix = runCount > 0 ? ` (checked ${runCount}×)` : '';
    const overdueSuffix = dueAt !== undefined
        ? ` (up at ${formatClockTime(dueAt)} - overdue by ${formatOverdueDuration(Math.max(0, Math.round((completedAtMs - dueAt) / 1000)))})`
        : '';
    panel.textContent = `✓ ${scaledStepText(step)} - completed at ${completedAt}${overdueSuffix}${checkedSuffix}`;
    cookingDone.add(step.id);
    if ((step.type === 'timer' || step.type === 'gate') && !panel.classList.contains('sound-check-btn')) {
        if (previous?.status !== 'completed') rememberCookUndo(step.id, { kind: 'end', previous });
    } else if (!panel.classList.contains('sound-check-btn')) {
        rememberCookUndo(step.id);
    }
    cookingTimers.set(step.id, { status: 'completed' });
    finishPairedPeriodicStir(step);
    saveAppState();
    refreshCookChrome();
    onDone?.();
}

/**
 * Taps on a timer or gate panel. With no countdown running a tap calls `first`; three quick
 * taps during a countdown call `skip`. Locked and finished panels ignore taps, and so does a
 * ringing one (the document-wide click listener in startAlarm dismisses it instead).
 * @param {HTMLElement} panel
 * @param {Step} step
 * @param {() => void} first
 * @param {() => void} skip
 */
function onTimerTaps(panel, step, first, skip) {
    let clickCount = 0;
    let clickTimer = 0;
    panel.addEventListener('click', () => {
        if (panel.matches('.step-locked, .completed, .skipped, .ringing')) return;
        if (!state.timers.has(step.id)) { first(); return; }
        clickCount++;
        window.clearTimeout(clickTimer);
        if (clickCount >= 3) { clickCount = 0; skip(); return; }
        clickTimer = window.setTimeout(() => { clickCount = 0; }, 600);
    });
}

/**
 * @param {Step} step
 * @param {HTMLElement} panel
 */
function stopCountdown(step, panel) {
    const intervalId = state.timers.get(step.id);
    if (intervalId !== undefined) { window.clearInterval(intervalId); state.timers.delete(step.id); }
    releaseWakeLockIfIdle();
    if (state.screen === 'cooking' && state.timers.size === 0) scheduleCookIdleRelease();
    panel.classList.remove('timer');
}

/**
 * @param {Step} step
 * @param {HTMLElement} panel
 * @param {() => void} [onDone]
 */
function skipTimer(step, panel, onDone) {
    const previous = cookingTimers.get(step.id);
    stopCountdown(step, panel);
    panel.classList.add('skipped');
    panel.textContent = `⏭ ${scaledStepText(step)} - skipped at ${formatClockTime(Date.now())}`;
    cookingDone.add(step.id);
    cookingSkipped.add(step.id);
    rememberCookUndo(step.id, { kind: 'end', previous });
    cookingTimers.set(step.id, { status: 'completed' });
    finishPairedPeriodicStir(step);
    saveAppState();
    refreshCookChrome();
    onDone?.();
}

function saveAppState() {
    if (state.screen === 'cooking') syncCookElapsedStart();
    storageSet(APP_STATE_KEY, JSON.stringify({
        selectedRecipeIds: state.selectedRecipeIds,
        nutritionServings: state.nutritionServings,
        screen: state.screen,
        cookingDone: [...cookingDone],
        cookingSkipped: [...cookingSkipped],
        cookingUndo: [...cookingUndo],
        cookSectionExpanded: { ...cookSectionExpanded },
        cookingUndoDetails: cookingUndo.map((_, index) => cookingUndoDetails[index] ?? null),
        cookingStartedAt: state.cookingStartedAt,
        cookingTimers: Object.fromEntries(cookingTimers),
        randomStepRolls: { ...randomStepRolls },
    }));
}

function loadAppState() {
    const raw = storageGet(APP_STATE_KEY);
    if (!raw) return;
    try {
        const parsed = JSON.parse(raw);
        const hashScreen = typeof location !== 'undefined' ? location.hash.replace(/^#/, '') : '';
        const activeFlow = (parsed.screen && parsed.screen !== 'select') || /^(cooking|prep|plan|shopping)$/.test(hashScreen);
        if (Array.isArray(parsed.selectedRecipeIds) && (activeFlow || !parsed.screen)) {
            state.selectedRecipeIds = expandSelectedIds(parsed.selectedRecipeIds);
        }
        if (parsed.nutritionServings && typeof parsed.nutritionServings === 'object') {
            state.nutritionServings = {};
            for (const [id, value] of Object.entries(parsed.nutritionServings)) {
                const resolved = resolveRecipeRef(id).id;
                if (state.recipes.has(resolved) && Number.isFinite(value) && value > 0) {
                    state.nutritionServings[resolved] = Math.max(1, Math.round(Number(value)));
                }
            }
        }
        if (Array.isArray(parsed.cookingDone)) parsed.cookingDone.forEach(/** @param {number} id */ (id) => cookingDone.add(id));
        if (Array.isArray(parsed.cookingSkipped)) parsed.cookingSkipped.forEach(/** @param {number} id */ (id) => cookingSkipped.add(id));
        cookingUndo = Array.isArray(parsed.cookingUndo) ? parsed.cookingUndo.map(Number).filter(Number.isFinite) : [...cookingDone];
        cookingUndoDetails = cookingUndo.map((_, index) => {
            const detail = Array.isArray(parsed.cookingUndoDetails) ? parsed.cookingUndoDetails[index] : null;
            if (detail?.kind === 'start') return { kind: 'start' };
            if (detail?.kind === 'feedback' && typeof detail.key === 'string') {
                return { kind: 'feedback', key: detail.key, previous: validCookFeedback(detail.previous) ? detail.previous : null };
            }
            if (detail?.kind === 'end') {
                const previous = normalizeCookingTimers({ 0: detail.previous })['0'];
                return previous ? { kind: 'end', previous } : { kind: 'end' };
            }
            return null;
        });
        cookingTimers.clear();
        for (const [id, record] of Object.entries(normalizeCookingTimers(parsed.cookingTimers))) {
            cookingTimers.set(Number(id), record);
        }
        cookSectionExpanded.future = parsed.cookSectionExpanded?.future === true;
        cookSectionExpanded.completed = parsed.cookSectionExpanded?.completed === true;
        if (Number.isFinite(parsed.cookingStartedAt)) state.cookingStartedAt = parsed.cookingStartedAt;
        if (parsed.randomStepRolls && typeof parsed.randomStepRolls === 'object') {
            randomStepRolls = {};
            for (const [id, included] of Object.entries(parsed.randomStepRolls)) {
                if (typeof included === 'boolean') randomStepRolls[id] = included;
            }
        }
        if (!Array.isArray(parsed.cookingUndoDetails)) {
            // Older sessions did not record starting a timer as an undoable action.
            for (const [id, record] of cookingTimers) {
                if (record.status !== 'completed') rememberCookUndo(id, { kind: 'start' });
            }
        }
        cookingElapsedActive = cookingDone.size > 0 || cookingSkipped.size > 0 || cookingTimers.size > 0;
        if (['select', 'shopping', 'cooking', 'nutrition', 'add-ingredient', 'prep', 'plan'].includes(parsed.screen)) {
            state.screen = parsed.screen;
        }
    } catch {
        // Ignore a corrupt saved session.
    }
}

function goBack() {
    navigateTo('select', { push: false });
}

function clearSelectChoices() {
    state.selectedRecipeIds = [];
    selectMultiple = false;
}

/** @param {string} recipeId */
function keepOnlyRecipe(recipeId) {
    const id = resolveRecipeRef(recipeId).id;
    if (state.selectedRecipeIds.every((selected) => selected === id)) return;
    state.selectedRecipeIds = state.selectedRecipeIds.filter((selected) => selected === id);
}

function clearRecipeSelection() {
    resetCookSectionExpansion();
    selectMultiple = false;
    state.selectedRecipeIds = [];
    state.nutritionServings = {};
    cookingDone.clear();
    cookingSkipped.clear();
    cookingUndo = [];
    cookingTimers.clear();
    state.cookingStartedAt = null;
    randomStepRolls = {};
    saveAppState();
    render();
}

// NAVIGATION
/** @type {Record<Screen, string>} */
const SCREEN_TITLES = {
    select: 'Recipes',
    shopping: 'Shopping list | Recipes',
    cooking: 'Cooking | Recipes',
    nutrition: 'Nutrition | Recipes',
    'add-ingredient': 'Add an ingredient | Recipes',
    prep: 'Prep | Recipes',
    plan: 'Day planner | Recipes',
};

const RECIPE_SCREENS = /** @type {Screen[]} */ (['select', 'shopping', 'cooking', 'nutrition', 'add-ingredient', 'prep', 'plan']);
function screenFromLocation() {
    if (typeof location === 'undefined') return null;
    const hash = location.hash;
    if (hash === '#nutrition' || hash === '#tracker' || hash === '#custom') return 'nutrition';
    const name = /** @type {Screen} */ (hash.slice(1));
    if (RECIPE_SCREENS.includes(name)) return name;
    const params = new URLSearchParams(location.search);
    const recipeId = params.get('recipe');
    if (recipeId && state.recipes.has(resolveRecipeRef(recipeId).id)) return 'cooking';
    return params.has('items') ? 'nutrition' : null;
}

/** @param {Screen} screen @returns {Screen} */
function resolveScreen(screen) {
    if (!RECIPE_SCREENS.includes(screen)) return 'select';
    if (/^(shopping|cooking|prep|plan)$/.test(screen) && !state.selectedRecipeIds.length) return 'select';
    if (screen === 'cooking' && !getSelectedRecipes().some((recipe) => !recipe.adhoc)) return 'select';
    return screen;
}

/** @param {Screen} screen */
function urlForScreen(screen) {
    const params = new URLSearchParams(location.search);
    if (screen !== 'cooking') {
        params.delete('recipe');
        params.delete('servings');
    } else {
        const cookingId = [...new Set(state.selectedRecipeIds)][0];
        const servings = cookingId ? getCookServings(cookingId) : 0;
        if (cookingId && state.selectedRecipeIds.every((id) => id === cookingId)) {
            params.set('recipe', cookingId);
            if (servings > 1) params.set('servings', String(servings));
            else params.delete('servings');
        }
    }
    let search = params.toString();
    if (trackerLoaded && !trackerPendingUrl && (screen === 'nutrition' || params.has('items'))) {
        search = writeTrackerItemsSearch(`?${search}`, trackerSelected).slice(1);
    }
    const hash = screen === 'nutrition' ? (location.hash === '#tracker' || location.hash === '#custom' ? location.hash : '#nutrition')
        : screen === 'select' ? (/(?:^|[?&])items=/.test(search ? `?${search}` : location.search) ? '#select' : '')
        : `#${screen}`;
    return `${location.pathname}${search ? `?${search}` : ''}${hash}`;
}

/** @param {Screen} screen @param {{ push?: boolean }} [opts] */
function navigateTo(screen, opts = {}) {
    screen = resolveScreen(screen);
    const leavingCook = state.screen === 'cooking' && screen !== 'cooking';
    if (state.screen === 'cooking' && screen === 'select') {
        state.selectedRecipeIds = [];
        selectMultiple = false;
        state.cookingStartedAt = null;
        cookingDone.clear();
        cookingSkipped.clear();
        cookingUndo = [];
        cookingTimers.clear();
    }
    if ((state.screen === 'cooking' || state.screen === 'prep') && screen !== 'cooking' && screen !== 'prep') clearPreparedSessions();
    state.screen = screen;
    if (typeof document !== 'undefined') document.title = SCREEN_TITLES[screen];
    saveAppState();
    syncScreenLocation(opts.push !== false);
    if (screen === 'cooking') beginCookWakeSession();
    else if (leavingCook) endCookWakeSession();
    render();
}

function syncScreenLocation(push = false) {
    if (typeof history === 'undefined' || typeof history.replaceState !== 'function' || typeof location === 'undefined') return;
    const next = urlForScreen(state.screen);
    const current = `${location.pathname}${location.search}${location.hash}`;
    const payload = { screen: state.screen };
    if (!historyReady) {
        history.replaceState(payload, '', next);
        historyReady = true;
        return;
    }
    if (push && (history.state?.screen !== state.screen || next !== current)) history.pushState(payload, '', next);
    else if (next !== current || history.state?.screen !== state.screen) history.replaceState(payload, '', next);
}

/** @param {Screen | undefined} [hint] */
function restoreScreenFromHistory(hint) {
    if (restoringHistory) return;
    const next = resolveScreen(/** @type {Screen} */ (screenFromLocation() || hint || 'select'));
    if (next === state.screen) return;
    restoringHistory = true;
    navigateTo(next, { push: false });
    restoringHistory = false;
}

function loadTrackerSelection() {
    if (trackerLoaded) return;
    trackerLoaded = true;
    const storage = trackerStorage(), foods = trackerFoods();
    const stored = resolveTrackerLoad({ search: '', storage, foods, day: trackerDay }).selected;
    const loaded = resolveTrackerLoad({ search: typeof location === 'undefined' ? '' : location.search, storage, foods, day: trackerDay });
    trackerSelected = loaded.selected;
    trackerUnknown = loaded.unknown;
    trackerPendingUrl = loaded.pendingUrl;
    if (loaded.fromUrl) writeTrackerSelection(storage, trackerSelected, trackerDay);
    const urlItems = trackerPendingUrl ?? (typeof location !== 'undefined' && new URLSearchParams(location.search).has('items') ? trackerSelected : null);
    if (urlItems && getSelectedRecipes().some((recipe) => (urlItems[`recipe:${recipe.id}`] || 0) !== getNutritionServings(recipe.id))) {
        trackerSelected = stored;
        trackerPendingUrl = urlItems;
        writeTrackerSelection(storage, stored, trackerDay);
    }
}

function persistTrackerSelection() {
    writeTrackerDay(trackerStorage(), trackerDay);
    writeTrackerSelection(trackerStorage(), trackerSelected, trackerDay);
    syncScreenLocation(false);
}

// WAKE LOCK: keep the screen on while a cook timer runs or Cook mode was used recently.

/** @type {WakeLockSentinel | null} */
let wakeLockSentinel = null;
let lastCookActivityAt = 0;
let cookIdleTimer = 0;
let restoringHistory = false;

/** @returns {Promise<void>} */
async function acquireWakeLock() {
    if (wakeLockSentinel || !wakeLockSupported()) return;
    try {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => { wakeLockSentinel = null; });
    } catch { /* optional */ }
}

function releaseWakeLockIfIdle() {
    if (shouldHoldWakeLock()) return;
    wakeLockSentinel?.release();
    wakeLockSentinel = null;
}

function scheduleCookIdleRelease() {
    if (cookIdleTimer) window.clearTimeout(cookIdleTimer);
    cookIdleTimer = 0;
    if (state.screen !== 'cooking' || state.timers.size > 0) return;
    cookIdleTimer = window.setTimeout(() => {
        cookIdleTimer = 0;
        releaseWakeLockIfIdle();
    }, Math.max(0, COOK_IDLE_MS - (Date.now() - lastCookActivityAt)));
}

function beginCookWakeSession() {
    if (!cookSessionActive()) lastCookActivityAt = Date.now();
    scheduleCookIdleRelease();
    if (shouldHoldWakeLock()) acquireWakeLock();
}

function endCookWakeSession() {
    if (cookIdleTimer) window.clearTimeout(cookIdleTimer);
    cookIdleTimer = 0;
    releaseWakeLockIfIdle();
}

function noteCookActivity() {
    if (state.screen !== 'cooking') return;
    lastCookActivityAt = Date.now();
    scheduleCookIdleRelease();
    if (shouldHoldWakeLock()) acquireWakeLock();
}

if (typeof window !== 'undefined') {
    for (const type of ['pointerdown', 'click', 'keydown', 'touchstart', 'scroll']) {
        window.addEventListener(type, noteCookActivity, { capture: true, passive: true });
    }
}
if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && shouldHoldWakeLock()) acquireWakeLock();
    });
}

// TIMERS
/**
 * Ticks against an absolute deadline (rather than decrementing a counter once per tick) so
 * that a countdown suspended by the browser (backgrounded tab, locked screen) still fires
 * immediately once the page wakes back up, instead of needing to "catch up" one tick at a
 * time for however many seconds were left when it was suspended.
 * @param {number} ms
 * @returns {string}
 */
function formatClockTime(ms) {
    return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** @param {number} ms */
function timerClock(ms) {
    const date = new Date(ms);
    return `${date.getHours() % 12 || 12}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/**
 * @param {Step} step
 * @param {number} endAt
 */
function timerStartTime(step, endAt) {
    const saved = cookingTimers.get(step.id);
    return saved && saved.status !== 'completed' && saved.startedAt !== undefined
        ? saved.startedAt : endAt - (step.durationSeconds ?? 0) * 1000;
}

/**
 * @param {HTMLElement} panel
 * @param {number} startedAt
 * @param {number | null} endAt
 * @param {string} text
 */
function renderTimerCard(panel, startedAt, endAt, text) {
    const left = h('strong', { class: 'timer-time-value', testid: 'timer-left' });
    /** @param {string} label @param {HTMLElement} value */
    const column = (label, value) => h('div', { class: 'timer-time-column' },
        h('span', { class: 'timer-time-label', text: label }), value);
    const description = h('div', { class: 'timer-card-text', text });
    panel.replaceChildren(
        h('div', { class: 'timer-times' },
            column('Started', h('strong', { class: 'timer-time-value', testid: 'timer-started', text: timerClock(startedAt) })),
            column('Left', left),
            column('Ends', h('strong', { class: 'timer-time-value', testid: 'timer-ends', text: endAt === null ? 'Paused' : timerClock(endAt) }))),
        description);
    return { left, description };
}

/**
 * @param {Step} step
 * @param {HTMLElement} panel
 * @param {number} durationSeconds
 * @param {(dueAt: number) => void} onComplete
 * @param {{ endAt?: number, gateRetry?: boolean }} [opts]
 */
function runCountdown(
    step,
    panel,
    durationSeconds,
    onComplete,
    opts = {}
) {
    const restoring = Number.isFinite(opts.endAt);
    const endAt = restoring ? /** @type {number} */ (opts.endAt) : Date.now() + durationSeconds * 1000;
    const startedAt = restoring ? timerStartTime(step, endAt) : endAt - durationSeconds * 1000;
    panel.classList.add('timer');
    acquireWakeLock();
    if (!restoring && !panel.classList.contains('sound-check-btn')) rememberCookUndo(step.id, { kind: 'start' });
    cookingTimers.set(step.id, { status: 'running', endAt, startedAt, gateRetry: opts.gateRetry === true });
    saveAppState();
    const text = opts.gateRetry ? 'Cooking more' : scaledStepText(step);
    const card = renderTimerCard(panel, startedAt, endAt, text);
    const tick = () => {
        const remaining = Math.max(0, Math.round((endAt - Date.now()) / 1000));
        card.left.textContent = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;
        const description = opts.gateRetry ? 'Cooking more' : scaledStepText(step);
        if (card.description.textContent !== description) card.description.textContent = description;
        refreshCookChrome();
        if (Date.now() >= endAt) {
            stopCountdown(step, panel);
            if (!panel.classList.contains('sound-check-btn')) {
                rememberCookUndo(step.id, { kind: 'end', previous: { status: 'running', endAt, startedAt, gateRetry: opts.gateRetry === true } });
            }
            cookingTimers.set(step.id, { status: 'completed' });
            saveAppState();
            onComplete(endAt);
        }
    };
    if (Date.now() < endAt) {
        const intervalId = window.setInterval(tick, 1000);
        state.timers.set(step.id, intervalId);
    }
    tick();
    refreshCookChrome();
}

/**
 * @param {Step} step
 * @param {HTMLElement} panel
 * @param {number} endAt
 * @param {boolean} gateRetry
 * @param {() => void} [onDone]
 */
function resumeCountdown(step, panel, endAt, gateRetry, onDone) {
    if (gateRetry) {
        runCountdown(
            step, panel, step.durationSeconds ?? 0,
            (dueAt) => {
                startAlarm(step, panel, dueAt, () => renderGateQuestion(step, panel, onDone));
            },
            { endAt, gateRetry: true },
        );
        return;
    }
    runCountdown(
        step, panel, step.durationSeconds ?? 0,
        (dueAt) => {
            if (panel.classList.contains('sound-check-btn')) {
                playSound(panel);
                completeTimer(step, panel, onDone, dueAt);
            } else {
                startAlarm(step, panel, dueAt, () => completeTimer(step, panel, onDone, dueAt));
            }
        },
        { endAt },
    );
}

/**
 * @param {Step} step
 * @param {HTMLElement} panel
 * @param {() => void} [onDone]
 */
function startTimer(step, panel, onDone) {
    if (step.recipeId) lockPreparedChoice(step.recipeId);
    const previous = cookingTimers.get(step.id);
    startSingleTimer(step, panel, onDone);
    if (step.periodicStir?.role !== 'timer' || step.periodicStir.index !== 1 || previous) return;
    const leader = cookingTimers.get(step.id);
    if (leader?.status !== 'running' || leader.startedAt === undefined) return;
    const startedAt = leader.startedAt;
    for (const member of periodicStirGroup(step, state.cookingPlanSteps)) {
        if (member === step || (member.periodicStir?.role !== 'timer' && member.periodicStir?.role !== 'done') || cookingTimers.has(member.id)) continue;
        const memberPanel = document.getElementById(`step-${member.id}`);
        if (!memberPanel) continue;
        memberPanel.classList.remove('step-locked');
        memberPanel.querySelector(':scope > .waiting-pill')?.remove();
        const endAt = startedAt + (member.durationSeconds ?? 0) * 1000;
        cookingTimers.set(member.id, { status: 'running', endAt, startedAt, gateRetry: false });
        resumeCountdown(member, memberPanel, endAt, false, cookStepCallbacks.get(member.id));
    }
    saveAppState();
    refreshCookChrome();
}


/**
 * @param {Step} step
 * @param {HTMLElement} panel
 * @param {() => void} [onDone]
 */
function startSingleTimer(step, panel, onDone) {
    if (!step.durationSeconds || state.timers.has(step.id)) return;
    const saved = cookingTimers.get(step.id);
    if (saved?.status === 'paused') {
        if (!(saved.remainingMs > 0)) {
            completeTimer(step, panel, onDone);
            return;
        }
        resumeCountdown(step, panel, Date.now() + saved.remainingMs, saved.gateRetry === true, onDone);
        return;
    }
    runCountdown(
        step, panel, step.durationSeconds,
        (dueAt) => {
            if (panel.classList.contains('sound-check-btn')) {
                playSound(panel);
                completeTimer(step, panel, onDone, dueAt);
            } else {
                startAlarm(step, panel, dueAt, () => completeTimer(step, panel, onDone, dueAt));
            }
        }
    );
}

// GATE (check-then-loop) STEPS
/**
 * @param {Step} step
 * @param {HTMLElement} panel
 * @param {() => void} [onDone]
 */
function renderGateQuestion(step, panel, onDone) {
    panel.classList.remove('timer');
    panel.textContent = '';

    const runCount = state.gateRunCounts.get(step.id) ?? 0;
    /**
     * @param {string} cls
     * @param {string} text
     * @param {() => void} onClick
     */
    const answer = (cls, text, onClick) => h('button', {
        class: cls, text,
        on: {
            click: (e) => {
                e.stopPropagation();
                if (!panel.classList.contains('step-locked')) onClick();
            },
        },
    });
    const question = h('div', { class: 'gate-question' });
    question.append(scaledStepText(step));
    if (step.href) {
        question.appendChild(h('a', {
            class: 'info-step-link',
            href: step.href,
            target: '_blank',
            rel: 'noopener',
            text: 'Meat temperature chart',
            on: { click: (ev) => ev.stopPropagation() },
        }));
    }
    panel.append(
        question,
        ...(runCount > 0 ? [h('div', { class: 'gate-run-count', text: `Checked ${runCount}×` })] : []),
        h('div', { class: 'gate-button-row' },
            answer('gate-yes-btn', 'Yes', () => completeTimer(step, panel, onDone)),
            answer('gate-no-btn', 'No', () => startGateRetryTimer(step, panel, onDone)),
        ),
    );
}

/**
 * @param {Step} step
 * @param {HTMLElement} panel
 * @param {() => void} [onDone]
 */
function startGateRetryTimer(step, panel, onDone) {
    if (!step.durationSeconds || state.timers.has(step.id)) return;
    state.gateRunCounts.set(step.id, (state.gateRunCounts.get(step.id) ?? 0) + 1);
    panel.textContent = '';
    runCountdown(
        step, panel, step.durationSeconds,
        (dueAt) => {
            startAlarm(step, panel, dueAt, () => renderGateQuestion(step, panel, onDone));
        },
        { gateRetry: true },
    );
}

/**
 * @param {Step} step
 * @param {HTMLElement} panel
 * @param {() => void} [onDone]
 */
function skipGateRetryTimer(step, panel, onDone) {
    stopCountdown(step, panel);
    cookingTimers.delete(step.id);
    saveAppState();
    renderGateQuestion(step, panel, onDone);
}

// AUDIO
/** @returns {HTMLAudioElement} */
function createAlarmAudio() {
    if (typeof Audio === 'function') return new Audio('src/sounds/pager-beep.mp3');
    return /** @type {HTMLAudioElement} */ ({
        muted: false,
        loop: false,
        currentTime: 0,
        play: () => Promise.resolve(),
        pause: () => {},
    });
}

/** @type {HTMLAudioElement | null} */
let audio = null;
/** @returns {HTMLAudioElement} */
function getAudio() { return audio ?? (audio = createAlarmAudio()); }

/**
 * audio.play() can silently reject (e.g. autoplay blocked after the page has sat idle/
 * backgrounded for a while) - surface that visibly instead of only logging it, since a
 * failed alarm sound is otherwise indistinguishable from a timer that's still running.
 * @type {HTMLElement | null}
 */
let soundBlockedBanner = null;

function showSoundBlockedBanner() {
    if (soundBlockedBanner) return;
    soundBlockedBanner = document.body.appendChild(h('div', {
        class: 'sound-blocked-banner', text: '🔇 Alarm sound was blocked by the browser - tap anywhere to enable it',
    }));
}

function hideSoundBlockedBanner() {
    if (!soundBlockedBanner) return;
    soundBlockedBanner.remove();
    soundBlockedBanner = null;
}

/**
 * Attaches the specific error to the step that tried to ring, so it's visible without
 * opening devtools. Skipped if the panel's already been replaced/removed (e.g. the sound
 * test panel swaps itself out immediately after triggering the failed play()).
 * @param {HTMLElement} panel
 * @param {unknown} err
 */
function showSoundErrorOnPanel(panel, err) {
    if (!panel.isConnected) return;
    const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    const errEl = /** @type {HTMLElement | null} */ (panel.querySelector('.sound-error')) ?? panel.appendChild(h('div', { class: 'sound-error' }));
    errEl.textContent = `🔇 sound failed: ${message}`;
}

/** @param {HTMLElement} [panel] */
function playSound(panel) {
    const alarm = getAudio();
    audio = alarm;
    alarm.currentTime = 0;
    alarm.play().then(hideSoundBlockedBanner).catch((err) => {
        console.error(err);
        showSoundBlockedBanner();
        if (panel) showSoundErrorOnPanel(panel, err);
    });
}

// A finished timer/gate shows a 30s countdown, then rings until the user taps
// anywhere on the site or hits Stop Alarm.
const ALARM_WARNING_SECONDS = 30;

// Ringing alarms, keyed by step id.
const activeAlarms = /** @type {Map<number, { panel: HTMLElement; onAcknowledge: () => void; dueAt?: number; gateRetry?: boolean }>} */ (new Map());
// Continuous-loop alarm steps; the shared `audio` element only
// truly stops once none of them are ringing anymore.
const continuousRingSteps = /** @type {Set<number>} */ (new Set());

/**
 * mm:ss for durations under an hour; h:mm:ss once overdue runs past 60 minutes.
 * @param {number} totalSeconds
 * @returns {string}
 */
function formatOverdueDuration(totalSeconds) {
    const h  = Math.floor(totalSeconds / 3600);
    const m  = Math.floor((totalSeconds % 3600) / 60);
    const s  = totalSeconds % 60;
    const mm = String(m).padStart(2, '0');
    const ss = String(s).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * @param {Step} step
 * @param {HTMLElement} panel
 * @param {number} dueAt
 * @param {() => void} onAcknowledge
 */
function startAlarm(step, panel, dueAt, onAcknowledge) {
    panel.classList.add('ringing');
    panel.textContent = '';

    const dueAtLabel = formatClockTime(dueAt);

    const countdown = h('div', { class: 'ringing-countdown' });
    panel.append(
        h('div', { class: 'ringing-label', text: step.periodicStir?.role === 'timer' ? 'Stir now, tap Stop when stirred' : `⏰ ${scaledStepText(step)} - time's up!` }),
        countdown,
        h('button', {
            class: 'stop-alarm-btn', text: step.periodicStir?.role === 'timer' ? 'Stop' : 'Stop Alarm',
            on: { click: (e) => { e.stopPropagation(); acknowledgeAlarm(step.id); } },
        }),
    );

    activeAlarms.set(step.id, { panel, onAcknowledge, dueAt, gateRetry: step.type === 'gate' });

    let remaining = ALARM_WARNING_SECONDS;
    let ringingContinuously = false;

    /**
     * Overdue keeps incrementing (based on the original deadline, not this alarm's start)
     * for as long as the alarm is left ringing, so a user who steps away can see exactly
     * how late they are when they come back - not just that they're late.
     */
    const updateDisplay = () => {
        const overdue = Math.max(0, Math.round((Date.now() - dueAt) / 1000));
        const overdueLabel = `up at ${dueAtLabel} - overdue by ${formatOverdueDuration(overdue)}`;
        countdown.textContent = ringingContinuously
            ? overdueLabel
            : `${overdueLabel} - next alarm in ${remaining}s`;
    };

    updateDisplay();
    playSound(panel);
    refreshCookChrome();

    const intervalId = window.setInterval(() => {
        if (!ringingContinuously) {
            remaining--;
            if (remaining <= 0) {
                ringingContinuously = true;
                startContinuousRing(step.id);
            }
        }
        updateDisplay();
    }, 1000);
    state.ringingAlarms.set(step.id, intervalId);
}

/** @param {number} stepId */
function startContinuousRing(stepId) {
    continuousRingSteps.add(stepId);
    getAudio().loop = true;
    playSound(activeAlarms.get(stepId)?.panel);
}

/** @param {number} stepId */
function stopContinuousRing(stepId) {
    continuousRingSteps.delete(stepId);
    if (continuousRingSteps.size === 0) {
        const alarm = getAudio();
        alarm.loop = false;
        alarm.pause();
        alarm.currentTime = 0;
    }
}

/** @param {number} stepId */
function stopAlarm(stepId) {
    const intervalId = state.ringingAlarms.get(stepId);
    if (intervalId !== undefined) { window.clearInterval(intervalId); state.ringingAlarms.delete(stepId); }
    stopContinuousRing(stepId);
    activeAlarms.delete(stepId);
    // Dismissing an alarm means the user has already dealt with it - don't leave the
    // "retry on next click" banner armed to unexpectedly blast sound on some later,
    // unrelated click (e.g. navigating away) that has nothing to do with this alarm.
    hideSoundBlockedBanner();
}

/** @param {number} stepId */
function acknowledgeAlarm(stepId) {
    const alarm = activeAlarms.get(stepId);
    if (!alarm) return; // already acknowledged
    stopAlarm(stepId);
    alarm.panel.classList.remove('ringing');
    alarm.onAcknowledge();
}

// Any click dismisses ringing alarms.
if (typeof document !== 'undefined') {
    document.addEventListener('click', () => {
        // it - not for every future unrelated click for the rest of the session.
        const retryBlockedSound = activeAlarms.size > 0 && soundBlockedBanner !== null;
        for (const stepId of [...activeAlarms.keys()]) acknowledgeAlarm(stepId);
        if (retryBlockedSound) playSound();
    });
}

/** @returns {HTMLElement} */
function createSoundTestPanel() {
    const step = timerStep('🔔 Sound Test', 1);
    const panel = renderStep(step, () => panel.replaceWith(createSoundTestPanel()));
    panel.classList.add('sound-check-btn');
    return panel;
}

/**
 * Close every open Cooking overflow menu.
 * @param {EventTarget | null} [keep]
 */
function closeCookMoreMenus(keep) {
    for (const menu of document.querySelectorAll('details.cook-more')) {
        const details = /** @type {HTMLDetailsElement} */ (menu);
        if (!details.open) continue;
        if (keep instanceof Node && details.contains(keep)) continue;
        details.open = false;
    }
}

function resetCookSectionExpansion() {
    cookSectionExpanded.future = false;
    cookSectionExpanded.completed = false;
    cookingUndoDetails = [];
}

function restartCooking() {
    resetCookSectionExpansion();
    for (const id of state.timers.values()) window.clearInterval(id);
    state.timers.clear();
    for (const id of [...state.ringingAlarms.keys()]) stopAlarm(id);
    activeAlarms.clear();
    stopContinuousRing(0);
    cookingDone.clear();
    cookingSkipped.clear();
    cookingTimers.clear();
    cookingUndo = [];
    state.gateRunCounts.clear();
    state.cookingStartedAt = Date.now();
    cookingElapsedActive = false;
    randomStepRolls = {};
    saveAppState();
    renderCookingScreen();
    window.scrollTo?.({ top: 0 });
    announce("Recipe restarted.");
}

/** @param {HTMLElement} trigger */
function openRestartCookDialog(trigger) {
    document.querySelector('.cook-restart-dialog')?.remove();
    const dialog = h('dialog', { class: 'cook-restart-dialog', testid: 'cook-restart-dialog', attrs: { 'aria-label': 'Restart recipe?' } });
    const close = () => {
        if (typeof dialog.close === 'function' && dialog.open) dialog.close();
        dialog.remove();
        if (trigger.isConnected) trigger.focus();
    };
    /** @param {string} text @param {string} id @param {() => void} click */
    const button = (text, id, click) => h('button', { class: `cook-restart-btn cook-restart-${id}`, text, testid: `cook-restart-${id}`, on: { click } });
    const cancel = button('Cancel', 'cancel', close);
    const confirm = button('Restart', 'confirm', () => { close(); restartCooking(); });
    dialog.append(
        h('h2', { text: 'Restart recipe?' }),
        h('p', { text: 'This resets all completed steps, timers, and Undo history. Your selected recipes and scale will stay the same.' }),
        h('div', { class: 'cook-restart-actions' }, cancel, confirm),
    );
    dialog.addEventListener('cancel', (ev) => { ev.preventDefault(); close(); });
    getElement('app').appendChild(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    cancel.focus();
}

/**
 * Overflow menu for secondary Cooking actions: Sound Test and Copy.
 * @param {Recipe[]} recipes
 * @returns {HTMLDetailsElement}
 */
function createCookMoreMenu(recipes) {
    const details = h('details', { class: 'cook-more', testid: 'cook-more' });
    const summary = h('summary', {
        class: 'cook-more-btn',
        text: '⋯',
        testid: 'cook-more-actions',
        attrs: { 'aria-label': 'More actions' },
    });
    const sound = createSoundTestPanel();
    sound.addEventListener('click', () => {
        details.open = false;
    });
    const copies = recipes.map((recipe) => {
        const btn = createCopyButton(recipe.id, 'cook-more-item');
        if (recipes.length > 1) {
            btn.textContent = `Copy ${recipe.name}`;
            btn.dataset.copyLabel = btn.textContent;
        }
        btn.addEventListener('click', () => {
            details.open = false;
        });
        return btn;
    });
    details.append(summary, h('div', { class: 'cook-more-menu' }, sound, ...copies,
        h('button', { class: 'cook-more-item', text: 'Restart recipe', testid: 'cook-restart',
            on: { click: () => { details.open = false; openRestartCookDialog(summary); } } })));
    return details;
}

if (typeof document !== 'undefined') {
    document.addEventListener('click', (ev) => {
        closeCookMoreMenus(ev.target);
    });
    document.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Escape') return;
        const open = [...document.querySelectorAll('details.cook-more')].find((menu) => /** @type {HTMLDetailsElement} */ (menu).open);
        if (!open) return;
        closeCookMoreMenus();
        open.querySelector('summary')?.focus();
    });
}

// URL ROUTING
/** @returns {string | null} */
function getRecipeIdFromURL() {
    const params = new URLSearchParams(window.location.search);
    return params.get('recipe');
}

// SCREEN: PREP
function renderPrepScreen() {
    const root = screen('Prep');
    prependScreenBackButton(root, () => navigateTo('select'));
    root.appendChild(volumeEquivalentToggle());

    let anyFound = false;
    getSelectedRecipes().filter(r => !r.adhoc).forEach(recipe => {
        const count = getCookServings(recipe.id);
        const visibleSteps = preparedCookSteps(recipe, count);
        const prepSteps = [...walkSteps(visibleSteps)].filter(s => s.prep);
        if (prepSteps.length === 0 && !recipe.preparedComponents?.length && !recipeUsesDairyMilk(recipe)) return;
        anyFound = true;

        root.appendChild(h('div', { class: 'prep-recipe-title', text: recipe.name + (count > 1 ? ` ×${count}` : '') }));

        const infoSteps = [...walkSteps(visibleSteps)].filter(s => s.type === 'info');
        if (infoSteps.length > 0) root.appendChild(notesBox('prep', infoSteps));
        const checks = preparedComponentChecks(recipe, () => renderPrepScreen());
        if (checks) root.appendChild(checks);
        const milkSwap = milkSwapCheck(recipe, () => renderPrepScreen());
        if (milkSwap) root.appendChild(milkSwap);
        if (prepSteps.length === 0) return;

        prepSteps.forEach(step => {
            const card = h('div', { class: 'panel prep-step', on: { click: () => { lockPreparedChoice(recipe.id); card.classList.toggle('prep-done'); } } },
                h('span', { text: scaledStepText(step) }),
                step.ingredients && step.ingredients.length > 0 && h('div', {
                    class: 'prep-step-ingredients',
                    text: step.ingredients.map((ing) => formatIngredientDisplay(/** @type {Ingredient} */ ({
                        ...ing, quantity: (ing.quantity ?? 0) * (recipeHasExplicitScales(recipe) ? 1 : (getCookServings(step.recipeId ?? '') || 1)),
                    }))).join(', '),
                }),
            );
            root.appendChild(card);
        });
    });

    if (!anyFound) root.appendChild(h('p', { text: 'No prep steps in the selected recipes.', class: 'muted-note' }));
    appendScreenBackButton(root, () => navigateTo('select'));
}

// RENDER
let applyPendingUpdate = () => {};
function render() {
    queueMicrotask(() => applyPendingUpdate());
    switch (state.screen) {
        case 'select':         return renderSelectScreen();
        case 'shopping':       return renderShoppingScreen();
        case 'cooking':        return renderCookingScreen();
        case 'nutrition':      return renderNutritionScreen();
        case 'add-ingredient': return renderAddIngredientScreen();
        case 'prep':           return renderPrepScreen();
        case 'plan':           return renderPlanScreen();
    }
}

// SCREEN: PLAN
/**
 * @param {string} hhmm
 * @returns {number}
 */
function toMinutes(hhmm) {
    if (!isHhmm(hhmm)) return Number.NaN;
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
}

/**
 * @param {number} mins
 * @returns {string}
 */
function fromMinutes(mins) {
    const h = Math.floor(mins / 60) % 24;
    const m = mins % 60;
    const ampm = h < 12 ? 'AM' : 'PM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}

/**
 * @typedef {Object} ScheduledItem
 * @property {Recipe} recipe
 * @property {number} count
 * @property {number} startMin
 * @property {'home' | 'portable'} blockType
 * @property {boolean} afterCutoff
 */

/**
 * @param {PlanConfig} cfg
 * @param {{ recipe: Recipe; count: number }[]} recipes
 * @returns {{ scheduled: ScheduledItem[]; unscheduled: { recipe: Recipe; count: number }[] }}
 */
export function schedulePlan(cfg, recipes) {
    const cutoffParsed = toMinutes(cfg.caloriesCutoff);
    const cutoffMin = Number.isFinite(cutoffParsed) ? cutoffParsed : toMinutes(DEFAULT_PLAN_CONFIG.caloriesCutoff);
    const blocks = [...(cfg.blocks ?? [])]
        .filter(b => b.type !== 'away' && Number.isFinite(toMinutes(b.start)) && Number.isFinite(toMinutes(b.end)))
        .sort((a, b) => toMinutes(a.start) - toMinutes(b.start));

    const cursors = /** @type {Map<string, number>} */ (new Map());
    blocks.forEach(b => cursors.set(b.id, toMinutes(b.start)));

    /** @type {ScheduledItem[]} */
    const scheduled = [];
    /** @type {{ recipe: Recipe; count: number }[]} */
    const unscheduled = [];

    for (const { recipe, count } of recipes) {
        const dur = recipe.planMinutes ?? 0;
        const needsHome = !recipe.portable;

        const compatible = blocks.filter(b => needsHome ? b.type === 'home' : true);
        let placed = false;

        for (const block of compatible) {
            const cursor = /** @type {number} */ (cursors.get(block.id));
            const blockEnd = toMinutes(block.end);
            const startMin = cursor;
            if (startMin + dur <= blockEnd) {
                const afterCutoff = startMin >= cutoffMin;
                scheduled.push({ recipe, count, startMin, blockType: block.type === 'home' ? 'home' : 'portable', afterCutoff });
                cursors.set(block.id, startMin + Math.max(dur, 1));
                placed = true;
                break;
            }
        }
        if (!placed) unscheduled.push({ recipe, count });
    }

    scheduled.sort((a, b) => a.startMin - b.startMin);
    return { scheduled, unscheduled };
}

function renderPlanScreen() {
    const root = screen('Day Planner');
    prependScreenBackButton(root, () => navigateTo('select'));
    let cfg = loadPlanConfig();

    // ── Config panel ──────────────────────────────────────────
    const blockList = h('div', { class: 'plan-block-list' });

    function renderBlocks() {
        clear(blockList);
        cfg.blocks.forEach((block, idx) => {
            /**
             * A visually hidden label for a block's input.
             * @param {string} forId
             * @param {string} text
             */
            const hiddenLabel = (forId, text) => h('label', { htmlFor: forId, class: 'visually-hidden', text });

            /**
             * A labelled time input bound to this block's start or end.
             * @param {'start' | 'end'} edge
             * @returns {[HTMLLabelElement, HTMLInputElement]}
             */
            const timeField = (edge) => {
                const input = h('input', {
                    type: 'time', id: `block-${idx}-${edge}`, value: block[edge], class: 'plan-time-input', required: true,
                    on: {
                        change: () => {
                            if (!isHhmm(input.value)) { input.value = cfg.blocks[idx][edge]; return; }
                            cfg.blocks[idx][edge] = input.value; savePlanConfig(cfg); scheduleAndRender();
                        },
                    },
                });
                return [hiddenLabel(input.id, `Block ${idx + 1} ${edge}`), input];
            };

            const typeSelect = h('select', {
                class: 'plan-type-select', id: `block-${idx}-type`,
                on: { change: () => { cfg.blocks[idx].type = /** @type {PlanBlock['type']} */ (typeSelect.value); savePlanConfig(cfg); scheduleAndRender(); } },
            }, ...[['home', '🏠 Home'], ['portable', '🎒 Portable'], ['away', '🏢 Away']].map(([value, text]) =>
                h('option', { value, text, selected: value === block.type })));

            blockList.appendChild(h('div', { class: 'plan-block-row' },
                ...timeField('start'),
                h('span', { text: '→', class: 'plan-block-sep' }),
                ...timeField('end'),
                hiddenLabel(typeSelect.id, `Block ${idx + 1} place`),
                typeSelect,
                h('button', {
                    text: '×', class: 'plan-block-del',
                    on: { click: () => { cfg.blocks.splice(idx, 1); savePlanConfig(cfg); renderBlocks(); scheduleAndRender(); } },
                }, srOnly(`Remove block ${idx + 1}`)),
            ));
        });

        blockList.appendChild(h('button', {
            text: '+ Add Block', class: 'plan-add-block-btn', testid: 'add-plan-block',
            on: {
                click: () => {
                    const last = cfg.blocks[cfg.blocks.length - 1];
                    const newStart = last ? last.end : '07:00';
                    const [hr, m] = newStart.split(':').map(Number);
                    const newEnd = `${String(Math.min(hr + 1, 23)).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
                    cfg.blocks.push({ id: String(Date.now()), start: newStart, end: newEnd, type: 'home' });
                    savePlanConfig(cfg); renderBlocks(); scheduleAndRender();
                },
            },
        }));
    }

    const cutoffIn = h('input', {
        type: 'time', id: 'calorie-cutoff', value: cfg.caloriesCutoff, class: 'plan-time-input', testid: 'calorie-cutoff',
        on: {
            change: () => {
                if (!isHhmm(cutoffIn.value)) { cutoffIn.value = cfg.caloriesCutoff; return; }
                cfg.caloriesCutoff = cutoffIn.value; savePlanConfig(cfg); scheduleAndRender();
            },
        },
    });
    root.appendChild(h('div', { class: 'plan-config-panel' },
        h('div', { class: 'plan-section-title', text: 'Time Blocks' }),
        blockList,
        h('div', { class: 'plan-cutoff-row' },
            h('label', { htmlFor: 'calorie-cutoff', text: '🎯 Calorie cutoff (eat before):', class: 'plan-cutoff-label' }),
            cutoffIn,
        ),
    ));

    // ── Schedule output ───────────────────────────────────────
    const scheduleTitle = root.appendChild(h('div', { class: 'plan-section-title plan-section-spaced' }));
    const scheduleOut = root.appendChild(h('div'));

    function scheduleAndRender() {
        clear(scheduleOut);
        const deduped = [...countBy(state.selectedRecipeIds)].flatMap(([id, count]) => {
            const recipe = state.recipes.get(id);
            return recipe && !recipe.adhoc ? [{ recipe, count }] : [];
        });

        if (deduped.length === 0) {
            scheduleOut.appendChild(h('p', { text: 'No recipes selected.', class: 'muted-note' }));
            return;
        }

        scheduleTitle.textContent = `📋 Suggested Schedule`;

        const { scheduled, unscheduled } = schedulePlan(cfg, deduped);

        scheduled.forEach(({ recipe, count, startMin, afterCutoff }) => {
            /** @type {string[]} */
            const meta = [];
            if (recipe.planMinutes) meta.push(`${recipe.planMinutes} min`);
            if (recipe.portable) meta.push('portable');
            if (afterCutoff) meta.push('⚠ after cutoff');

            scheduleOut.appendChild(h('div', { class: 'plan-slot' + (afterCutoff ? ' plan-slot-late' : '') },
                h('span', { class: 'plan-slot-time', text: fromMinutes(startMin) }),
                h('span', { class: 'plan-slot-name', text: recipe.name + (count > 1 ? ` ×${count}` : '') }),
                h('span', { class: 'plan-slot-meta', text: meta.join(' · ') }),
            ));
        });

        if (unscheduled.length > 0) {
            scheduleOut.appendChild(h('div', { class: 'plan-unscheduled', text: '⚠ No available slot: ' + unscheduled.map(x => x.recipe.name).join(', ') }));
        }

        const noPlan = deduped.filter(x => !x.recipe.planMinutes);
        if (noPlan.length > 0) {
            scheduleOut.appendChild(h('div', { class: 'plan-no-duration', text: 'No duration set (won\'t block time): ' + noPlan.map(x => x.recipe.name).join(', ') }));
        }

        const batchPrep = deduped.filter(x => x.recipe.prepMinutes);
        if (batchPrep.length > 0) {
            scheduleOut.appendChild(h('div', { class: 'plan-section-title plan-section-spaced', text: '🥘 Batch Prep (cook ahead)' }));
            batchPrep.forEach(({ recipe }) => {
                const days = recipe.perishableDays;
                scheduleOut.appendChild(h('div', {
                    class: 'plan-batch-row',
                    text: `${recipe.name} - ${recipe.prepMinutes} min cook time` + (days ? ` · keeps ${days} day${days > 1 ? 's' : ''} in fridge` : ''),
                }));
            });
        }
    }

    renderBlocks();
    scheduleAndRender();
    appendScreenBackButton(root, () => navigateTo('select'));
}

// BUILD INFO
/**
 * When the site was last published. GitHub Pages serves every file with a Last-Modified
 * header set at deploy time, which the browser exposes as document.lastModified.
 * @returns {string}
 */
function formatBuildTime() {
    const date = new Date(document.lastModified);
    if (isNaN(date.getTime())) return 'dev build';
    return date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

/** @param {HTMLElement} root */
function appendBuildFooter(root) {
    root.appendChild(h('div', { class: 'build-footer', text: `Last compiled: ${formatBuildTime()}` }));
}

// BOOTSTRAP
function bootstrap() {
    document.body.innerHTML = `<div id="app"></div><div id="status-live" class="visually-hidden" role="status" aria-live="polite"></div>`;
    document.title = SCREEN_TITLES[state.screen];
    document.addEventListener('click', () => unlockAudioContext(), { once: true });
    window.addEventListener('popstate', (ev) => {
        restoreScreenFromHistory(/** @type {Screen | undefined} */ (ev.state?.screen));
    });
    window.addEventListener('hashchange', () => {
        restoreScreenFromHistory();
    });

    loadAppState();
    loadNutritionGroups();
    trackerDay = localIsoDate();
    loadTrackerSelection();
    const recipeIdFromURL = getRecipeIdFromURL();
    if (recipeIdFromURL && state.recipes.has(resolveRecipeRef(recipeIdFromURL).id)) {
        const ref = resolveRecipeRef(recipeIdFromURL);
        const urlServings = Number(new URLSearchParams(window.location.search).get('servings'));
        const recipe = state.recipes.get(ref.id);
        const requested = Number.isFinite(urlServings) && urlServings > 0 ? urlServings : ref.servings;
        const allowed = recipeAllowedScales(recipe);
        const servings = recipe?.scalable
            ? (allowed.length ? (allowed.includes(requested) ? requested : recipeDefaultScale(recipe)) : requested)
            : 1;
        state.selectedRecipeIds = Array(servings).fill(ref.id);
        unlockAudioContext();
    }
    navigateTo(screenFromLocation() || (recipeIdFromURL ? 'cooking' : state.screen), { push: false });
    registerRecipeAgentTools();
    applyPendingUpdate = registerOffline({
        safe: () => state.screen !== 'cooking' && state.timers.size === 0 && state.ringingAlarms.size === 0 &&
            ![...cookingTimers.values()].some((timer) => timer.status === 'running' || timer.status === 'paused'),
        save: saveAppState,
    }) || (() => {});
}

function registerRecipeAgentTools() {
    registerAgentTools([
        {
            name: 'search-recipes',
            description: 'Find recipes by name. Use when choosing what to cook.',
            inputSchema: {
                type: 'object',
                properties: { query: { type: 'string', description: 'Words from the recipe name. An empty query lists visible recipes.' } },
            },
            /** @param {any} input */
            execute(input) {
                const query = typeof input?.query === 'string' ? input.query.trim() : '';
                return {
                    recipes: searchRecipes(query)
                        .slice(0, 20)
                        .map(recipe => ({ id: recipe.id, name: recipe.name, group: recipe.group ?? '' })),
                };
            },
            annotations: { readOnlyHint: true },
        },
        {
            name: 'list-selected-recipes',
            description: 'Read how many servings are currently selected.',
            inputSchema: { type: 'object', properties: {} },
            execute() {
                return {
                    selected: [...countBy(state.selectedRecipeIds)].map(([id]) => ({
                        id, name: state.recipes.get(id)?.name ?? id, servings: getCookServings(id), nutritionServings: getNutritionServings(id),
                    })),
                };
            },
            annotations: { readOnlyHint: true },
        },
        {
            name: 'add-recipe-serving',
            description: 'Add one serving of a recipe to the current selection.',
            inputSchema: {
                type: 'object',
                properties: { recipeId: { type: 'string', description: 'Recipe id from search-recipes.' } },
                required: ['recipeId'],
            },
            /** @param {any} input */
            execute(input) {
                const recipe = typeof input?.recipeId === 'string' ? state.recipes.get(resolveRecipeRef(input.recipeId).id) : undefined;
                if (!recipe) return { error: 'Unknown recipe id. Call search-recipes first.' };
                addServing(input.recipeId);
                render();
                return { recipeId: recipe.id, name: recipe.name, servings: getCookServings(recipe.id) };
            },
            annotations: { readOnlyHint: false },
        },
        {
            name: 'remove-recipe-serving',
            description: 'Remove one serving of a selected recipe.',
            inputSchema: {
                type: 'object',
                properties: { recipeId: { type: 'string', description: 'Recipe id from list-selected-recipes.' } },
                required: ['recipeId'],
            },
            /** @param {any} input */
            execute(input) {
                if (typeof input?.recipeId !== 'string') return { error: 'Pass a recipe id.' };
                if (getServings(input.recipeId) === 0) return { error: 'That recipe has no selected servings.' };
                removeServing(input.recipeId);
                render();
                return { recipeId: resolveRecipeRef(input.recipeId).id, servings: getCookServings(input.recipeId) };
            },
            annotations: { readOnlyHint: false },
        },
        {
            name: 'open-recipe-screen',
            description: 'Show a recipe app screen for the current selection.',
            inputSchema: {
                type: 'object',
                properties: { screen: { type: 'string', enum: [...RECIPE_SCREENS], description: 'Which screen to show.' } },
                required: ['screen'],
            },
            /** @param {any} input */
            execute(input) {
                if (typeof input?.screen !== 'string' || !RECIPE_SCREENS.includes(input.screen)) {
                    return { error: 'Unknown screen.', screens: RECIPE_SCREENS };
                }
                navigateTo(/** @type {Screen} */ (input.screen));
                return { screen: input.screen };
            },
            annotations: { readOnlyHint: false },
        },
        {
            name: 'search-nutrition-catalog',
            description: 'Search stored recipes, products, and staples. Returns canonical keys for ?items= links.',
            inputSchema: {
                type: 'object',
                properties: {
                    query: { type: 'string', description: 'Name, brand, alias, or key. Empty lists a short sample.' },
                    type: { type: 'string', enum: ['all', 'recipe', 'product', 'staple'] },
                },
            },
            /** @param {any} input */
            execute(input) {
                const query = typeof input?.query === 'string' ? input.query : '';
                const type = typeof input?.type === 'string' ? input.type : 'all';
                const items = filterTrackerMenu(trackerMenuGroups(), query, type).flatMap((/** @type {any} */ group) => group.items).slice(0, 20)
                    .map((/** @type {any} */ food) => ({
                        key: food.key, name: food.name, type: food.kind, serving: food.serving,
                        calories: food.calories.value, protein: food.protein.value, carbs: food.carbs.value, fat: food.total_fat.value,
                    }));
                return { urlTemplate: TRACKER_URL_TEMPLATE, items };
            },
            annotations: { readOnlyHint: true },
        },
        {
            name: 'nutrition-totals',
            description: 'Calculate exact stored nutrition totals for catalog keys and quantities.',
            inputSchema: {
                type: 'object',
                properties: {
                    items: {
                        type: 'array',
                        items: { type: 'object', properties: { key: { type: 'string' }, quantity: { type: 'number' } }, required: ['key'] },
                    },
                },
                required: ['items'],
            },
            /** @param {any} input */
            execute(input) {
                const foods = trackerFoods();
                const list = Array.isArray(input?.items) ? input.items : [];
                const unknown = list.map((/** @type {any} */ item) => item?.key).filter((/** @type {string} */ key) => key && !resolveTrackerFood(foods, key));
                const { selected, totals } = trackerTotalsForItems(foods, list);
                return { selected, totals, unknown, url: trackerItemsUrl(selected) };
            },
            annotations: { readOnlyHint: true },
        },
        {
            name: 'build-tracker-link',
            description: 'Build a main.html?items= URL from catalog keys and optional quantities.',
            inputSchema: {
                type: 'object',
                properties: {
                    items: {
                        type: 'array',
                        items: { type: 'object', properties: { key: { type: 'string' }, quantity: { type: 'number' } }, required: ['key'] },
                    },
                },
                required: ['items'],
            },
            /** @param {any} input */
            execute(input) {
                const foods = trackerFoods();
                const list = Array.isArray(input?.items) ? input.items : [];
                /** @type {string[]} */
                const unknown = [];
                /** @type {Record<string, number>} */
                const selected = {};
                for (const item of list) {
                    const food = resolveTrackerFood(foods, item?.key);
                    const quantity = Number(item?.quantity ?? 1);
                    if (!food?.key || !(quantity > 0)) unknown.push(item?.key);
                    else selected[food.key] = (selected[food.key] || 0) + quantity;
                }
                return { items: serializeTrackerItems(selected), url: trackerItemsUrl(selected), unknown };
            },
            annotations: { readOnlyHint: true },
        },
        {
            name: 'list-tracker-foods',
            description: 'List tracker foods and the current food log.',
            inputSchema: { type: 'object', properties: {} },
            execute() {
                loadTrackerSelection();
                const foods = trackerFoods();
                return {
                    foods: Object.values(foods).map((food) => ({ key: food.key, name: food.name, type: food.kind })),
                    selected: Object.entries(trackerSelected).map(([key, quantity]) => ({ key, name: foods[key]?.name ?? key, quantity })),
                };
            },
            annotations: { readOnlyHint: true },
        },
        {
            name: 'set-tracker-quantity',
            description: 'Set a tracker food quantity. Zero removes it.',
            inputSchema: {
                type: 'object',
                properties: {
                    key: { type: 'string', description: 'Food key from search-nutrition-catalog.' },
                    quantity: { type: 'number', minimum: 0 },
                },
                required: ['key', 'quantity'],
            },
            /** @param {any} input */
            execute(input) {
                if (typeof input?.key !== 'string' || !Number.isFinite(input?.quantity) || input.quantity < 0) {
                    return { error: 'Pass a food key and a quantity of zero or more.' };
                }
                const food = resolveTrackerFood(trackerFoods(), input.key);
                if (!food?.key) return { error: `Unknown food key "${input.key}".` };
                loadTrackerSelection();
                if (input.quantity === 0) delete trackerSelected[food.key];
                else trackerSelected[food.key] = input.quantity;
                persistTrackerSelection();
                if (state.screen === 'nutrition') renderNutritionScreen();
                return { key: food.key, quantity: trackerSelected[food.key] ?? 0 };
            },
            annotations: { readOnlyHint: false },
        },
        {
            name: 'build-custom-food',
            description: 'Build JSON for a custom food.',
            inputSchema: {
                type: 'object',
                properties: {
                    name: { type: 'string' },
                    ...Object.fromEntries(TRACKER_NUTRIENTS.map(([key, label]) => [key, { type: 'number', minimum: 0, description: label }])),
                },
                required: ['name', ...TRACKER_NUTRIENTS.map(([key]) => key)],
            },
            /** @param {any} input */
            execute(input) {
                /** @type {Record<string, unknown>} */
                const values = {};
                for (const [key] of TRACKER_NUTRIENTS) values[key] = input?.[key];
                return customFoodRecord(typeof input?.name === 'string' ? input.name : '', values);
            },
            annotations: { readOnlyHint: false },
        },
    ]);
}

// STORES
export const stores = {
    amazon:      'Amazon',
    amazonFresh: 'Amazon Fresh',
    wholeFoods:  'Whole Foods',
};

// INGREDIENT FACTORY
/** @typedef {Partial<IngredientFields>} IngredientDefaults */

// Nutrition is required: one ingredient label, or a label on every product when
// the variants differ. Passing neither is a compile error.
/**
 * @overload
 * @param {string} name
 * @param {IngredientDefaults & { nutrition: NutritionLabel }} defaults
 * @returns {(quantity: number, unit: Unit) => Ingredient}
 */
/**
 * @overload
 * @param {string} name
 * @param {IngredientDefaults & { products: (Product & { nutrition: NutritionLabel })[] }} defaults
 * @returns {(quantity: number, unit: Unit) => Ingredient}
 */
/**
 * @param {string} name
 * @param {IngredientDefaults} [defaults]
 */
function ingredientFactory(name, defaults = {}) {
    return /** @param {number} quantity @param {Unit} unit @param {{ estimate?: boolean, checkAfter?: Step }} [opts] @returns {Ingredient} */ (quantity, unit, opts = {}) => {
        /** @type {any} */
        const ing = { name, quantity, unit, ...defaults, ...opts };
        ing.rename = /** @param {string} newName */ (newName) => { ing.name = newName; };
        return /** @type {Ingredient} */ (/** @type {unknown} */ (ing));
    };
}

/** @param {number} calories @param {number} carbs @param {number} [sodium] @param {number} [fiber] */
function scoop(calories, carbs, sodium = 0, fiber = 0) {
    return { [u.unit.name]: { servings: 30, servingSize: 1, calories, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs, sodium, sugar: 0, protein: 0, fiber } };
}
const LONGEVITY_MIX_MICROS = { vitaminC: 250, calcium: 400, magnesium: 150, creatineMg: 3000, caAkg: 2000, taurine: 1500, glycine: 1200, lysine: 1000, glucosamine: 750, glutathione: 250, theanine: 200, hyaluronate: 120 };
const MICRO_UNITS = /** @type {Record<string, string>} */ ({ vitaminD: 'mcg', vitaminK1: 'mcg', vitaminK2Mk7: 'mcg', folate: 'mcg', vitaminB12: 'mcg', biotin: 'mcg', iodine: 'mcg', selenium: 'mcg', vitaminA: 'mcg' });
const MICRO_ROWS = MICRO_KEYS.map((key) => [key.replace(/([A-Z])/g, ' $1').replace(/^./, (ch) => ch.toUpperCase()), key, MICRO_UNITS[key] || 'mg']);

/** @param {string} name @param {number} [calories] @param {number} [fat] @param {Partial<NutritionTotals>} [micros] */
function blueprintPill(name, calories = 0, fat = 0, micros = {}) {
    return ingredientFactory(name, {
        products: [{
            brand: 'Blueprint', variant: name, size: 60, sizeUnit: u.unit,
            nutrition: { [u.unit.name]: { servings: 30, servingSize: 1, calories, fat, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0, ...micros } },
        }],
    });
}

// ITEMS
export const i = {
    grapefruit: ingredientFactory('Pink Grapefruit', {
        products: [{
            brand: 'Organic', variant: 'Red Grapefruit', size: 1, sizeUnit: u.unit,
            listings: [{ price: 1.79, link: 'https://www.amazon.com/Fresh-Produce-Brands-Vary-B000P6G148/dp/B000P6G148' }],
            nutrition: {
                [u.unit.name]: { servings: 1, servingSize: 1, calories: 100, fat: 0.2, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 25, sodium: 0, sugar: 16, protein: 2, fiber: 4 },
            },
        }],
    }),

    champagneVinegar: ingredientFactory('Champagne Vinegar', {
        products: [{
            brand: 'O Olive Oil & Vinegar', variant: 'California Champagne Vinegar', size: 10.1, sizeUnit: u.fluidOunce,
            listings: [{ price: 7.96, link: 'https://www.amazon.com/Olive-Oil-California-Champagne-Vinegar/dp/B07CQQ35PK' }],
            nutrition: {
                [u.milliliter.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    seaSalt: ingredientFactory('Sea Salt', {
        products: [{
            brand: 'Ancient', variant: 'Spring Salt, Organic', size: 7, sizeUnit: u.ounce, organic: true,
            listings: [{ price: 14.5, link: 'https://www.amazon.com/Spring-Salt-Organic-Natural-Microplastic/dp/B091V3KBC2' }],
            nutrition: {
                [u.tsp.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 2300, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    rosemary: ingredientFactory('Rosemary', {
        products: [{
            brand: '365', variant: 'Organic', organic: true,
            listings: [{ store: stores.wholeFoods, price: 3.99, link: 'https://www.amazon.com/365-Everyday-Value-Organic-Rosemary/dp/B074H6M37H' }],
            nutrition: {
                [u.tsp.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    kingOysterMushroom: ingredientFactory('King Trumpet Mushroom', {
        products: [{
            brand: 'Mushroom King Farm', variant: 'Organic Sliced', size: 4, sizeUnit: u.ounce, organic: true,
            listings: [{ price: 6.29, link: 'https://www.amazon.com/MUSHROOM-Organic-King-Trumpet-Mushrooms/dp/B0F9LQG2V8' }],
            nutrition: {
                [u.unit.name]: { servings: 1, servingSize: 1, calories: 22, fat: 0.3, saturatedFat: 0.1, transFat: 0, cholesterol: 0, carbs: 3, sodium: 5, sugar: 2, protein: 3, fiber: 1 },
            },
        },
        {
            brand: 'Ri Mushroom Co', variant: 'Organic King Trumpet (8 oz)', size: 8, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 9.99, link: 'https://www.amazon.com/dp/B0HBQSYC42' }],
            nutrition: {
                [u.ounce.name]: { servings: 8, servingSize: 1, calories: 13.15, fat: 0.09, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 2.41, sodium: 0.22, sugar: 0, protein: 0.68, fiber: 0.85 },
            },
        }],
    }),

    cassavaFlour: ingredientFactory('Cassava Flour', {
        products: [{
            brand: "Otto's Naturals", variant: 'Organic', size: 1.5, sizeUnit: u.pound, organic: true,
            listings: [{ price: 19.99, link: 'https://www.amazon.com/Ottos-Naturals-Organic-Grain-Free-Gluten-Free/dp/B08QZVC7WH' }],
            nutrition: {
                [u.cup.name]: { servings: 1, servingSize: 0.25, calories: 110, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 28, sodium: 0, sugar: 0, protein: 1, fiber: 3 },
            },
        }],
    }),

    cornstarch: ingredientFactory('Corn Starch', {
        products: [{
            brand: '365', size: 16, sizeUnit: u.ounce,
            listings: [{ store: stores.wholeFoods, price: 2.18, link: 'https://www.amazon.com/365-Everyday-Value-Corn-Starch/dp/B074H67H5C' }],
            nutrition: {
                [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 30, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 7, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    fennel: ingredientFactory('Fennel', {
        products: [{
            brand: 'Organic', size: 1, sizeUnit: u.unit,
            listings: [{ price: 2.21, link: 'https://www.amazon.com/Fresh-Produce-Brands-May-Vary/dp/B00E3J6RC4' }],
            nutrition: {
                [u.unit.name]: { servings: 1, servingSize: 1, calories: 73, fat: 0.5, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 17, sodium: 122, sugar: 9, protein: 3, fiber: 7 },
            },
        }],
    }),

    radicchio: ingredientFactory('Radicchio', {
        products: [{
            brand: 'Organic', size: 1, sizeUnit: u.unit,
            listings: [{ price: 4.61, link: 'https://www.amazon.com/produce-aisle-101767-Organic-Radicchio/dp/B00E3KS6LS' }],
            nutrition: {
                [u.unit.name]: { servings: 1, servingSize: 1, calories: 81, fat: 0.9, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 16, sodium: 77, sugar: 2, protein: 5, fiber: 3 },
            },
        }],
    }),

    dillWeed: ingredientFactory('Dill Weed', {
        products: [{
            brand: '365', variant: 'Organic', size: 0.46, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 3.99, link: 'https://www.amazon.com/365-Everyday-Value-Organic-Dill/dp/B074H773GP' }],
            nutrition: {
                [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    whiteVinegar: ingredientFactory('White Vinegar', {
        products: [{
            brand: '365', variant: 'Organic Distilled', size: 32, sizeUnit: u.fluidOunce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 2.99, link: 'https://www.amazon.com/365-Everyday-Value-Organic-Distilled/dp/B074J6FD4L' }],
            nutrition: {
                [u.tsp.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    thyme: ingredientFactory('Thyme', {
        products: [{
            brand: '365', variant: 'Organic', size: 0.67, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 3.99, link: 'https://www.amazon.com/365-Everyday-Value-Organic-Thyme/dp/B074HBKSCL' }],
            nutrition: {
                [u.tsp.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    avocadoOil: ingredientFactory('Avocado Oil', {
        shimmerAt: 330,
        products: [{
            brand: 'Chosen Foods', variant: 'Organic 100% Avocado Oil', size: 16.9, sizeUnit: u.fluidOunce, organic: true,
            listings: [{ price: 14.99, link: 'https://www.amazon.com/CHOSEN-FOODS-Organic-100-Avocado/dp/B0CTCXXG2J' }],
            nutrition: {
                [u.spray.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
                [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 124, fat: 14, saturatedFat: 1.6, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    honeyDijonMustard: ingredientFactory('Honey Dijon Mustard', {
        products: [{
            brand: 'SideDish', variant: 'Honey Dijon Dressing', size: 8, sizeUnit: u.fluidOunce,
            listings: [{ price: 9.99, link: 'https://www.amazon.com/SideDish-Honey-Dijon-Dressing-OZ/dp/B0CSTW8YFP' }],
            nutrition: {
                [u.gram.name]: { servings: 1, servingSize: 15, calories: 50, fat: 4.5, saturatedFat: 0.5, transFat: 0, cholesterol: 0, carbs: 3, sodium: 90, sugar: 3, protein: 0, fiber: 0 },
            },
        }],
    }),

    orange: ingredientFactory('Orange', {
        products: [{
            brand: 'Whole Foods Market', variant: 'Organic Navel Orange', size: 1, sizeUnit: u.pound, bulk: true, organic: true,
            listings: [{ store: stores.wholeFoods, price: 2.29, link: 'https://www.amazon.com/dp/B000P6L3ZU' }],
            nutrition: {
                // USDA FDC 169917, Oranges, raw, navels. 1 fruit (2-7/8" dia) = 140 g. Folate is DFE.
                [u.unit.name]: { servings: 1, servingSize: 1, calories: 68.6, fat: 0.21, saturatedFat: 0.0238, transFat: 0, cholesterol: 0, carbs: 17.5, sodium: 1.4, sugar: 11.9, protein: 1.274, fiber: 3.08, potassium: 232.4, magnesium: 15.4, calcium: 60.2, iron: 0.182, zinc: 0.112, copper: 0.0546, selenium: 0, manganese: 0.0406, phosphorus: 32.2, folate: 47.6, thiamin: 0.0952, riboflavin: 0.0714, niacin: 0.595, vitaminB6: 0.1106, vitaminA: 16.8, vitaminC: 82.74, vitaminE: 0.21, vitaminK1: 0, choline: 11.76 },
                [u.ounce.name]: { servings: 16, servingSize: 1, calories: 13.8913, fat: 0.0425, saturatedFat: 0.0048, transFat: 0, cholesterol: 0, carbs: 3.5438, sodium: 0.2835, sugar: 2.4097, protein: 0.258, fiber: 0.6237, potassium: 47.053, magnesium: 3.1184, calcium: 12.1903, iron: 0.0369, zinc: 0.0227, copper: 0.0111, selenium: 0, manganese: 0.0082, phosphorus: 6.5204, folate: 9.6388, thiamin: 0.0193, riboflavin: 0.0145, niacin: 0.1205, vitaminB6: 0.0224, vitaminA: 3.4019, vitaminC: 16.7546, vitaminE: 0.0425, vitaminK1: 0, choline: 2.3814 },
            },
        },
        {
            brand: 'Organic', variant: 'Valencia', size: 1, sizeUnit: u.unit,
            listings: [{ price: 1.32, link: 'https://www.amazon.com/365-by-Whole-Foods-Market/dp/B003TQ3554' }],
            nutrition: {
                // USDA FDC 169916, Oranges, raw, California, valencias. 1 fruit (2-5/8" dia) = 121 g. Folate is DFE. Selenium, vitamin E, vitamin K, and choline are not reported.
                [u.unit.name]: { servings: 1, servingSize: 1, calories: 62, fat: 0.2, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 15, sodium: 0, sugar: 12, protein: 1, fiber: 3, potassium: 216.6, magnesium: 12.1, calcium: 48.4, iron: 0.1089, zinc: 0.0726, copper: 0.0448, manganese: 0.0278, phosphorus: 20.57, folate: 47.19, thiamin: 0.1053, riboflavin: 0.0484, niacin: 0.3315, vitaminB6: 0.0762, vitaminA: 14.52, vitaminC: 58.685 },
            },
        }],
    }),

    arugula: ingredientFactory('Arugula', {
        products: [{
            brand: '365', variant: 'Organic Baby Arugula Salad', size: 5, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 3.99, link: 'https://www.amazon.com/365-Whole-Foods-Market-Organic/dp/B09ZHX8Y9V' }],
            nutrition: {
                [u.gram.name]: { servings: 1, servingSize: 100, calories: 25, fat: 0.7, saturatedFat: 0.1, transFat: 0, cholesterol: 0, carbs: 4, sodium: 27, sugar: 2, protein: 3, fiber: 2 },
            },
        }],
    }),

    sourCream: ingredientFactory('Sour Cream', {
        products: [{
            brand: '365', variant: 'Organic', size: 16, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 3.39, link: 'https://www.amazon.com/365-Whole-Foods-Market-Organic/dp/B07BS4YGL5' }],
            nutrition: {
                [u.tbsp.name]: { servings: 8, servingSize: 2, calories: 60, fat: 5, saturatedFat: 3, transFat: 0, cholesterol: 0, carbs: 2, sodium: 20, sugar: 2, protein: 1, fiber: 0 },
            },
        },
        {
            brand: 'Organic Valley', variant: 'Organic Sour Cream (16 oz)', size: 16, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 5.49, link: 'https://www.amazon.com/dp/B000O6GA5O' }],
            nutrition: {
                [u.tbsp.name]: { servings: 15, servingSize: 2, calories: 60, fat: 5, saturatedFat: 3.5, transFat: 0, cholesterol: 25, carbs: 2, sodium: 20, sugar: 1, protein: 1, fiber: 0 },
            },
        }],
    }),

    paprika: ingredientFactory('Paprika', {
        products: [{
            brand: '365', variant: 'Organic', size: 1.69, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 3.99, link: 'https://www.amazon.com/365-Everyday-Value-Organic-Paprika/dp/B074H81LWT' }],
            nutrition: {
                [u.tsp.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    garlicPowder: ingredientFactory('Garlic Powder', {
        products: [{
            brand: '365', variant: 'Organic', size: 2.33, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 3.99, link: 'https://www.amazon.com/365-Everyday-Value-Organic-Garlic/dp/B00JJZ57FK' }],
            nutrition: {
                [u.tsp.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    onionPowder: ingredientFactory('Onion Powder', {
        products: [{
            brand: '365', variant: 'Organic', size: 2.33, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 3.99, link: 'https://www.amazon.com/365-Everyday-Value-Organic-Onion/dp/B00DQMKSY4' }],
            nutrition: {
                [u.tsp.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    mayonnaise: ingredientFactory('Mayonnaise', {
        products: [{
            brand: '365', variant: 'Organic Squeezable', size: 11.2, sizeUnit: u.fluidOunce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 3.79, link: 'https://www.amazon.com/365-Everyday-Value-Mayonnaise-Squeezable/dp/B074H64C5R' }],
            nutrition: {
                [u.cup.name]: { servings: 1, servingSize: 1, calories: 1500, fat: 165, saturatedFat: 25, transFat: 0, cholesterol: 100, carbs: 0, sodium: 1400, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    babyBellaMushroom: ingredientFactory('Baby Bella Mushroom', {
        products: [{
            brand: '365', variant: 'Organic Whole', size: 8, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 3.79, link: 'https://www.amazon.com/365-Everyday-Value-Organic-Mushrooms/dp/B07NQDLF47' }],
            nutrition: {
                [u.gram.name]: { servings: 2, servingSize: 84, calories: 18, fat: 0.29, saturatedFat: 0.05, transFat: 0, cholesterol: 0, carbs: 3.3, sodium: 8, sugar: 2.1, protein: 1.772, fiber: 1.1 },
            },
        }],
    }),

    abbotPeaItalianSausage: ingredientFactory('Abbot\'s Plant-Based Italian Sausage', {
        products: [{
            brand: "Abbot's", size: 10, sizeUnit: u.ounce,
            listings: [{ price: 9.49, link: 'https://www.amazon.com/Abbots-Plant-Based-Italian-Gluten-Free-High-Protein/dp/B0FB447RLJ' }],
            nutrition: {
                [u.bag.name]: { servings: 1, servingSize: 1, calories: 570, fat: 34, saturatedFat: 6, transFat: 0, cholesterol: 0, carbs: 23, sodium: 1700, sugar: 3, protein: 45, fiber: 8 },
            },
        }],
    }),

    egg: ingredientFactory('Egg', {
        products: [{
            brand: '365', variant: 'Organic Large Brown Grade A (12 Count)', size: 12, sizeUnit: u.unit, organic: true,
            listings: [{ store: stores.wholeFoods, price: 5.99, link: 'https://www.amazon.com/365-Everyday-Value-Brown-Organic/dp/B07PDH5138' }],
            nutrition: {
                [u.unit.name]: { servings: 12, servingSize: 1, calories: 80, fat: 5, saturatedFat: 2, transFat: 0, cholesterol: 210, carbs: 0, sodium: 80, sugar: 0, protein: 7, fiber: 0 },
            },
        },
        {
            brand: '365', variant: 'Organic Extra Large Brown Grade A (12 Count)', size: 12, sizeUnit: u.unit, organic: true,
            listings: [{ store: stores.wholeFoods, price: 6.29, link: 'https://www.amazon.com/dp/B074H5HG3G' }],
            nutrition: {
                [u.unit.name]: { servings: 12, servingSize: 1, calories: 80, fat: 5, saturatedFat: 2, transFat: 0, cholesterol: 210, carbs: 0, sodium: 80, sugar: 0, protein: 7, fiber: 0 },
            },
        }],
    }),

    spaghettiSauce: ingredientFactory('Spaghetti Sauce', {
        products: [{
            brand: '365', variant: 'Organic 4 Cheese Pasta Sauce', size: 25, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 3.49, link: 'https://www.amazon.com/365-Everyday-Value-Organic-Cheese/dp/B074H66176' }],
            nutrition: {
                [u.bag.name]: { servings: 1, servingSize: 1, calories: 420, fat: 21, saturatedFat: 6, transFat: 0, cholesterol: 30, carbs: 48, sodium: 2460, sugar: 24, protein: 18, fiber: 12 },
            },
        }],
    }),

    bakingSoda: ingredientFactory('Baking Soda', {
        products: [{
            brand: 'Arm & Hammer', size: 16, sizeUnit: u.ounce,
            listings: [{ price: 4.50, link: 'https://www.amazon.com/Arm-Hammer-Pure-Baking-Soda/dp/B00K1JFAVE' }],
            nutrition: {
                [u.tsp.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    pankoBreadCrumbs: ingredientFactory('Panko Bread Crumbs', {
        products: [{
            brand: '365', size: 8, sizeUnit: u.ounce,
            listings: [{ store: stores.wholeFoods, price: 1.99, link: 'https://www.amazon.com/365-Everyday-Value-Panko-Crumbs/dp/B074H5LYGT' }],
            nutrition: {
                [u.cup.name]: { servings: 8, servingSize: 0.333, calories: 110, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 23, sodium: 100, sugar: 1, protein: 4, fiber: 1 },
            },
        }],
    }),

    parsleyFlakes: ingredientFactory('Parsley Flakes', {
        products: [{
            brand: '365', variant: 'Organic Parsley', size: 0.24, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 3.99, link: 'https://www.amazon.com/365-Everyday-Value-Organic-Parsley/dp/B074H81M9K' }],
            nutrition: {
                [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    lentilSpaghetti: ingredientFactory('Lentil Spaghetti', {
        products: [{
            brand: 'Whole Foods Market', variant: 'Organic Red Lentil Gluten Free', size: 8, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 3.29, link: 'https://www.amazon.com/Whole-Foods-Market-Organic-Spaghetti/dp/B07FX14M71' }],
            nutrition: {
                // 2 oz (56g / 1/4 package) dry, 4 servings per container
                [u.ounce.name]: { servings: 4, servingSize: 2, calories: 210, fat: 1, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 36, sodium: 0, sugar: 0.99, protein: 15, fiber: 6 },
            },
        }],
    }),

    instantOatmeal: ingredientFactory('Instant Oatmeal (Maple & Brown Sugar, Lower Sugar)', {
        products: [{
            brand: 'Quaker', variant: 'Lower Sugar, Maple & Brown Sugar (1.19 oz, Pack of 44)', listings: [{ store: stores.amazon, price: 13.72, discount: { subscribeAndSave15: true }, link: 'https://www.amazon.com/dp/B094TG5HDJ' }], size: 44, sizeUnit: u.unit,
        }],
        nutrition: {
            [u.unit.name]: { servings: 44, servingSize: 1, calories: 120, fat: 2, saturatedFat: 0.5, transFat: 0, cholesterol: 0, carbs: 24, sodium: 240, sugar: 4, protein: 4, fiber: 3 },
        },
    }),

    whiteOnion: ingredientFactory('White Onion', {
        products: [{
            brand: 'Organic', size: 1, sizeUnit: u.unit,
            listings: [{ price: 1.49, link: 'https://www.amazon.com/Organic-White-Onion-1-Each/dp/B0787Z3T3B' }],
            nutrition: {
                [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 4, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 1, sodium: 0, sugar: 0.4, protein: 0, fiber: 0 },
            },
        }],
    }),

    blackPepper: ingredientFactory('Black Pepper', {
        products: [{
            brand: '365', variant: 'Organic Ground (1.8 oz)', size: 1.8, sizeUnit: u.ounce, organic: true,
            listings: [
                { store: stores.wholeFoods, price: 4.29, link: 'https://www.amazon.com/dp/B074H6GRM7' },
                { store: stores.amazon, price: 4.69, discount: { subscribeAndSave5: true }, link: 'https://www.amazon.com/dp/B075M4KPWW' },
            ],
            nutrition: {
                [u.tsp.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
                [u.ounce.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }, {
            brand: 'Watkins', variant: 'Organic Ground (4 oz Tin)', listings: [{ store: stores.amazon, price: 6.99, discount: { subscribeAndSave5: true }, link: 'https://www.amazon.com/dp/B0B5YCWGST' }], size: 4, sizeUnit: u.ounce, organic: true,
            nutrition: {
                [u.tsp.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
                [u.ounce.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    asianSaladKit: ingredientFactory('Asian Inspired Salad Kit', {
        products: [{
            brand: '365', variant: 'Organic Asian Inspired (12 oz)', listings: [{ store: stores.wholeFoods, price: 5.99, link: 'https://www.amazon.com/dp/B07B67Y9MH' }], size: 1, sizeUnit: u.unit,
        }],
        nutrition: {
            [u.unit.name]: { servings: 1, servingSize: 1, calories: 340, fat: 18, saturatedFat: 2, transFat: 0, cholesterol: 0, carbs: 28, sodium: 780, sugar: 12, protein: 6, fiber: 6 },
        },
    }),

    blueZonesBasilPestoVeggieBowl: ingredientFactory('Blue Zones Kitchen Basil Pesto Veggie Bowl', {
        products: [{
            brand: 'Blue Zones Kitchen', variant: 'Basil Pesto Veggie Bowl', size: 8.5, sizeUnit: u.ounce, packageUnit: u.unit,
            listings: [{ store: stores.wholeFoods, price: 7.99, link: 'https://www.wholefoodsmarket.com/grocery/product/blue-zones-blue-zones-kitchen-basil-pesto-veggie-bowl-8-5-ounce-b0f24t4vqj' }],
        }],
        nutrition: {
            // 1 bowl (8.5 oz) = 1 serving, per the product label. Label micronutrients: calcium 80 mg, iron 2.6 mg, potassium 540 mg.
            [u.unit.name]: { servings: 1, servingSize: 1, calories: 320, fat: 21, saturatedFat: 2.5, transFat: 0, cholesterol: 0, carbs: 27, sodium: 550, sugar: 3, protein: 9, fiber: 7, calcium: 80, iron: 2.6, potassium: 540 },
        },
    }),

    carrot: ingredientFactory('Carrots', {
        products: [{
            brand: '365', variant: 'Organic Shredded (10 oz)', listings: [{ store: stores.wholeFoods, price: 2.99, link: 'https://www.amazon.com/dp/B078J1FS9V' }], size: 10, sizeUnit: u.ounce,
        }, {
            brand: 'CAL ORGANIC', variant: 'Organic Whole (16 oz)', listings: [{ store: stores.wholeFoods, price: 1.79, link: 'https://www.amazon.com/dp/B00E3JELZ4' }], size: 16, sizeUnit: u.ounce, organic: true,
        },
        {
            brand: 'Whole Foods Market', variant: 'Organic Whole Carrots (32 oz bag)', size: 32, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 3.29, link: 'https://www.amazon.com/dp/B07FY873SS' }],
            nutrition: {
                // USDA FDC 170393, Carrots, raw, scaled from per 100 g to 1 oz (28.3495 g). Folate is DFE.
                [u.ounce.name]: { servings: 32, servingSize: 1, calories: 11.62, fat: 0.07, saturatedFat: 0.01, transFat: 0, cholesterol: 0, carbs: 2.72, sodium: 19.56, sugar: 1.34, protein: 0.26, fiber: 0.79, potassium: 90.7184, magnesium: 3.4019, calcium: 9.3553, iron: 0.085, zinc: 0.068, copper: 0.0128, selenium: 0.0283, manganese: 0.0405, phosphorus: 9.9223, folate: 5.3864, thiamin: 0.0187, riboflavin: 0.0164, niacin: 0.2787, vitaminB6: 0.0391, vitaminA: 236.7, vitaminC: 1.6726, vitaminE: 0.1871, vitaminK1: 3.7421, choline: 2.4948 },
            },
        }],
        nutrition: {
            // USDA FDC 170393, Carrots, raw. 1 cup chopped = 128 g. Folate is DFE.
            [u.cup.name]:  { servings: 1, servingSize: 1, calories: 52,  fat: 0,    saturatedFat: 0,   transFat: 0, cholesterol: 0, carbs: 12, sodium: 88, sugar: 6, protein: 1,   fiber: 3, potassium: 409.6, magnesium: 15.36, calcium: 42.24, iron: 0.384, zinc: 0.3072, copper: 0.0576, selenium: 0.128, manganese: 0.183, phosphorus: 44.8, folate: 24.32, thiamin: 0.0845, riboflavin: 0.0742, niacin: 1.2582, vitaminB6: 0.1766, vitaminA: 1068.8, vitaminC: 7.552, vitaminE: 0.8448, vitaminK1: 16.896, choline: 11.264 },
            // USDA FDC 170393, Carrots, raw, scaled from per 100 g to the existing 32 kcal unit serving (78.04878 g). Folate is DFE.
            [u.unit.name]: { servings: 5, servingSize: 1, calories: 32, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 7, sodium: 54, sugar: 4, protein: 1, fiber: 2, potassium: 249.7561, magnesium: 9.3659, calcium: 25.7561, iron: 0.2341, zinc: 0.1873, copper: 0.0351, selenium: 0.078, manganese: 0.1116, phosphorus: 27.3171, folate: 14.8293, thiamin: 0.0515, riboflavin: 0.0453, niacin: 0.7672, vitaminB6: 0.1077, vitaminA: 651.7073, vitaminC: 4.6049, vitaminE: 0.5151, vitaminK1: 10.3024, choline: 6.8683 },
        },
        conversions: {
            [u.cup.name]: { to: u.pound, factor: 0.24 },
        },
    }),

    edamame: ingredientFactory('Shelled Edamame', {
        products: [{
            brand: '365', variant: 'Organic Frozen Shelled (12 oz)', listings: [{ store: stores.wholeFoods, price: 3.49, link: 'https://www.amazon.com/dp/B074H6S8D8' }], size: 12, sizeUnit: u.ounce, packageUnit: u.bag,
        }],
        nutrition: {
            [u.cup.name]: { servings: 1, servingSize: 1, calories: 190, fat: 8, saturatedFat: 1, transFat: 0, cholesterol: 0, carbs: 14, sodium: 9, sugar: 3, protein: 17, fiber: 8 },
        },
        conversions: {
            [u.cup.name]: { to: u.ounce, factor: 5.3 },  // 1 cup shelled ≈ 5.3 oz
        },
    }),

    yellowOnion: ingredientFactory('Yellow Onion', {
        products: [{
            brand: 'Whole Foods Market', variant: 'Organic, Loose', listings: [{ store: stores.wholeFoods, price: 2.99, link: 'https://www.amazon.com/dp/B07QV6B5WV' }], size: 1, sizeUnit: u.pound, organic: true, bulk: true,
        }],
        nutrition: {
            [u.cup.name]: { servings: 3, servingSize: 0.5, calories: 32, fat: 0.08, saturatedFat: 0.03, transFat: 0, cholesterol: 0, carbs: 7, sodium: 3.2, sugar: 3.392, protein: 0.88, fiber: 1.4 },
        },
        conversions: {
            [u.cup.name]:  { to: u.pound, factor: 0.35 },  // 1 cup chopped onion ≈ 160g ≈ 0.35 lb
            [u.unit.name]: { to: u.cup, factor: 1 },       // 1 medium onion ≈ 1 cup chopped
        },
    }),

    cabbage: ingredientFactory('Green Cabbage', {
        products: [{
            brand: 'Whole Foods Market', variant: 'Organic, Loose (~2.5 lb head)', listings: [{ store: stores.wholeFoods, price: 1.99, link: 'https://www.amazon.com/dp/B0787TK5FV' }], size: 1, sizeUnit: u.pound, organic: true, bulk: true,
        }],
        nutrition: {
            [u.cup.name]: { servings: 1, servingSize: 1, calories: 22, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 5, sodium: 16, sugar: 3, protein: 1, fiber: 2 },
        },
        conversions: {
            [u.cup.name]: { to: u.pound, factor: 0.2 },  // 1 cup shredded cabbage ≈ 89g ≈ 0.2 lb
        },
    }),

    coleslawMix: ingredientFactory('Coleslaw Mix', {
        // Green cabbage, red cabbage, and carrots
        products: [{
            brand: '365', variant: 'Organic (12 oz)', listings: [{ store: stores.wholeFoods, price: 3.49, link: 'https://www.amazon.com/dp/B07FWN3244' }], size: 12, sizeUnit: u.ounce, packageUnit: u.bag,
        }],
        nutrition: {
            // Label.
            [u.cup.name]: { servings: 4, servingSize: 1, calories: 25, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 6, sodium: 30, sugar: 3, protein: 1, fiber: 2 },
        },
        conversions: {
            // 12 oz bag / 4 servings = 3 oz per cup serving (matches label's 85g ≈ 3 oz)
            [u.cup.name]: { to: u.ounce, factor: 3 },
        },
    }),

    greenOnion: ingredientFactory('Green Onion', {
        products: [{
            brand: 'Whole Foods Market', variant: 'Green Onions (Scallions), One Bunch', listings: [{ store: stores.wholeFoods, price: 1.99, link: 'https://www.amazon.com/dp/B002B9280S' }], size: 1, sizeUnit: u.bunch, packageUnit: u.bunch,
        }],
        nutrition: {
            [u.unit.name]: { servings: 1, servingSize: 1, calories: 5, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 1, sodium: 5, sugar: 0, protein: 0, fiber: 0 },
        },
        conversions: {
            [u.unit.name]: { to: u.bunch, factor: 1 / 5 },  // 5 scallions per bunch
        },
    }),

    almond: ingredientFactory('Almonds', {
        products: [{
            brand: '365', variant: 'Whole Raw Almonds (16 oz)', size: 16, sizeUnit: u.ounce,
            listings: [
                { store: stores.wholeFoods, price: 7.90, link: 'https://www.amazon.com/dp/B074VDBQNL' },
                { store: stores.amazon, price: 7.50, subscribeAndSave: true, link: 'https://www.amazon.com/dp/B074VDBQNL' },
            ],
        }],
        nutrition: {
            // USDA FDC 170567, Nuts, almonds. 1 oz (23 whole kernels) = 28.3495 g. Folate is DFE.
            [u.handful.name]: { servings: 1, servingSize: 1, calories: 164, fat: 14, saturatedFat: 1, transFat: 0, cholesterol: 0, carbs: 6, sodium: 0, sugar: 1, protein: 6, fiber: 3, potassium: 207.8, magnesium: 76.5436, calcium: 76.2602, iron: 1.0518, zinc: 0.8845, copper: 0.292, selenium: 1.1623, manganese: 0.618, phosphorus: 136.4, folate: 12.4738, thiamin: 0.0581, riboflavin: 0.3232, niacin: 1.0263, vitaminB6: 0.0388, vitaminE: 7.2575, choline: 14.7701 },
        },
        conversions: {
            [u.handful.name]: { to: u.ounce, factor: 1 },
        },
    }),

    whiteMiso: ingredientFactory('White Miso', {
        nutrition: {
            [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 35, fat: 1, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 5, sodium: 600, sugar: 1, protein: 2, fiber: 0 },
        },
    }),

    tamari: ingredientFactory('Tamari (Low-Sodium)', {
        nutrition: {
            [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 11, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 1, sodium: 700, sugar: 0, protein: 2, fiber: 0 },
        },
    }),

    riceVinegar: ingredientFactory('Rice Vinegar', {
        nutrition: {
            [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 3, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 1, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
        },
    }),

    sesameSeed: ingredientFactory('Sesame Seeds', {
        nutrition: {
            [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 52, fat: 4, saturatedFat: 1, transFat: 0, cholesterol: 0, carbs: 2, sodium: 1, sugar: 0, protein: 2, fiber: 1 },
        },
    }),

    limeJuice: ingredientFactory('Lime Juice', {
        nutrition: {
            [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 4, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 1, sodium: 1, sugar: 0, protein: 0, fiber: 0 },
        },
    }),

    creamySesameDressing: ingredientFactory('Creamy Sesame Salad Dressing', {
        products: [{
            brand: 'SideDish', variant: 'Creamy Sesame (8 fl oz)', listings: [{ store: stores.wholeFoods, price: 6.53, link: 'https://www.amazon.com/dp/B0CR56SHBK' }], size: 8, sizeUnit: u.fluidOunce,
        }],
        nutrition: {
            // Label.
            [u.tbsp.name]: { servings: 7, servingSize: 2, calories: 100, fat: 7, saturatedFat: 1, transFat: 0, cholesterol: 0, carbs: 9, sodium: 330, sugar: 6, protein: 2, fiber: 1 },
        },
    }),

    quinoa: ingredientFactory('Cooked Quinoa', {
        nutrition: {
            [u.cup.name]: { servings: 1, servingSize: 1, calories: 222, fat: 3.6, saturatedFat: 0.4, transFat: 0, cholesterol: 0, carbs: 39, sodium: 13, sugar: 1.6, protein: 8.1, fiber: 5.2 },
        },
    }),

    blackBean: ingredientFactory('Black Beans', {
        products: [{
            brand: '365', variant: 'Organic Black Beans (15 oz)', size: 15, sizeUnit: u.ounce, organic: true, packageUnit: u.can,
            listings: [{ store: stores.wholeFoods, price: 1.39, link: 'https://www.amazon.com/dp/B074H6QVKY' }],
        }, {
            brand: '365', variant: 'Organic Unsalted Black Beans (13.4 oz)', size: 13.4, sizeUnit: u.ounce, organic: true, packageUnit: u.can,
            listings: [{ store: stores.amazon, price: 1.31, subscribeAndSave: true, link: 'https://www.amazon.com/dp/B074H55M1H' }],
        }],
        nutrition: {
            // USDA FDC 175238, Beans, black, mature seeds, canned, low sodium. 1 cup = 240 g. Folate is DFE.
            [u.cup.name]: { servings: 1, servingSize: 1, calories: 218, fat: 0.9, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 40, sodium: 460, sugar: 1, protein: 14.5, fiber: 16.6, potassium: 739.2, magnesium: 84, calcium: 84, iron: 4.56, zinc: 1.296, copper: 0.4608, selenium: 3.12, manganese: 0.5592, phosphorus: 259.2, folate: 146.4, thiamin: 0.336, riboflavin: 0.288, niacin: 1.488, vitaminB6: 0.132, vitaminC: 6.48, vitaminE: 1.488, vitaminK1: 5.52, choline: 55.68 },
        },
    }),

    chickpeas: ingredientFactory('Chickpeas (Garbanzo Beans)', {
        conversions: {
            [u.cup.name]: { to: u.ounce, factor: 13.4 / 1.5 },  // 13.4 oz per ~1.5 cups (3 × ½ cup servings)
        },
        products: [{
            brand: '365', variant: 'Organic Unsalted (13.4 oz)', listings: [
                { store: stores.wholeFoods, price: 1.38, link: 'https://www.amazon.com/dp/B074H5SRPW' },
                { store: stores.amazon, price: 1.31, subscribeAndSave: true, link: 'https://www.amazon.com/dp/B074H5SRPW' },
            ], size: 13.4, sizeUnit: u.ounce, packageUnit: u.can,
        }],
        nutrition: {
            // USDA FDC 173801, Chickpeas, canned, drained, rinsed in tap water. 1 cup = 152 g. Folate is DFE. Choline is not reported.
            [u.cup.name]: { servings: 1, servingSize: 1, calories: 220, fat: 4, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 36, sodium: 20, sugar: 2, protein: 12, fiber: 10, potassium: 165.7, magnesium: 36.48, calcium: 65.36, iron: 1.4896, zinc: 0.8968, copper: 0.38, selenium: 4.712, manganese: 1.216, phosphorus: 121.6, folate: 62.32, thiamin: 0.038, riboflavin: 0.0228, niacin: 0.19, vitaminB6: 0.1763, vitaminA: 1.52, vitaminC: 0.152, vitaminE: 0.4408, vitaminK1: 5.168 },
        },
    }),

    cannelliniBean: ingredientFactory('Cannellini Beans', {
        conversions: {
            [u.cup.name]: { to: u.ounce, factor: 13.4 / 1.5 },  // 13.4 oz per 1.5 cups (3 × ½ cup servings)
        },
        products: [{
            brand: '365', variant: 'Organic Unsalted (13.4 oz)',             listings: [{ store: stores.wholeFoods, price: 1.59, link: 'https://www.amazon.com/dp/B074H5J2V7' }], size: 13.4, sizeUnit: u.ounce, packageUnit: u.can,
        }, {
            // Subscribe & Save option is the salted can. Nutrition stays on the unsalted beans.
            brand: '365', variant: 'Organic Cannellini, sea salt (15.5 oz)', listings: [{ store: stores.amazon, price: 1.42, subscribeAndSave: true, link: 'https://www.amazon.com/dp/B074H54XM2' }], size: 15.5, sizeUnit: u.ounce, packageUnit: u.can,
        }],
        nutrition: {
            [u.cup.name]: { servings: 1, servingSize: 1, calories: 180, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 32, sodium: 10, sugar: 2, protein: 12, fiber: 12 },
        },
    }),

    macadamiaNutMilk: ingredientFactory('Macadamia Nut Milk', {
        requiresDateLabel: true,
        conversions: {
            // Label serving is 8 fl oz (240 ml). USDA branded Milkadamia Unsweetened lists that serving as 240 g.
            [u.cup.name]: { to: u.gram, factor: 240 },
            [u.gram.name]: { to: u.cup, factor: 1 / 240 },
        },
        products: [{
            brand: 'Milkadamia', variant: 'Unsweetened', listings: [{ store: stores.wholeFoods, link: 'https://www.amazon.com/dp/B01JZ0BY8C', price: 6.19 }], size: 32, sizeUnit: u.fluidOunce,
            nutrition: {
                // Label, 8 fl oz (240 ml): 40 kcal, 3.5 g fat, 0.5 g saturated fat, 100 mg sodium, 0.99 g carbs, 0 g fiber, 0 g sugar, 1 g protein, 390 mg calcium, 0.1 mg iron.
                [u.cup.name]: { servings: 4, servingSize: 1, calories: 40, fat: 3.5, saturatedFat: 0.5, transFat: 0, cholesterol: 0, carbs: 0.99, sodium: 100, sugar: 0, protein: 1, fiber: 0, calcium: 390, iron: 0.1 },
            },
        }, {
            brand: 'Milkadamia', variant: 'Unsweetened 6-pack, 32 oz each', listings: [{ store: stores.amazon, link: 'https://www.amazon.com/dp/B01JZ0BY8C', price: 29.34, subscribeAndSave: true }], size: 192, sizeUnit: u.fluidOunce,
            nutrition: {
                // Same label as the 32 oz carton.
                [u.cup.name]: { servings: 4, servingSize: 1, calories: 40, fat: 3.5, saturatedFat: 0.5, transFat: 0, cholesterol: 0, carbs: 0.99, sodium: 100, sugar: 0, protein: 1, fiber: 0, calcium: 390, iron: 0.1 },
            },
        }],
    }),

    macadamiaNut: ingredientFactory('Macadamia Nut', {
        defaultBrand: 'Blueprint',
        conversions: {
            [u.cup.name]: { to: u.ounce, factor: 4 },  // 1 cup ≈ 4 oz by weight
            [u.gram.name]: { to: u.cup, factor: 1 / 113.4 },  // 1 cup ≈ 113g by weight
        },
        products: [
            {
                brand: '365', variant: 'Organic Raw', listings: [{ store: stores.wholeFoods, link: 'https://www.wholefoodsmarket.com/product/365-by-whole-foods-market-organic-macadamia-nuts-8-oz-b086hk83yf', price: 10.79 }], size: 8, sizeUnit: u.ounce, organic: true,
                nutrition: {
                    // USDA FDC 170178, Nuts, macadamia nuts, raw. 1 cup = 134 g. Folate is DFE. Vitamin K and choline are not reported.
                    [u.cup.name]: { servings: 1, servingSize: 1, calories: 960, fat: 95, saturatedFat: 15, transFat: 0, cholesterol: 0, carbs: 18, sodium: 7, sugar: 6, protein: 11, fiber: 9, potassium: 493.1, magnesium: 174.2, calcium: 113.9, iron: 4.9446, zinc: 1.742, copper: 1.013, selenium: 4.824, manganese: 5.5342, phosphorus: 251.9, folate: 14.74, thiamin: 1.608, riboflavin: 0.2171, niacin: 3.3098, vitaminB6: 0.3685, vitaminC: 1.608, vitaminE: 0.7236 },
                },
            },
            {
                brand: 'Blueprint', variant: 'Raw Macadamia Nuts (4 oz)', listings: [{ store: stores.amazon, link: 'https://www.amazon.com/dp/B0DNGJFBS1', price: 12 }], size: 4, sizeUnit: u.ounce, organic: false,
                nutrition: {
                    // Label macros. USDA FDC 170178, Nuts, macadamia nuts, raw, scaled from per 100 g to 1 cup (4 oz = 113.398 g). Folate is DFE. Vitamin K and choline are not reported.
                    [u.cup.name]: { servings: 1, servingSize: 1, calories: 840, fat: 88, saturatedFat: 16, transFat: 0, cholesterol: 0, carbs: 16, sodium: 8, sugar: 4, protein: 8, fiber: 12, potassium: 417.3046, magnesium: 147.4174, calcium: 96.3883, iron: 4.1844, zinc: 1.4742, copper: 0.8573, selenium: 4.0823, manganese: 4.6833, phosphorus: 213.1882, folate: 12.4738, thiamin: 1.3608, riboflavin: 0.1837, niacin: 2.8009, vitaminB6: 0.3118, vitaminC: 1.3608, vitaminE: 0.6123 },
                },
            },
        ],
    }),

    cocoaNibs: ingredientFactory('Cocoa Nibs', {
        products: [{
            // Viva label, 3 tbsp (30 g): 190 kcal, 16 g fat, 9 g sat fat, 5 mg sodium, 9 g carbs, 8 g fiber, 1 g sugar, 4 g protein. 3 tbsp = 9 tsp.
            brand: 'Viva Naturals', variant: 'Organic Cacao Nibs (16 oz)', size: 16, sizeUnit: u.ounce, organic: true,
            listings: [
                { store: stores.amazon, price: 20.99, link: 'https://www.amazon.com/dp/B00MGW81YM' },
                { store: stores.amazon, price: 18.89, subscribeAndSave: true, link: 'https://www.amazon.com/dp/B00MGW81YM' },
            ],
            nutrition: {
                [u.tsp.name]: { servings: 1, servingSize: 1, calories: 190 / 9, fat: 16 / 9, saturatedFat: 1, transFat: 0, cholesterol: 0, carbs: 1, sodium: 5 / 9, sugar: 1 / 9, protein: 4 / 9, fiber: 8 / 9 },
            },
        }, {
            brand: 'Navitas', variant: 'Organics Cacao Nibs (8 oz)', size: 8, sizeUnit: u.ounce,
            listings: [{ store: stores.wholeFoods, link: 'https://www.amazon.com/dp/B000OQ4A3S' }],
            nutrition: {
                [u.tsp.name]: { servings: 1, servingSize: 1, calories: 20, fat: 1.5, saturatedFat: 0.5, transFat: 0, cholesterol: 0, carbs: 1.5, sodium: 0, sugar: 0, protein: 0.3, fiber: 1 },
            },
        }],
    }),

    chiaSeed: ingredientFactory('Chia Seed', {
        products: [{
            brand: '365', variant: 'Organic Black Chia (15 oz)', size: 15, sizeUnit: u.ounce, organic: true,
            listings: [
                { store: stores.wholeFoods, price: 9.49, link: 'https://www.amazon.com/dp/B074HJF6KM' },
                { store: stores.amazon, price: 9.02, subscribeAndSave: true, link: 'https://www.amazon.com/dp/B074HJF6KM' },
            ],
            nutrition: {
                [u.tsp.name]: { servings: 1, servingSize: 1, calories: 19, fat: 1, saturatedFat: 0.1, transFat: 0, cholesterol: 0, carbs: 1.5, sodium: 0, sugar: 0, protein: 1, fiber: 2 },
            },
        }],
    }),

    hempSeed: ingredientFactory('Hemp Seed', {
        products: [{
            brand: '365', variant: 'Organic Hulled Hemp Seed (12 oz)', size: 12, sizeUnit: u.ounce, organic: true,
            listings: [
                { store: stores.wholeFoods, price: 12.28, link: 'https://www.amazon.com/dp/B07MCLHNPQ' },
                { store: stores.amazon, price: 11.67, subscribeAndSave: true, link: 'https://www.amazon.com/dp/B07MCLHNPQ' },
            ],
            nutrition: {
                // USDA FDC 170148, Seeds, hemp seed, hulled. 3 tbsp = 30 g. Folate is DFE. Selenium, vitamin K, and choline are not reported.
                [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 55, fat: 4, saturatedFat: 0.5, transFat: 0, cholesterol: 0, carbs: 1, sodium: 0, sugar: 0.5, protein: 3.3, fiber: 0, potassium: 120, magnesium: 70, calcium: 7, iron: 0.795, zinc: 0.99, copper: 0.16, manganese: 0.76, phosphorus: 165, folate: 11, thiamin: 0.128, riboflavin: 0.0285, niacin: 0.92, vitaminB6: 0.06, vitaminA: 0.1, vitaminC: 0.05, vitaminE: 0.08 },
            },
        }],
    }),

    antiOxidantBerryBlend: ingredientFactory('Antioxidant Berry Blend', {
        conversions: {
            // Label, 1 cup (140 g).
            [u.cup.name]: { to: u.gram, factor: 140 },
            [u.gram.name]: { to: u.cup, factor: 1 / 140 },
        },
        products: [{
            brand: '365', variant: 'Organic Berry Blend (frozen, 10 oz)', listings: [{ store: stores.wholeFoods, link: 'https://www.amazon.com/dp/B074H57SMX' }],
            size: 10, sizeUnit: u.ounce, organic: true,
            nutrition: {
                // Label, 1 cup (140 g): 70 kcal, 0.5 g fat, 0 g saturated fat, 0 mg sodium, 17 g carbs, 5 g fiber, 11 g sugar, 0.99 g protein, 22 mg vitamin C, 20 mg calcium, 0.8 mg iron.
                [u.cup.name]: { servings: 4, servingSize: 1, calories: 70, fat: 0.5, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 17, sodium: 0, sugar: 11, protein: 0.99, fiber: 5, vitaminC: 22, calcium: 20, iron: 0.8 },
            },
        }],
    }),

    vanillaExtract: ingredientFactory('Vanilla Extract', {
        conversions: {
            // USDA SR Legacy vanilla extract: 1 tsp = 4.2 g, so 1 fl oz = 6 tsp = 25.2 g.
            [u.tsp.name]: { to: u.gram, factor: 4.2 },
            [u.gram.name]: { to: u.fluidOunce, factor: 1 / 25.2 },
        },
        products: [{
            brand: 'Frontier Co-op', variant: 'Organic Pure Vanilla Extract (4 fl oz)', listings: [{ store: stores.wholeFoods, link: 'https://www.amazon.com/dp/B00JRCCXRU' }],
            nutrition: { [u.fluidOunce.name]: { servings: 2, servingSize: 2, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 } }, size: 4, sizeUnit: u.fluidOunce, organic: true,
        }],
    }),

    lemonJuice: ingredientFactory('Lemon Juice', {
        products: [{
            brand: '365', variant: 'Organic Lemon Juice', listings: [{ store: stores.wholeFoods, price: 3.49, link: 'https://www.amazon.com/365-Everyday-Value-Organic-Concentrate/dp/B074J5WZS8?th=1' }],
            nutrition: { [u.tsp.name]: { servings: 59, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 } }, size: 10, sizeUnit: u.fluidOunce, organic: true,
        }],
    }),

    cherry: ingredientFactory('Cherry', {
        conversions: {
            [u.unit.name]: { to: u.cup, factor: 1/15 },  // ~15 dark cherries per cup
            [u.cup.name]:  { to: u.ounce, factor: 5 },   // 1 cup dark cherries ≈ 5 oz
            [u.gram.name]: { to: u.cup, factor: 1 / 140 }, // Label, 1 cup (140 g)
        },
        products: [{
            brand: '365', variant: 'Dark Sweet Cherries (frozen, 16 oz)', listings: [{ store: stores.wholeFoods, link: 'https://www.amazon.com/dp/B074H67KX7', price: 4.29 }], size: 16, sizeUnit: u.ounce,
            organic: true,
            nutrition: {
                // Label, 1 cup (140 g): 90 kcal, 0 g fat, 0 mg sodium, 22 g carbs, 3 g fiber, 18 g sugar, 1 g protein, 10 mg vitamin C, 20 mg calcium, 0.5 mg iron.
                [u.cup.name]: { servings: 2, servingSize: 1, calories: 90, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 22, sodium: 0, sugar: 18, protein: 1, fiber: 3, vitaminC: 10, calcium: 20, iron: 0.5 },
            },
        }],
    }),

    celery: ingredientFactory('Celery', {
        products: [{
            brand: 'Whole Foods Market', variant: 'Celery, 1 Each', size: 1, sizeUnit: u.unit,
            listings: [{ store: stores.wholeFoods, price: 3.49, link: 'https://www.amazon.com/dp/B000NSKB80' }],
            nutrition: {
                [u.cup.name]: { servings: 6, servingSize: 0.5, calories: 8, fat: 0.09, saturatedFat: 0.02, transFat: 0, cholesterol: 0, carbs: 1.5, sodium: 40, sugar: 0.677, protein: 0.35, fiber: 0.81 },
            },
        }],
        nutrition: { [u.unit.name]: { servings: 1, servingSize: 1, calories: 6, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 1.5, sodium: 32, sugar: 1, protein: 0.3, fiber: 1 } },
        conversions: {
            [u.tbsp.name]: { to: u.unit, factor: 0.125 },
            [u.unit.name]: { to: u.cup, factor: 0.5 },
        },
    }),

    spinach: ingredientFactory('Spinach', {
        products: [{
            brand: '365', variant: 'Organic Chopped Spinach (Frozen, 16 oz)', listings: [{ store: stores.wholeFoods, price: 3.59, link: 'https://www.amazon.com/dp/B074H5XZTJ' }], size: 16, sizeUnit: u.ounce,
        }],
        nutrition: {
            // 365 Organic Chopped Spinach frozen label, 3/4 cup (85 g): 30 kcal, 0.5 g fat, 0 g saturated fat, 80 mg sodium, 4 g carbs, 3 g fiber, 0 g sugar, 3 g protein, 130 mg calcium, 1.7 mg iron. Scaled to 1 oz.
            [u.ounce.name]: { servings: 1, servingSize: 1, calories: 10.0057, fat: 0.1668, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 1.3341, sodium: 26.6819, sugar: 0, protein: 1.0006, fiber: 1.0006, calcium: 43.3581, iron: 0.567 },
        },
        conversions: {
            // Label: 3/4 cup = 85 g, so 1 cup = 113.333 g = 3.9977 oz.
            [u.cup.name]: { to: u.ounce, factor: 3.9977 },
            [u.gram.name]: { to: u.cup, factor: 0.75 / 85 },
        },
    }),

    kale: ingredientFactory('Kale', {
        products: [{
            brand: '365', variant: 'Organic Chopped (Frozen, 16 oz)', listings: [{ store: stores.wholeFoods, price: 3.59, link: 'https://www.amazon.com/dp/B074H5Y3WB' }], size: 16, sizeUnit: u.ounce,
        }],
        nutrition: { [u.ounce.name]: { servings: 1, servingSize: 1, calories: 8, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 1.5, sodium: 11, sugar: 0.2, protein: 0.7, fiber: 1 } },
        conversions: {
            // Label: 1⅓ cup = 85 g, so 1 cup = 63.75 g. The ounce factor stays the prior 2.25 oz/cup.
            [u.cup.name]: { to: u.ounce, factor: 2.25 },
            [u.gram.name]: { to: u.cup, factor: (4 / 3) / 85 },
        },
    }),

    banana: ingredientFactory('Organic Banana', {
        products: [{
            brand: 'Organic', variant: 'Organic Banana (sold individually)', size: 1, sizeUnit: u.unit, organic: true,
            listings: [{ store: stores.wholeFoods, price: 0.23, link: 'https://www.amazon.com/dp/B0787Y4V6T' }],
            nutrition: {
                // USDA FDC 173944, Bananas, raw. 1 medium (7" to 7-7/8" long) = 118 g. Folate is DFE.
                [u.unit.name]: { servings: 1, servingSize: 1, calories: 105.02, fat: 0.39, saturatedFat: 0.13, transFat: 0, cholesterol: 0, carbs: 26.95, sodium: 1.18, sugar: 14.43, protein: 1.29, fiber: 3.07, potassium: 422.4, magnesium: 31.86, calcium: 5.9, iron: 0.3068, zinc: 0.177, copper: 0.092, selenium: 1.18, manganese: 0.3186, phosphorus: 25.96, folate: 23.6, thiamin: 0.0366, riboflavin: 0.0861, niacin: 0.7847, vitaminB6: 0.4331, vitaminA: 3.54, vitaminC: 10.266, vitaminE: 0.118, vitaminK1: 0.59, choline: 11.564 },
            },
        }],
        nutrition: { [u.unit.name]: { servings: 1, servingSize: 1, calories: 105, fat: 0.3, saturatedFat: 0.1, transFat: 0, cholesterol: 0, carbs: 27, sodium: 1, sugar: 14, protein: 1.3, fiber: 3, potassium: 422.4, magnesium: 31.86, calcium: 5.9, iron: 0.3068, zinc: 0.177, copper: 0.092, selenium: 1.18, manganese: 0.3186, phosphorus: 25.96, folate: 23.6, thiamin: 0.0366, riboflavin: 0.0861, niacin: 0.7847, vitaminB6: 0.4331, vitaminA: 3.54, vitaminC: 10.266, vitaminE: 0.118, vitaminK1: 0.59, choline: 11.564 } },
    }),

    peanutButter: ingredientFactory('Peanut Butter', {
        products: [
            {
                brand: '365', variant: 'Organic Unsweetened', listings: [{ store: stores.wholeFoods, price: 4.19, link: 'https://www.amazon.com/365-Everyday-Value-Organic-Unsweetened/dp/B074H61LYV/ref=sr_1_9_0o_wf' }], size: 16, sizeUnit: u.ounce, organic: true,
                nutrition: {
                    [u.tbsp.name]: { servings: 14, servingSize: 2, calories: 190, fat: 17, saturatedFat: 3.5, transFat: 0, cholesterol: 0, carbs: 6, sodium: 100, sugar: 1, protein: 7, fiber: 2 },
                },
            },
            {
                brand: '365', variant: 'Creamy', listings: [{ store: stores.wholeFoods, price: 2.49, link: 'https://www.amazon.com/365-Everyday-Value-Peanut-Butter/dp/B074H57SPT/ref=sr_1_7_0o_wf' }], size: 16, sizeUnit: u.ounce,
                nutrition: {
                    [u.tbsp.name]: { servings: 14, servingSize: 2, calories: 190, fat: 16, saturatedFat: 2.5, transFat: 0, cholesterol: 0, carbs: 7, sodium: 120, sugar: 2, protein: 8, fiber: 3 },
                },
            },
            {
                brand: '365', variant: 'Crunchy', listings: [{ store: stores.wholeFoods, price: 4.99, link: 'https://www.amazon.com/Everyday-Value-Peanut-Butter-Crunchy/dp/B074Y2V88X/ref=sr_1_16_0o_wf' }], size: 36, sizeUnit: u.ounce,
                nutrition: {
                    [u.tbsp.name]: { servings: 32, servingSize: 2, calories: 190, fat: 16, saturatedFat: 2.5, transFat: 0, cholesterol: 0, carbs: 7, sodium: 100, sugar: 2, protein: 8, fiber: 3 },
                },
            },
            {
                brand: 'Amazon Brand', variant: 'Creamy', listings: [{ store: stores.amazon, price: 3.97, link: 'https://www.amazon.com/dp/B07KWGSCW2/ref=sns_myd_detail_page', discount: { subscribe5Products: 5 } }], size: 40, sizeUnit: u.ounce,
                nutrition: {
                    [u.tbsp.name]: { servings: 35, servingSize: 2, calories: 180, fat: 15, saturatedFat: 2.5, transFat: 0, cholesterol: 0, carbs: 7, sodium: 130, sugar: 3, protein: 7, fiber: 2 },
                },
            },
        ],
    }),

    orangeJuice: ingredientFactory('Orange Juice', {
        nutrition: {
            [u.fluidOunce.name]: { servings: 8, servingSize: 7, calories: 110, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 26, sodium: 0, sugar: 22, protein: 2, fiber: 0 },
        },
    }),

    water: ingredientFactory('Water', {
        conversions: {
            [u.ounce.name]: { to: u.fluidOunce, factor: 1 },
        },
        nutrition: {
            [u.fluidOunce.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
        },
        products: [{ brand: 'Tap', listings: [{ price: 0 }], size: 1, sizeUnit: u.fluidOunce }],
    }),

    // Frozen water - nutritionally identical to water, kept as its own ingredient so
    // recipe steps and the shopping list read as "ice cubes" rather than liquid water.
    iceCube: ingredientFactory('Ice Cube', {
        nutrition: {
            [u.unit.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
        },
    }),

    coldBrewCoffee: ingredientFactory('Cold Brew Coffee', {
        products: [{
            brand: 'Pop & Bottle', variant: 'Cold Brew Light Roast Unsweet Black, Organic (50 fl oz)', size: 50, sizeUnit: u.fluidOunce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 7.49, link: 'https://www.amazon.com/dp/B0G1TMHF6N' }],
            nutrition: {
                [u.fluidOunce.name]: { servings: 4.17, servingSize: 12, calories: 10, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 2, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
        nutrition: {
            [u.fluidOunce.name]: { servings: 1, servingSize: 8, calories: 5, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 5, sugar: 0, protein: 1, fiber: 0 },
        },
    }),

    // Typical nutrition.
    coffeeCreamer: ingredientFactory('Coffee Creamer', {
        products: [{
            brand: 'Chobani', variant: 'Sweet Cream (24 fl oz)', size: 24, sizeUnit: u.fluidOunce,
            listings: [{ store: stores.wholeFoods, price: 4.72, link: 'https://www.amazon.com/dp/B07Z191DQ6' }],
            nutrition: {
                [u.tbsp.name]: { servings: 47, servingSize: 1, calories: 35, fat: 1.5, saturatedFat: 1, transFat: 0, cholesterol: 5, carbs: 5, sodium: 10, sugar: 5, protein: 0, fiber: 0 },
            },
        },
        {
            brand: 'Chobani', variant: 'Caramel Macchiato (24 fl oz)', size: 24, sizeUnit: u.fluidOunce,
            listings: [{ store: stores.wholeFoods, price: 4.72, link: 'https://www.amazon.com/dp/B0D79Q7HMB' }],
            nutrition: {
                [u.tbsp.name]: { servings: 48, servingSize: 1, calories: 35, fat: 1.5, saturatedFat: 1, transFat: 0, cholesterol: 0, carbs: 5, sodium: 5, sugar: 5, protein: 0, fiber: 0 },
            },
        }],
        nutrition: {
            [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 35, fat: 1.5, saturatedFat: 1, transFat: 0, cholesterol: 0, carbs: 5, sodium: 5, sugar: 5, protein: 0, fiber: 0 },
        },
    }),

    psyllium: ingredientFactory('Psyllium Husk', {
        conversions: {
            [u.tbsp.name]: { to: u.ounce, factor: 0.214 },  // 12 oz / 56 tbsp servings
        },
        products: [{
            brand: '365', variant: 'Organic Whole Flakes', size: 12, sizeUnit: u.ounce,
            organic: true,
            listings: [
                { store: stores.wholeFoods, link: 'https://www.amazon.com/dp/B0CDQJRFGX', price: 17.49 },
                { store: stores.amazon, link: 'https://www.amazon.com/dp/B0CDQJJ5TF', price: 18.48 },
            ],
            nutrition: {
                [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 15, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 5, sodium: 5, sugar: 0, protein: 0, fiber: 5 },
            },
        }],
    }),

    macadamiaBar: ingredientFactory('Macadamia Bar', {
        products: [
            {
                brand: 'Blueprint', variant: 'Raspberry', listings: [{ store: stores.amazon, link: 'https://www.amazon.com/dp/B0DQLSW6FB', price: 29.00, discount: { subscribeAndSave10: true } }], size: 12, sizeUnit: u.unit,
                nutrition: {
                    [u.unit.name]: { servings: 12, servingSize: 1, calories: 160, fat: 12, saturatedFat: 2, transFat: 0, cholesterol: 0, carbs: 5, sodium: 80, sugar: 1, protein: 9, fiber: 2 },
                },
            },
        ],
    }),

    blackLentils: ingredientFactory('Black Lentils', {
        conversions: {
            [u.gram.name]: { to: u.cup, factor: 1/180 },  // 45g = ¼ cup dry, per nutrition label
        },
        products: [{
            brand: '365', variant: 'Organic, Black, dry', listings: [
                { store: stores.wholeFoods, price: 3.29, link: 'https://www.amazon.com/dp/B084NHD2R9' },
                { store: stores.amazon, price: 3.29, subscribeAndSave: true, link: 'https://www.amazon.com/dp/B084NHD2R9' },
            ], size: 16, sizeUnit: u.ounce, organic: true,
            nutrition: {
                // USDA FDC 172420, Lentils, raw, scaled from per 100 g to 1 cup dry (180 g, per the 45 g = 1/4 cup conversion). Folate is DFE.
                [u.cup.name]: { servings: 11, servingSize: 1, calories: 600, fat: 2, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 106, sodium: 0, sugar: 4, protein: 44, fiber: 20, potassium: 1218.6, magnesium: 84.6, calcium: 63, iron: 11.718, zinc: 5.886, copper: 1.3572, selenium: 0.18, manganese: 2.502, phosphorus: 505.8, folate: 862.2, thiamin: 1.5714, riboflavin: 0.3798, niacin: 4.68, vitaminB6: 0.972, vitaminA: 3.6, vitaminC: 8.1, vitaminE: 0.882, vitaminK1: 9, choline: 173.5 },
            },
        }],
    }),

    oliveOil: ingredientFactory('Extra Virgin Olive Oil', {
        shimmerAt: 300,
        conversions: {
            [u.shot.name]: { to: u.fluidOunce, factor: 1 },  // 1 shot = 1 fl oz
        },
        products: [{
            brand: 'Blueprint', variant: 'Snake Oil (High Polyphenol EVOO, 2x750 ml)', listings: [
                { store: stores.amazon, price: 70, link: 'https://www.amazon.com/dp/B0F1P5SR2M' },
                { store: stores.amazon, price: 66.50, subscribeAndSave: true, link: 'https://www.amazon.com/dp/B0F1P5SR2M' },
            ],
            size: 50.721, sizeUnit: u.fluidOunce,
            nutrition: {
                // USDA FDC 171413, Oil, olive, salad or cooking. 1 tablespoon = 13.5 g. Folate is DFE.
                [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 120, fat: 14, saturatedFat: 2, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0, potassium: 0.135, calcium: 0.135, iron: 0.0756, vitaminE: 1.944, vitaminK1: 8.127, choline: 0.0405 },
            },
        }],
    }),

    longevityProtein: ingredientFactory('Longevity Protein', {
        products: [{
            brand: 'Blueprint', variant: 'Chocolate (30 servings)', listings: [{ store: stores.amazon, price: 94, link: 'https://www.amazon.com/Blueprint-Bryan-Johnson-Longevity-Protein/dp/B0DNGJRLQF' }],
            size: 30, sizeUnit: u.unit,
            nutrition: {
                [u.unit.name]: { servings: 1, servingSize: 1, calories: 200, fat: 5, saturatedFat: 0.5, transFat: 0, cholesterol: 0, carbs: 13, sodium: 200, sugar: 0, protein: 26, fiber: 1, calcium: 180, iron: 7.3, potassium: 190, thiamin: 0.02, niacin: 0.2, phosphorus: 420, magnesium: 45, zinc: 0.7, copper: 0.02, manganese: 0.25 },
            },
        }],
    }),

    blueberryNutMix: ingredientFactory('Blueberry Nut Mix', {
        products: [{
            brand: 'Blueprint', variant: 'Macadamia + Walnut + Blueberry', listings: [{ store: stores.amazon, price: 37, discount: { subscribeAndSave10: true }, link: 'https://www.amazon.com/Blueprint-Bryan-Johnson-Blueberry-Nut/dp/B0D3FZ29RJ' }], size: 30, sizeUnit: u.unit,
            nutrition: {
                // Per 1 scoop (15g), 30 servings per container
                [u.unit.name]: { servings: 30, servingSize: 1, calories: 70, fat: 4.5, saturatedFat: 0.5, transFat: 0, cholesterol: 0, carbs: 8, sodium: 0, sugar: 5, protein: 1, fiber: 2, calcium: 10, iron: 0.6, potassium: 90 },
            },
        }],
    }),

    longevityMix: ingredientFactory('Longevity Mix', {
        products: [{
            brand: 'Blueprint', variant: 'Blood Orange', listings: [{ store: stores.amazon, price: 49, link: 'https://www.amazon.com/dp/B0D3GBRNSX', discount: { subscribeAndSave10: true } }], size: 30, sizeUnit: u.unit,
            nutrition: { unit: { ...scoop(10, 3).unit, ...LONGEVITY_MIX_MICROS } },
        }, {
            brand: 'Blueprint', variant: 'Raspberry',
            nutrition: { unit: { ...scoop(10, 0).unit, ...LONGEVITY_MIX_MICROS } },
        }],
    }),

    collagenPowder: ingredientFactory('Collagen Peptides', {
        products: [{
            brand: 'Blueprint', variant: 'Hydrolyzed Type I, II & III (30 servings)', listings: [{ store: stores.amazon, price: 45, link: 'https://www.amazon.com/dp/B0DV1PQDWH', discount: { subscribeAndSave10: true } }], size: 30, sizeUnit: u.unit,
        }],
        nutrition: {
            [u.unit.name]: { servings: 30, servingSize: 1, calories: 80, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 20, fiber: 0, collagenCartilage: 40, undenaturedTypeII: 10 },
        },
    }),

    creatine: ingredientFactory('Creatine Monohydrate', {
        products: [{
            brand: 'Blueprint', variant: 'Unflavored (100 servings)', listings: [{ store: stores.amazon, price: 40, link: 'https://www.amazon.com/dp/B0DQLW13S2', discount: { subscribeAndSave10: true } }], size: 100, sizeUnit: u.unit,
        }],
        nutrition: {
            [u.unit.name]: { servings: 100, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0, creatineMg: 5000 },
        },
    }),

    // Typical nutrition.
    manukaHoney: ingredientFactory('Manuka Honey', {
        products: [{
            brand: 'Blueprint', variant: 'Manuka Honey', listings: [{ store: stores.amazon, link: 'https://www.amazon.com/dp/B0DQLSXYZ' }],
            nutrition: {
                [u.tsp.name]: { servings: 1, servingSize: 1, calories: 21, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 6, sodium: 0, sugar: 6, protein: 0, fiber: 0 },
            },
        }],
    }),

    nutThins: ingredientFactory('Nut Thins', {
        products: [
            {
                brand: 'Blue Diamond', variant: 'Hint Of Sea Salt', size: 4.25, sizeUnit: u.ounce,
                listings: [
                    { store: stores.amazon, link: 'https://www.amazon.com/dp/B00FBO8FF2', price: 3.97, discount: { subscribeAndSave15: true } },
                    { store: stores.wholeFoods, price: 4.39 },
                ],
                nutrition: {
                    // 19 crackers per serving, 4 servings per container
                    [u.unit.name]: { servings: 4, servingSize: 19, calories: 130, fat: 4, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 22, sodium: 80, sugar: 0, protein: 3, fiber: 1 },
                },
            },
            {
                brand: 'Blue Diamond', variant: 'Hint Of Sea Salt (Family Size)', size: 7.7, sizeUnit: u.ounce,
                listings: [
                    { store: stores.amazon, link: 'https://www.amazon.com/dp/B07XHRRB1T', price: 6.57, discount: { subscribeAndSave15: true } },
                    { store: stores.wholeFoods, link: 'https://www.amazon.com/dp/B07XHRRB1T', price: 7.99 },
                ],
                nutrition: {
                    // 19 crackers per serving, 7 servings per container
                    [u.unit.name]: { servings: 7, servingSize: 19, calories: 130, fat: 4, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 22, sodium: 55, sugar: 0, protein: 3, fiber: 1 },
                },
            },
        ],
    }),

    // Typical nutrition.
    chickenThigh: ingredientFactory('Chicken Thighs (Boneless Skinless)', {
        isMeatProduct: true,
        conversions: {
            [u.unit.name]: { to: u.pound, factor: 0.25 }, // 4 oz typical boneless skinless thigh; label is per pound
        },
        products: [{
            brand: '365', variant: 'Organic Boneless Skinless (1.5 lb)', listings: [{ store: stores.wholeFoods, price: 9.99, link: 'https://www.amazon.com/dp/B07813VZHR' }], size: 1.5, sizeUnit: u.pound,
            nutrition: {
                [u.pound.name]: { servings: 1, servingSize: 1, calories: 708, fat: 37, saturatedFat: 10, transFat: 0, cholesterol: 372, carbs: 0, sodium: 345, sugar: 0, protein: 90, fiber: 0 },
            },
        }],
    }),

    // Typical nutrition.
    chileDeArbol: ingredientFactory('Chile de Árbol (Dried)', {
        nutrition: {
            [u.unit.name]: { servings: 1, servingSize: 1, calories: 3, fat: 0.1, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0.5, sodium: 1, sugar: 0.1, protein: 0.1, fiber: 0.2 },
        },
    }),

    // Typical nutrition.
    chilePequin: ingredientFactory('Chile Pequín / Chiltepín (Dried)', {
        nutrition: {
            [u.unit.name]: { servings: 1, servingSize: 1, calories: 1, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0.2, sodium: 0, sugar: 0, protein: 0, fiber: 0.1 },
        },
    }),

    // Typical nutrition.
    redBellPepper: ingredientFactory('Red Bell Pepper', {
        nutrition: {
            [u.unit.name]: { servings: 1, servingSize: 1, calories: 31, fat: 0.3, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 7.3, sodium: 3, sugar: 5, protein: 1.2, fiber: 2.5 },
        },
    }),

    // Typical nutrition.
    garlicClove: ingredientFactory('Garlic Clove', {
        products: [{
            brand: 'Organic', variant: 'Organic Garlic', size: 1, sizeUnit: u.unit, organic: true,
            listings: [{ store: stores.wholeFoods, link: 'https://www.amazon.com/dp/B0GX7BPT1B' }],
        }],
        nutrition: {
            // USDA FDC 169230, Garlic, raw. 1 clove = 3 g. Folate is DFE.
            [u.unit.name]: { servings: 1, servingSize: 1, calories: 4, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 1, sodium: 0.5, sugar: 0, protein: 0.2, fiber: 0.1, potassium: 12.03, magnesium: 0.75, calcium: 5.43, iron: 0.051, zinc: 0.0348, copper: 0.009, selenium: 0.426, manganese: 0.0501, phosphorus: 4.59, folate: 0.09, thiamin: 0.006, riboflavin: 0.0033, niacin: 0.021, vitaminB6: 0.0372, vitaminC: 0.936, vitaminE: 0.0024, vitaminK1: 0.051, choline: 0.696 },
        },
    }),

    // Typical nutrition.
    cilantro: ingredientFactory('Fresh Cilantro', {
        products: [{
            brand: 'Nature\'s Reward', variant: 'Fresh Cilantro (1 bunch)', size: 1, sizeUnit: u.bunch,
            listings: [{ store: stores.wholeFoods, price: 0.89, link: 'https://www.amazon.com/dp/B08731HWZV' }],
            nutrition: {
                [u.cup.name]: { servings: 1, servingSize: 1.5, calories: 20, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 3, sodium: 15, sugar: 2, protein: 1, fiber: 1 },
            },
        }],
        nutrition: {
            [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 1, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0.1, sodium: 0, sugar: 0, protein: 0, fiber: 0.1 },
        },
    }),

    // Typical nutrition.
    cumin: ingredientFactory('Ground Cumin', {
        products: [{
            brand: '365', variant: 'Organic Ground Cumin (1.59 oz)', size: 1.59, sizeUnit: u.ounce, organic: true,
            listings: [
                { store: stores.wholeFoods, price: 3.58, link: 'https://www.amazon.com/dp/B074H5LWBG' },
                { store: stores.amazon, price: 3.40, subscribeAndSave: true, link: 'https://www.amazon.com/dp/B074H5LWBG' },
            ],
        }],
        nutrition: {
            // USDA FDC 170923, Spices, cumin seed. SR Legacy has no separate ground-cumin record; this is the cumin spice entry, and its portions are listed as whole. 1 tsp = 2.1 g. Folate is DFE.
            [u.tsp.name]: { servings: 1, servingSize: 1, calories: 8, fat: 0.5, saturatedFat: 0.1, transFat: 0, cholesterol: 0, carbs: 0.9, sodium: 4, sugar: 0.1, protein: 0.4, fiber: 0.2, potassium: 37.59, magnesium: 7.686, calcium: 19.551, iron: 1.3944, zinc: 0.1008, copper: 0.0182, selenium: 0.1092, manganese: 0.0699, phosphorus: 10.479, folate: 0.21, thiamin: 0.0132, riboflavin: 0.0069, niacin: 0.0962, vitaminB6: 0.0091, vitaminA: 1.344, vitaminC: 0.1617, vitaminE: 0.0699, vitaminK1: 0.1134, choline: 0.5187 },
        },
    }),

    // Typical nutrition.
    coriander: ingredientFactory('Ground Coriander', {
        nutrition: {
            [u.tsp.name]: { servings: 1, servingSize: 1, calories: 5, fat: 0.3, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 1, sodium: 1, sugar: 0.1, protein: 0.2, fiber: 0.5 },
        },
    }),

    // Typical nutrition.
    chiliPowder: ingredientFactory('Chili Powder', {
        nutrition: {
            [u.tsp.name]: { servings: 1, servingSize: 1, calories: 8, fat: 0.4, saturatedFat: 0.1, transFat: 0, cholesterol: 0, carbs: 1.4, sodium: 26, sugar: 0.2, protein: 0.4, fiber: 0.9 },
        },
    }),

    // Product label.
    drPraegersCrunchyCauliflowerBurger: ingredientFactory("Dr. Praeger's Crunchy Cauliflower Burger", {
        products: [{
            brand: "Dr. Praeger's", variant: 'Crunchy Cauliflower Veggie Burgers (4 Count, 10 oz)',
            size: 4, sizeUnit: u.unit,
            // Price from the user; no stable direct product link on hand, so left blank
            // (the shopping list will simply show the price without a deep link).
            listings: [{ price: 4.37 }],
            nutrition: {
                [u.unit.name]: { servings: 4, servingSize: 1, calories: 150, fat: 7, saturatedFat: 0.5, transFat: 0, cholesterol: 0, carbs: 20, sodium: 420, sugar: 1, protein: 3, fiber: 3 },
            },
        }],
    }),

    // Typical nutrition.
    mustard: ingredientFactory('Yellow Mustard', {
        nutrition: {
            [u.tsp.name]: { servings: 1, servingSize: 1, calories: 3, fat: 0.2, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0.4, sodium: 55, sugar: 0.1, protein: 0.2, fiber: 0.1 },
        },
    }),

    // Typical nutrition.
    hamburgerBun: ingredientFactory('Hamburger Bun', {
        nutrition: {
            [u.unit.name]: { servings: 1, servingSize: 1, calories: 120, fat: 2, saturatedFat: 0.5, transFat: 0, cholesterol: 0, carbs: 21, sodium: 206, sugar: 3, protein: 4, fiber: 1 },
        },
    }),

    // Typical nutrition.
    pickle: ingredientFactory('Dill Pickle', {
        nutrition: {
            [u.unit.name]: { servings: 1, servingSize: 1, calories: 5, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 1.5, sodium: 340, sugar: 0.5, protein: 0, fiber: 0.5 },
        },
    }),
    // Typical nutrition.
    rolledOats: ingredientFactory('Rolled Oats', {
        products: [{
            brand: '365', variant: 'Old Fashioned Rolled Oats', listings: [{ store: stores.wholeFoods }],
            nutrition: {
                [u.cup.name]: { servings: 1, servingSize: 1, calories: 300, fat: 6, saturatedFat: 1, transFat: 0, cholesterol: 0, carbs: 54, sodium: 0, sugar: 1, protein: 10, fiber: 8 },
            },
        }],
    }),

    // Typical nutrition.
    medjoolDate: ingredientFactory('Medjool Dates (Pitted)', {
        conversions: {
            [u.gram.name]: { to: u.unit, factor: 1 / 24 },  // ~24g per pitted Medjool date
        },
        products: [{
            brand: '365', variant: 'Pitted Medjool Dates', listings: [{ store: stores.wholeFoods, price: 6.99, link: 'https://www.amazon.com/365-Everyday-Value-Medjool-Pitted/dp/B074H7XH3H' }],
            nutrition: {
                // USDA FDC 168191, Dates, medjool. 1 date, pitted = 24 g. Folate is DFE. Selenium and vitamin E are not reported.
                [u.unit.name]: { servings: 1, servingSize: 1, calories: 66, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 18, sodium: 0, sugar: 16, protein: 0.4, fiber: 1.6, potassium: 167, magnesium: 12.96, calcium: 15.36, iron: 0.216, zinc: 0.1056, copper: 0.0869, manganese: 0.071, phosphorus: 14.88, folate: 3.6, thiamin: 0.012, riboflavin: 0.0144, niacin: 0.3864, vitaminB6: 0.0598, vitaminA: 1.68, vitaminK1: 0.648, choline: 2.376 },
            },
        }],
    }),

    // Typical nutrition.
    allulose: ingredientFactory('Allulose', {
        products: [{
            brand: 'Wholesome Yum', variant: 'Powdered Allulose', listings: [{ store: stores.amazon, price: 16.99, link: 'https://www.amazon.com/dp/B07RLP444V' }],
            nutrition: {
                [u.gram.name]: { servings: 1, servingSize: 15, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    // Typical nutrition.
    mapleExtract: ingredientFactory('Maple Extract', {
        products: [{
            brand: 'McCormick', variant: 'Pure Maple Extract', listings: [{ store: stores.amazon, price: 5.49, link: 'https://www.amazon.com/McCormick-Pure-Maple-Flavor/dp/B00032GJCO' }],
            nutrition: {
                [u.tsp.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    // Typical nutrition.
    groundFlaxseed: ingredientFactory('Ground Flaxseed', {
        products: [{
            brand: '365', variant: 'Organic Ground Flaxseed', listings: [{ store: stores.wholeFoods }],
            nutrition: {
                [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 30, fat: 2, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 2, sodium: 2, sugar: 0, protein: 1, fiber: 2 },
            },
        }],
    }),

    // Typical nutrition.
    vanillaPowder: ingredientFactory('Vanilla Powder', {
        products: [{
            brand: 'Native Vanilla', variant: 'Bean Powder', listings: [{ store: stores.amazon, price: 15.99, link: 'https://www.amazon.com/Native-Vanilla-Organic-Powder-ounce/dp/B07Z7J3KBK' }],
            nutrition: {
                [u.tsp.name]: { servings: 1, servingSize: 1, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    // Typical nutrition.
    miniDarkChocolateChip: ingredientFactory('Mini Dark Chocolate Chips', {
        products: [{
            brand: '365', variant: 'Mini Chocolate Chips (Dark)', listings: [{ store: stores.wholeFoods }],
            nutrition: {
                [u.cup.name]: { servings: 1, servingSize: 0.25, calories: 200, fat: 16, saturatedFat: 10, transFat: 0, cholesterol: 0, carbs: 24, sodium: 0, sugar: 20, protein: 2, fiber: 2 },
            },
        },
        {
            brand: 'Guittard', variant: 'Semi-Sweet Chocolate Baking Chips (9 oz)', size: 9, sizeUnit: u.ounce,
            listings: [{ store: stores.wholeFoods, price: 5.79, link: 'https://www.amazon.com/dp/B0GV4LDM1F' }],
            nutrition: {
                [u.gram.name]: { servings: 17, servingSize: 15, calories: 80, fat: 4, saturatedFat: 2.5, transFat: 0, cholesterol: 0, carbs: 10, sodium: 0, sugar: 8, protein: 1, fiber: 2 },
            },
        }],
    }),

    // Product label.
    chickenSausage: ingredientFactory('Chicken Sausage', {
        isMeatProduct: true,
        products: [{
            brand: '365', variant: 'Italian-Style Chicken Sausage (5 Count, 12 oz)', size: 5, sizeUnit: u.unit, organic: true,
            listings: [{ store: stores.wholeFoods, price: 7.99, link: 'https://www.wholefoodsmarket.com/product/365-by-whole-foods-market-organic-italian-style-chicken-sausage-12-oz-b00jgzgq00' }],
            nutrition: {
                [u.unit.name]: { servings: 5, servingSize: 1, calories: 190, fat: 13, saturatedFat: 3.5, transFat: 0.5, cholesterol: 80, carbs: 1, sodium: 420, sugar: 0, protein: 17, fiber: 0 },
            },
        },
        {
            brand: 'Whole Foods Market', variant: 'Spicy Italian Chicken Sausage Links (fresh, sold by lb)', size: 1, sizeUnit: u.pound, bulk: true,
            listings: [{ store: stores.wholeFoods, price: 5.99, link: 'https://www.amazon.com/dp/B07FZGK294' }],
            nutrition: {
                [u.ounce.name]: { servings: 5.33, servingSize: 3, calories: 100, fat: 3.5, saturatedFat: 1, transFat: 0, cholesterol: 75, carbs: 1, sodium: 710, sugar: 0, protein: 16, fiber: 1 },
            },
        },
        {
            brand: 'Whole Foods Market', variant: 'Organic Chicken Bratwurst (4 links, 12 oz)', size: 4, sizeUnit: u.unit, organic: true,
            listings: [{ store: stores.wholeFoods, price: 7.29, link: 'https://www.amazon.com/dp/B07NRFRFL7' }],
            nutrition: {
                [u.unit.name]: { servings: 4, servingSize: 1, calories: 110, fat: 5, saturatedFat: 1.5, transFat: 0, cholesterol: 70, carbs: 0, sodium: 570, sugar: 0, protein: 15, fiber: 0 },
            },
        }],
    }),

    // Typical nutrition.
    porkShoulder: ingredientFactory('Pork Shoulder', {
        isMeatProduct: true,
        requiresDateLabel: true,
        products: [{
            brand: 'Generic', size: 2, sizeUnit: u.pound,
            listings: [{ store: stores.wholeFoods, price: 9.98, link: 'https://www.wholefoodsmarket.com/product/whole-foods-market-pork-butt-roast-boneless' }],
            nutrition: {
                [u.pound.name]: { servings: 1, servingSize: 1, calories: 810, fat: 54, saturatedFat: 19, transFat: 0, cholesterol: 240, carbs: 0, sodium: 160, sugar: 0, protein: 76, fiber: 0 },
            },
        }],
    }),

    // Product label.
    tinglyChiliMomofukuNoodles: ingredientFactory('Tingly Chili Momofuku Noodles', {
        products: [{
            brand: 'Momofuku', variant: 'Tingly Chili (12 oz, 4 packs)', size: 4, sizeUnit: u.unit, packageUnit: u.package,
            listings: [{
                store: stores.wholeFoods,
                price: 11.99,
                link: 'https://www.wholefoodsmarket.com/product/momofuku-tingly-chili-noodle-kit',
            }],
            nutrition: {
                [u.unit.name]: { servings: 4, servingSize: 1, calories: 320, fat: 9, saturatedFat: 3.5, transFat: 0, cholesterol: 0, carbs: 51, sodium: 760, sugar: 4, protein: 9, fiber: 3 },
            },
        }],
    }),

    // Typical nutrition.
    cranberry: ingredientFactory('Fresh Cranberries', {
        products: [{
            brand: 'generic', variant: 'Fresh Cranberries (12 oz bag)', size: 12, sizeUnit: u.ounce,
            listings: [{ price: 3.99 }],
            nutrition: {
                [u.ounce.name]: { servings: 1, servingSize: 1, calories: 14, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 3.6, sodium: 0, sugar: 1.4, protein: 0.1, fiber: 1.4 },
            },
        },
        {
            brand: 'Organic', variant: 'Organic Fresh Cranberries (12 oz)', size: 12, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 3.5, link: 'https://www.amazon.com/dp/B000P717RS' }],
            nutrition: {
                [u.ounce.name]: { servings: 12, servingSize: 1, calories: 13.04, fat: 0.04, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 3.39, sodium: 0.57, sugar: 1.21, protein: 0.13, fiber: 1.02 },
            },
        }],
    }),

    sugar: ingredientFactory('Sugar', {
        products: [{
            brand: '365', variant: 'Organic Sugar (32 oz)', size: 32, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, price: 4.29, link: 'https://www.amazon.com/dp/B074VBL8FP' }],
            nutrition: {
                [u.tsp.name]: { servings: 113, servingSize: 2, calories: 30, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 8, sodium: 0, sugar: 8, protein: 0, fiber: 0 },
            },
        }],
        conversions: {
            [u.cup.name]: { to: u.ounce, factor: 7.1 },
        },
        nutrition: {
            [u.cup.name]: { servings: 1, servingSize: 1, calories: 773, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 200, sodium: 0, sugar: 200, protein: 0, fiber: 0 },
        },
    }),

    // Typical nutrition.
    orangeZest: ingredientFactory('Orange Zest', {
        nutrition: {
            [u.unit.name]: { servings: 1, servingSize: 1, calories: 1, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0.3, sodium: 0, sugar: 0, protein: 0, fiber: 0.1 },
        },
    }),

    // Goodles Cheddy Mac, one 6 oz box (macaroni + cheese packet). Label serving is
    // 2.6 oz dry mix (74 g), about 2.5 servings per box: 260 cal, 3.5 g fat, 1.5 g
    // sat fat, 0 g trans fat, 10 mg cholesterol, 590 mg sodium, 47 g carbs, 7 g fiber,
    // 5 g sugar, 14 g protein. servingSize 0.4 box = one label serving.
    // https://www.goodles.com/products/cheddy-mac/
    goodlesCheddyMac: ingredientFactory('Goodles Cheddy Mac', {
        products: [{
            brand: 'Goodles',
            variant: 'Cheddy Mac, creamy cheddar macaroni (6 oz)',
            size: 1,
            sizeUnit: u.unit,
            listings: [{ link: 'https://www.goodles.com/products/cheddy-mac/' }],
            nutrition: {
                [u.unit.name]: { servings: 2.5, servingSize: 0.4, calories: 260, fat: 3.5, saturatedFat: 1.5, transFat: 0, cholesterol: 10, carbs: 47, sodium: 590, sugar: 5, protein: 14, fiber: 7 },
            },
        }],
    }),

    // USDA.
    saltedButter: ingredientFactory('Salted Butter', {
        products: [{
            brand: '365', variant: 'Salted Butter (16 oz)', size: 16, sizeUnit: u.ounce,
            listings: [{ store: stores.wholeFoods, price: 3.99, link: 'https://www.amazon.com/dp/B08BQS7BRR' }],
            nutrition: {
                [u.tbsp.name]: { servings: 32, servingSize: 1, calories: 100, fat: 11, saturatedFat: 7, transFat: 0, cholesterol: 0, carbs: 0, sodium: 90, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
        nutrition: {
            [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 102, fat: 11.52, saturatedFat: 7.29, transFat: 0.47, cholesterol: 30.53, carbs: 0.01, sodium: 91, sugar: 0.01, protein: 0.12, fiber: 0 },
        },
    }),

    // USDA.
    lowFatMilk: ingredientFactory('Low-Fat Milk', {
        milkSubstitute: true,
        nutrition: {
            [u.cup.name]: { servings: 1, servingSize: 1, calories: 102, fat: 2.37, saturatedFat: 1.54, transFat: 0, cholesterol: 12.2, carbs: 12.18, sodium: 107, sugar: 12.69, protein: 8.22, fiber: 0 },
        },
    }),

    // Typical nutrition.
    spaghetti: ingredientFactory('Spaghetti', {
        nutrition: {
            [u.ounce.name]: { servings: 1, servingSize: 2, calories: 200, fat: 1, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 42, sodium: 0, sugar: 1.5, protein: 7, fiber: 2 },
        },
    }),

    // Typical nutrition.
    parmesan: ingredientFactory('Grated Parmesan', {
        nutrition: {
            [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 22, fat: 1.4, saturatedFat: 0.9, transFat: 0, cholesterol: 4, carbs: 0.2, sodium: 76, sugar: 0, protein: 2, fiber: 0 },
        },
    }),

    // Typical nutrition.
    freshBasil: ingredientFactory('Fresh Basil', {
        nutrition: {
            [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 0.1, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
        },
    }),

    // Typical nutrition.
    romanoParmigiano: ingredientFactory('Romano-Parmigiano', {
        nutrition: {
            [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 22, fat: 1.4, saturatedFat: 0.9, transFat: 0, cholesterol: 4, carbs: 0.2, sodium: 76, sugar: 0, protein: 2, fiber: 0 },
        },
    }),

    // Product label.
    dryQuinoa: ingredientFactory('Uncooked Quinoa', {
        products: [
            {
                brand: '365', variant: 'Organic White Quinoa (16 oz)', size: 16, sizeUnit: u.ounce, organic: true,
                listings: [{ store: stores.wholeFoods, price: 5.19, link: 'https://www.amazon.com/dp/B084NHCJWK' }],
                nutrition: {
                    [u.cup.name]: { servings: 10, servingSize: 0.25, calories: 160, fat: 2.5, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 31, sodium: 0, sugar: 1, protein: 6, fiber: 3 },
                },
            },
        ],
    }),

    // Typical nutrition.
    apple: ingredientFactory('Apple', {
        products: [
            {
                brand: 'Organic', variant: 'Honeycrisp (sold by lb)', size: 1, sizeUnit: u.pound, organic: true, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 3.29, link: 'https://www.amazon.com/dp/B001GIP2A8' }],
                nutrition: {
                    // USDA FDC 1750343, Apples, honeycrisp, with skin, raw, scaled from per 100 g to 1 oz (28.3495 g). Folate total is reported as 0. Iron is reported as 0. Vitamin A, C, E, K, selenium, and choline are not reported.
                    [u.ounce.name]: { servings: 16, servingSize: 1, calories: 17.02, fat: 0.03, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 4.16, sodium: 0.04, sugar: 3.51, protein: 0.03, fiber: 0.49, potassium: 27.7825, magnesium: 1.1765, calcium: 1.0971, zinc: 0.0051, copper: 0.0065, manganese: 0.0113, phosphorus: 2.2254, thiamin: 0.0026, riboflavin: 0.021, niacin: 0.021, vitaminB6: 0.0094 },
                },
            },
            {
                brand: 'Organic', variant: 'Granny Smith (sold by lb)', size: 1, sizeUnit: u.pound, organic: true, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 2.49, link: 'https://www.amazon.com/dp/B003TQA73M' }],
                nutrition: {
                    [u.ounce.name]: { servings: 16, servingSize: 1, calories: 16.44, fat: 0.05, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 3.86, sodium: 0.28, sugar: 2.72, protein: 0.12, fiber: 0.79 },
                },
            },
            {
                brand: 'Organic', variant: 'Fuji (sold by lb)', size: 1, sizeUnit: u.pound, organic: true, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 2.49, link: 'https://www.amazon.com/dp/B000YTXXDI' }],
                nutrition: {
                    [u.ounce.name]: { servings: 16, servingSize: 1, calories: 17.86, fat: 0.05, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 4.31, sodium: 0.28, sugar: 3.31, protein: 0.06, fiber: 0.6 },
                },
            },
            {
                brand: 'Organic', variant: 'Cosmic Crisp (sold by lb)', size: 1, sizeUnit: u.pound, organic: true, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 3.49, link: 'https://www.amazon.com/dp/B0829RV69F' }],
                nutrition: {
                    [u.ounce.name]: { servings: 16, servingSize: 1, calories: 14.74, fat: 0.05, saturatedFat: 0.01, transFat: 0, cholesterol: 0, carbs: 3.92, sodium: 0.28, sugar: 2.95, protein: 0.07, fiber: 0.68 },
                },
            },
        ],
    }),

    // Typical nutrition.
    sweetPotato: ingredientFactory('Sweet Potato', {
        products: [
            {
                brand: 'Organic', variant: 'Orange Sweet Potato (sold by lb)', size: 1, sizeUnit: u.pound, organic: true, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 2.99, link: 'https://www.amazon.com/dp/B07FZKXQT2' }],
                nutrition: {
                    [u.ounce.name]: { servings: 16, servingSize: 1, calories: 24.38, fat: 0.01, saturatedFat: 0.01, transFat: 0, cholesterol: 0, carbs: 5.7, sodium: 15.59, sugar: 1.19, protein: 0.45, fiber: 0.85 },
                },
            },
            {
                brand: 'Organic', variant: 'Red Sweet Potato (sold by lb)', size: 1, sizeUnit: u.pound, organic: true, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 1.99, link: 'https://www.amazon.com/dp/B0787TK7XY' }],
                nutrition: {
                    [u.ounce.name]: { servings: 16, servingSize: 1, calories: 24.38, fat: 0.01, saturatedFat: 0.01, transFat: 0, cholesterol: 0, carbs: 5.7, sodium: 15.59, sugar: 1.19, protein: 0.45, fiber: 0.85 },
                },
            },
        ],
    }),

    // Typical nutrition.
    redOnion: ingredientFactory('Red Onion', {
        products: [
            {
                brand: 'Generic', variant: 'Red Onion (sold by lb)', size: 1, sizeUnit: u.pound, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 2.19, link: 'https://www.amazon.com/dp/B0787T926H' }],
                nutrition: {
                    [u.ounce.name]: { servings: 16, servingSize: 1, calories: 11.34, fat: 0.03, saturatedFat: 0.01, transFat: 0, cholesterol: 0, carbs: 2.65, sodium: 1.13, sugar: 1.2, protein: 0.31, fiber: 0.48 },
                },
            },
        ],
    }),

    // Typical nutrition.
    jalapeno: ingredientFactory('Jalapeño Pepper', {
        products: [
            {
                brand: 'Generic', variant: 'Green Jalapeño (sold by lb)', size: 1, sizeUnit: u.pound, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 3.99, link: 'https://www.amazon.com/dp/B0787VZY5V' }],
                nutrition: {
                    [u.ounce.name]: { servings: 16, servingSize: 1, calories: 8.22, fat: 0.1, saturatedFat: 0.03, transFat: 0, cholesterol: 0, carbs: 1.84, sodium: 0.85, sugar: 1.17, protein: 0.26, fiber: 0.79 },
                },
            },
        ],
    }),

    // Typical nutrition.
    peach: ingredientFactory('Peach', {
        products: [
            {
                brand: 'Generic', variant: 'Yellow Peach (sold by lb)', size: 1, sizeUnit: u.pound, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 2.79, link: 'https://www.amazon.com/dp/B07J6Y2K75' }],
                nutrition: {
                    [u.ounce.name]: { servings: 16, servingSize: 1, calories: 11.06, fat: 0.07, saturatedFat: 0.01, transFat: 0, cholesterol: 0, carbs: 2.7, sodium: 0, sugar: 2.38, protein: 0.26, fiber: 0.43 },
                },
            },
        ],
    }),

    // Typical nutrition.
    pear: ingredientFactory('Pear', {
        products: [
            {
                brand: 'Organic', variant: 'D\'Anjou (sold by lb)', size: 1, sizeUnit: u.pound, organic: true, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 2.69, link: 'https://www.amazon.com/dp/B000P6L3QE' }],
                nutrition: {
                    // USDA FDC 169118, Pears, raw, scaled from per 100 g to 1 oz (28.3495 g). Folate is DFE.
                    [u.ounce.name]: { servings: 16, servingSize: 1, calories: 16.16, fat: 0.04, saturatedFat: 0.01, transFat: 0, cholesterol: 0, carbs: 4.32, sodium: 0.28, sugar: 2.76, protein: 0.1, fiber: 0.88, potassium: 32.8854, magnesium: 1.9845, calcium: 2.5515, iron: 0.051, zinc: 0.0283, copper: 0.0232, selenium: 0.0283, manganese: 0.0136, phosphorus: 3.4019, folate: 1.9845, thiamin: 0.0034, riboflavin: 0.0074, niacin: 0.0456, vitaminB6: 0.0082, vitaminA: 0.2835, vitaminC: 1.219, vitaminE: 0.034, vitaminK1: 1.2474, choline: 1.4458 },
                },
            },
        ],
    }),

    // Typical nutrition.
    brusselsSprouts: ingredientFactory('Brussels Sprouts', {
        products: [
            {
                brand: 'Generic', variant: 'Fresh Brussels Sprouts (2 lb bag)', size: 2, sizeUnit: u.pound,
                listings: [{ store: stores.wholeFoods, price: 5.69, link: 'https://www.amazon.com/dp/B08285KYVT' }],
                nutrition: {
                    [u.ounce.name]: { servings: 32, servingSize: 1, calories: 12.19, fat: 0.09, saturatedFat: 0.02, transFat: 0, cholesterol: 0, carbs: 2.54, sodium: 7.09, sugar: 0.62, protein: 0.96, fiber: 1.08 },
                },
            },
        ],
    }),

    // Product label.
    avocado: ingredientFactory('Avocado', {
        products: [
            {
                brand: 'Organic', variant: 'Hass Large (sold individually)', size: 1, sizeUnit: u.unit, organic: true,
                listings: [{ store: stores.wholeFoods, price: 2.5, link: 'https://www.amazon.com/dp/B0014GLSE6' }],
                nutrition: {
                    // USDA FDC 171705, Avocados, raw, all commercial varieties. 1 NLEA serving = 50 g = 1/4 avocado. Folate is DFE.
                    [u.unit.name]: { servings: 4, servingSize: 0.25, calories: 80, fat: 7, saturatedFat: 1.1, transFat: 0, cholesterol: 0, carbs: 4.3, sodium: 3.5, sugar: 0.33, protein: 1, fiber: 3.4, potassium: 242.5, magnesium: 14.5, calcium: 6, iron: 0.275, zinc: 0.32, copper: 0.095, selenium: 0.2, manganese: 0.071, phosphorus: 26, folate: 40.5, thiamin: 0.0335, riboflavin: 0.065, niacin: 0.87, vitaminB6: 0.1285, vitaminA: 3.5, vitaminC: 5, vitaminE: 1.035, vitaminK1: 10.5, choline: 7.1 },
                },
            },
            {
                brand: 'Organic', variant: 'Hass Avocado Bag (4 ct)', size: 4, sizeUnit: u.unit, organic: true,
                listings: [{ store: stores.wholeFoods, price: 4.99, link: 'https://www.amazon.com/dp/B07FYCB4WX' }],
                nutrition: {
                    // USDA FDC 171705, Avocados, raw, all commercial varieties. 1 NLEA serving = 50 g = 1/4 avocado. Folate is DFE.
                    [u.unit.name]: { servings: 16, servingSize: 0.25, calories: 80, fat: 7, saturatedFat: 1.1, transFat: 0, cholesterol: 0, carbs: 4.3, sodium: 3.5, sugar: 0.33, protein: 1, fiber: 3.4, potassium: 242.5, magnesium: 14.5, calcium: 6, iron: 0.275, zinc: 0.32, copper: 0.095, selenium: 0.2, manganese: 0.071, phosphorus: 26, folate: 40.5, thiamin: 0.0335, riboflavin: 0.065, niacin: 0.87, vitaminB6: 0.1285, vitaminA: 3.5, vitaminC: 5, vitaminE: 1.035, vitaminK1: 10.5, choline: 7.1 },
                },
            },
        ],
    }),

    // Product label.
    mandarin: ingredientFactory('Mandarin / Clementine', {
        products: [
            {
                brand: 'Whole Foods Market', variant: 'Clementine (3 lb bag)', size: 3, sizeUnit: u.pound,
                listings: [{ store: stores.wholeFoods, price: 4.99, link: 'https://www.amazon.com/dp/B01M2VFYCN' }],
                nutrition: {
                    // USDA FDC 169105, Tangerines, (mandarin oranges), raw. 1 small (2-1/4" dia) = 76 g. Folate is DFE.
                    [u.unit.name]: { servings: 18, servingSize: 1, calories: 40, fat: 0.24, saturatedFat: 0.03, transFat: 0, cholesterol: 0, carbs: 10, sodium: 1.5, sugar: 8.041, protein: 0.62, fiber: 1.4, potassium: 126.2, magnesium: 9.12, calcium: 28.12, iron: 0.114, zinc: 0.0532, copper: 0.0319, selenium: 0.076, manganese: 0.0296, phosphorus: 15.2, folate: 12.16, thiamin: 0.0441, riboflavin: 0.0274, niacin: 0.2858, vitaminB6: 0.0593, vitaminA: 25.84, vitaminC: 20.292, vitaminE: 0.152, choline: 7.752 },
                },
            },
            {
                brand: 'Organic', variant: 'Organic Mandarins (2 lb bag)', size: 2, sizeUnit: u.pound, organic: true,
                listings: [{ store: stores.wholeFoods, price: 3.99, link: 'https://www.amazon.com/dp/B07PNCQ2RR' }],
                nutrition: {
                    // USDA FDC 169105, Tangerines, (mandarin oranges), raw. 1 medium (2-1/2" dia) = 88 g. Folate is DFE.
                    [u.unit.name]: { servings: 10, servingSize: 1, calories: 50, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 12, sodium: 0, sugar: 10, protein: 1, fiber: 2, potassium: 146.08, magnesium: 10.56, calcium: 32.56, iron: 0.132, zinc: 0.0616, copper: 0.037, selenium: 0.088, manganese: 0.0343, phosphorus: 17.6, folate: 14.08, thiamin: 0.051, riboflavin: 0.0317, niacin: 0.3309, vitaminB6: 0.0686, vitaminA: 29.92, vitaminC: 23.496, vitaminE: 0.176, choline: 8.976 },
                },
            },
            {
                brand: 'Kishu', variant: 'Mandarin (16 oz)', size: 16, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, link: 'https://www.amazon.com/dp/B07N1PCCP6' }],
                nutrition: {
                    // Same existing USDA FDC 169105 medium mandarin values as the organic mandarin product. Not a Kishu label.
                    [u.unit.name]: { servings: 10, servingSize: 1, calories: 50, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 12, sodium: 0, sugar: 10, protein: 1, fiber: 2, potassium: 146.08, magnesium: 10.56, calcium: 32.56, iron: 0.132, zinc: 0.0616, copper: 0.037, selenium: 0.088, manganese: 0.0343, phosphorus: 17.6, folate: 14.08, thiamin: 0.051, riboflavin: 0.0317, niacin: 0.3309, vitaminB6: 0.0686, vitaminA: 29.92, vitaminC: 23.496, vitaminE: 0.176, choline: 8.976 },
                },
            },
        ],
    }),

    // Product label.
    porkSausage: ingredientFactory('Pork Sausage', {
        isMeatProduct: true,
        products: [
            {
                brand: 'Whole Foods Market', variant: 'Spicy Italian Pork Sausage (fresh, sold by lb)', size: 1, sizeUnit: u.pound, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 5.99, link: 'https://www.amazon.com/dp/B07PK4W2K7' }],
                nutrition: {
                    [u.ounce.name]: { servings: 5.33, servingSize: 3, calories: 160, fat: 10, saturatedFat: 3.5, transFat: 0, cholesterol: 50, carbs: 1, sodium: 510, sugar: 0, protein: 15, fiber: 0 },
                },
            },
            {
                brand: 'Whole Foods Market', variant: 'Bulk Mild Italian Pork Sausage (fresh, sold by lb)', size: 1, sizeUnit: u.pound, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 7.39, link: 'https://www.amazon.com/dp/B0787Z4BLG' }],
                nutrition: {
                    [u.ounce.name]: { servings: 5.33, servingSize: 3, calories: 160, fat: 11, saturatedFat: 3.5, transFat: 0, cholesterol: 0, carbs: 1, sodium: 480, sugar: 0, protein: 15, fiber: 0 },
                },
            },
            {
                brand: 'Whole Foods Market', variant: 'Country Pork Breakfast Sausage (fresh, sold by lb)', size: 1, sizeUnit: u.pound, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 5.98, link: 'https://www.amazon.com/dp/B07R7P7BQQ' }],
                nutrition: {
                    [u.ounce.name]: { servings: 5.33, servingSize: 3, calories: 320, fat: 25, saturatedFat: 9, transFat: 0, cholesterol: 75, carbs: 2, sodium: 770, sugar: 2, protein: 17, fiber: 0 },
                },
            },
            {
                brand: '365', variant: 'Country Breakfast Pork Sausage (16 oz package)', size: 16, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 6.49, link: 'https://www.amazon.com/dp/B0914WXJZ7' }],
                nutrition: {
                    [u.ounce.name]: { servings: 6, servingSize: 2.5, calories: 210, fat: 16, saturatedFat: 5, transFat: 0, cholesterol: 40, carbs: 1, sodium: 500, sugar: 0.99, protein: 10, fiber: 0 },
                },
            },
        ],
    }),

    // Product label.
    groundBeef: ingredientFactory('Ground Beef', {
        isMeatProduct: true,
        products: [
            {
                brand: 'Whole Foods Market', variant: '90/10 Ground Beef (fresh, sold by lb)', size: 1, sizeUnit: u.pound, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 8.99, link: 'https://www.amazon.com/dp/B07DS8DMQC' }],
                nutrition: {
                    [u.ounce.name]: { servings: 4, servingSize: 4, calories: 210, fat: 12, saturatedFat: 5, transFat: 0, cholesterol: 80, carbs: 0, sodium: 80, sugar: 0, protein: 24, fiber: 0 },
                },
            },
            {
                brand: 'Whole Foods Market', variant: '80/20 Ground Beef (fresh, sold by lb)', size: 1, sizeUnit: u.pound, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 6.39, link: 'https://www.amazon.com/dp/B0FK5KMY1P' }],
                nutrition: {
                    [u.ounce.name]: { servings: 5.33, servingSize: 3, calories: 230, fat: 18, saturatedFat: 7, transFat: 0, cholesterol: 65, carbs: 0, sodium: 60, sugar: 0, protein: 16, fiber: 0 },
                },
            },
        ],
    }),

    // Typical nutrition.
    porkChop: ingredientFactory('Pork Loin', {
        isMeatProduct: true,
        products: [
            {
                brand: 'Whole Foods Market', variant: 'Bone-In Loin Chop (fresh, sold by lb)', size: 1, sizeUnit: u.pound, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 5.25, link: 'https://www.amazon.com/dp/B07NQPWTMC' }],
                nutrition: {
                    [u.ounce.name]: { servings: 16, servingSize: 1, calories: 48.19, fat: 2.56, saturatedFat: 0.85, transFat: 0.03, cholesterol: 19.56, carbs: 0, sodium: 15.59, sugar: 0, protein: 5.87, fiber: 0 },
                },
            },
            {
                brand: 'Whole Foods Market', variant: 'Boneless Loin Chop (fresh, sold by lb)', size: 1, sizeUnit: u.pound, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 7.99, link: 'https://www.amazon.com/dp/B07G592VN5' }],
                nutrition: {
                    [u.ounce.name]: { servings: 16, servingSize: 1, calories: 56.98, fat: 3.67, saturatedFat: 1.25, transFat: 0.02, cholesterol: 16.73, carbs: 0, sodium: 23.25, sugar: 0, protein: 5.99, fiber: 0 },
                },
            },
        ],
    }),

    // Typical nutrition.
    beefSteak: ingredientFactory('Beef Steak', {
        isMeatProduct: true,
        products: [
            {
                brand: 'Whole Foods Market', variant: 'Bone-In Ribeye Steak (fresh, sold by lb)', size: 1, sizeUnit: u.pound, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 21.59, link: 'https://www.amazon.com/dp/B078TFVXX2' }],
                nutrition: {
                    [u.ounce.name]: { servings: 16, servingSize: 1, calories: 72.04, fat: 5.68, saturatedFat: 2.26, transFat: 0.28, cholesterol: 17.76, carbs: 0, sodium: 12.06, sugar: 0, protein: 5.31, fiber: 0 },
                },
            },
            {
                brand: 'Whole Foods Market', variant: 'Chuck Flat Iron Steak, Pasture Raised (fresh)', size: 1, sizeUnit: u.pound, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 6.99, link: 'https://www.amazon.com/dp/B07DF7XJCW' }],
                nutrition: {
                    [u.ounce.name]: { servings: 16, servingSize: 1, calories: 65.69, fat: 5.05, saturatedFat: 1.8, transFat: 0.19, cholesterol: 18.92, carbs: 0, sodium: 13.73, sugar: 0, protein: 5.22, fiber: 0 },
                },
            },
            {
                brand: 'Whole Foods Market', variant: 'Boneless Ribeye Steak (fresh, sold by lb)', size: 1, sizeUnit: u.pound, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 27.99, link: 'https://www.amazon.com/dp/B07D9LXYFM' }],
                nutrition: {
                    [u.ounce.name]: { servings: 16, servingSize: 1, calories: 72.04, fat: 5.68, saturatedFat: 2.26, transFat: 0.28, cholesterol: 17.76, carbs: 0, sodium: 12.06, sugar: 0, protein: 5.31, fiber: 0 },
                },
            },
            {
                brand: 'Whole Foods Market', variant: 'Organic Grass-Fed NY Strip Steak, boneless (fresh, sold by lb)', size: 1, sizeUnit: u.pound, organic: true, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 23.19, link: 'https://www.amazon.com/dp/B0FK5JSJRP' }],
                nutrition: {
                    [u.ounce.name]: { servings: 16, servingSize: 1, calories: 46.16, fat: 2.31, saturatedFat: 0.98, transFat: 0, cholesterol: 17.31, carbs: 0, sodium: 12.79, sugar: 0, protein: 6.27, fiber: 0 },
                },
            },
        ],
    }),

    // Typical nutrition.
    whiteMushroom: ingredientFactory('White Mushroom', {
        products: [
            {
                brand: 'Whole Foods Market', variant: 'Organic White Mushrooms (8 oz)', size: 8, sizeUnit: u.ounce, organic: true,
                listings: [{ store: stores.wholeFoods, price: 3.49, link: 'https://www.amazon.com/dp/B07NQKHX9N' }],
                nutrition: {
                    [u.ounce.name]: { servings: 8, servingSize: 1, calories: 6.24, fat: 0.1, saturatedFat: 0.01, transFat: 0, cholesterol: 0, carbs: 0.92, sodium: 1.42, sugar: 0.56, protein: 0.88, fiber: 0.28 },
                },
            },
        ],
    }),

    // Typical nutrition.
    portabellaMushroom: ingredientFactory('Portabella Mushroom', {
        products: [
            {
                brand: 'Phillips Mushroom Farms', variant: 'Organic Portabella Mushroom Caps (14 oz)', size: 14, sizeUnit: u.ounce, organic: true,
                listings: [{ store: stores.wholeFoods, price: 7.39, link: 'https://www.amazon.com/dp/B07FTTPJPG' }],
                nutrition: {
                    [u.ounce.name]: { servings: 14, servingSize: 1, calories: 6.24, fat: 0.1, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 1.1, sodium: 2.55, sugar: 0.71, protein: 0.6, fiber: 0.37 },
                },
            },
        ],
    }),

    // Product label.
    greenPeas: ingredientFactory('Green Peas (Frozen)', {
        products: [
            {
                brand: '365', variant: 'Organic Green Peas No Salt Added (Frozen, 16 oz)', size: 16, sizeUnit: u.ounce, organic: true,
                listings: [{ store: stores.wholeFoods, price: 3.89, link: 'https://www.amazon.com/dp/B074H4SHTD' }],
                nutrition: {
                    [u.cup.name]: { servings: 5, servingSize: 0.5, calories: 70, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 12, sodium: 0, sugar: 4, protein: 4, fiber: 4 },
                },
            },
        ],
    }),

    // Product label.
    sweetCorn: ingredientFactory('Sweet Corn (Frozen)', {
        products: [
            {
                brand: 'Cascadian Farm', variant: 'Organic Sweet Corn (Frozen, 10 oz)', size: 10, sizeUnit: u.ounce, organic: true,
                listings: [{ store: stores.wholeFoods, price: 5.99, link: 'https://www.amazon.com/dp/B000REL6V6' }],
                nutrition: {
                    [u.cup.name]: { servings: 3.33, servingSize: 0.75, calories: 90, fat: 1, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 19, sodium: 0, sugar: 4, protein: 3, fiber: 2 },
                },
            },
        ],
    }),

    // Product label.
    greekYogurt: ingredientFactory('Greek Yogurt', {
        products: [
            {
                brand: '365', variant: 'Organic Greek Whole Milk Yogurt, Plain (32 oz)', size: 32, sizeUnit: u.ounce, organic: true,
                listings: [{ store: stores.wholeFoods, price: 6.99, link: 'https://www.amazon.com/dp/B07MYG86VS' }],
                nutrition: {
                    [u.cup.name]: { servings: 5, servingSize: 0.75, calories: 150, fat: 6, saturatedFat: 3.5, transFat: 0, cholesterol: 0, carbs: 7, sodium: 65, sugar: 5, protein: 16, fiber: 0 },
                },
            },
        ],
    }),

    // Product label.
    fetaCheese: ingredientFactory('Feta', {
        products: [
            {
                brand: '365', variant: 'Feta Crumbles (6 oz)', size: 6, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 4.49, link: 'https://www.amazon.com/dp/B074JD6HH5' }],
                nutrition: {
                    [u.ounce.name]: { servings: 6, servingSize: 1, calories: 70, fat: 4, saturatedFat: 2.5, transFat: 0, cholesterol: 15, carbs: 2, sodium: 340, sugar: 0.99, protein: 6, fiber: 0 },
                },
            },
        ],
    }),

    // Product label.
    cheddarCheese: ingredientFactory('Cheddar', {
        products: [
            {
                brand: 'Cabot', variant: 'Seriously Sharp Cheddar Bar (8 oz)', size: 8, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 2.51, link: 'https://www.amazon.com/dp/B00LN76PC6' }],
                nutrition: {
                    [u.ounce.name]: { servings: 8, servingSize: 1, calories: 110, fat: 9, saturatedFat: 6, transFat: 0, cholesterol: 30, carbs: 1, sodium: 200, sugar: 0, protein: 7, fiber: 0 },
                },
            },
        ],
    }),

    // Product label.
    pecorinoRomano: ingredientFactory('Pecorino Romano', {
        products: [
            {
                brand: 'Fulvi', variant: 'Pecorino Romano (wedge, sold by lb)', size: 1, sizeUnit: u.pound, bulk: true,
                listings: [{ store: stores.wholeFoods, price: 16.81, link: 'https://www.amazon.com/dp/B078F7M6GJ' }],
                nutrition: {
                    [u.tbsp.name]: { servings: 90.7, servingSize: 1, calories: 20, fat: 2, saturatedFat: 1, transFat: 0, cholesterol: 5, carbs: 0, sodium: 100, sugar: 0, protein: 1, fiber: 0 },
                },
            },
        ],
    }),

    // Product label.
    smokedSalmon: ingredientFactory('Smoked Salmon', {
        isMeatProduct: true,
        products: [
            {
                brand: 'Spence', variant: 'Traditional Scottish Style Smoked Salmon (4 oz)', size: 4, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 9.59, link: 'https://www.amazon.com/dp/B010OUFRI0' }],
                nutrition: {
                    [u.ounce.name]: { servings: 2, servingSize: 2, calories: 130, fat: 8, saturatedFat: 2, transFat: 0, cholesterol: 35, carbs: 0, sodium: 700, sugar: 0, protein: 13, fiber: 0 },
                },
            },
        ],
    }),

    // Product label.
    turkeyBacon: ingredientFactory('Turkey Bacon', {
        isMeatProduct: true,
        products: [
            {
                brand: '365', variant: 'Organic Sugar-Free Uncured Turkey Bacon (8 oz)', size: 8, sizeUnit: u.ounce, organic: true,
                listings: [{ store: stores.wholeFoods, price: 5.62, link: 'https://www.amazon.com/dp/B0FBSD9L7B' }],
                nutrition: {
                    [u.ounce.name]: { servings: 8, servingSize: 1, calories: 45, fat: 2.5, saturatedFat: 0.5, transFat: 0, cholesterol: 20, carbs: 0, sodium: 270, sugar: 0, protein: 6, fiber: 0 },
                },
            },
        ],
    }),

    // Product label.
    veganButterySpread: ingredientFactory('Vegan Buttery Spread Alternative', {
        products: [
            {
                brand: 'Earth Balance', variant: 'Organic Buttery Whipped Spread (13 oz)', size: 13, sizeUnit: u.ounce, organic: true,
                listings: [{ store: stores.wholeFoods, price: 4.49, link: 'https://www.amazon.com/dp/B01MZH88DU' }],
                nutrition: {
                    [u.tbsp.name]: { servings: 33, servingSize: 1, calories: 80, fat: 9, saturatedFat: 2.5, transFat: 0, cholesterol: 0, carbs: 0, sodium: 90, sugar: 0, protein: 0, fiber: 0 },
                },
            },
        ],
    }),

    // Product label.
    nonAlcoholicBeer: ingredientFactory('Non-Alcoholic Beer', {
        products: [
            {
                brand: 'Stella Artois', variant: '0.0 Non-Alcoholic Beer (6 pack, 11.2 fl oz)', size: 6, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 9.99, link: 'https://www.amazon.com/dp/B0BRP8BY8X' }],
                nutrition: {
                    [u.fluidOunce.name]: { servings: 6, servingSize: 11.2, calories: 59, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 13.2, sodium: 0, sugar: 0, protein: 1.5, fiber: 0 },
                },
            },
        ],
    }),

    // Product label.
    gingerAle: ingredientFactory('Ginger Ale (Zero Sugar)', {
        products: [
            {
                brand: 'Zevia', variant: 'Zero Sugar Ginger Ale (6 pack, 12 oz)', size: 6, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 7.59, link: 'https://www.amazon.com/dp/B00C0TEHVC' }],
                nutrition: {
                    [u.fluidOunce.name]: { servings: 6, servingSize: 12, calories: 0, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
                },
            },
        ],
    }),

    // Product label.
    prebioticSoda: ingredientFactory('Prebiotic Soda', {
        products: [
            {
                brand: 'Poppi', variant: 'Cherry Limeade (4 pack, 12 fl oz)', size: 4, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 6.49, link: 'https://www.amazon.com/dp/B0C34QZD1L' }],
                nutrition: {
                    [u.fluidOunce.name]: { servings: 4, servingSize: 12, calories: 25, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 7, sodium: 0, sugar: 5, protein: 0, fiber: 2 },
                },
            },
            {
                brand: 'Olipop', variant: 'Caramel Apple (12 oz can)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 1.99, link: 'https://www.amazon.com/dp/B0GKD2XP4G' }],
                nutrition: {
                    [u.fluidOunce.name]: { servings: 1, servingSize: 12, calories: 50, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 16, sodium: 30, sugar: 5, protein: 0, fiber: 9 },
                },
            },
            {
                brand: 'Poppi', variant: 'Watermelon (12 oz can)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 2.49, link: 'https://www.amazon.com/dp/B092KKW86T' }],
                nutrition: {
                    [u.fluidOunce.name]: { servings: 1, servingSize: 12, calories: 25, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 7, sodium: 0, sugar: 5, protein: 0, fiber: 2 },
                },
            },
            {
                brand: 'Poppi', variant: 'Root Beer (12 oz can)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 2.49, link: 'https://www.amazon.com/dp/B09G9B91J3' }],
                nutrition: {
                    [u.fluidOunce.name]: { servings: 1, servingSize: 12, calories: 25, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 7, sodium: 35, sugar: 5, protein: 0, fiber: 2 },
                },
            },
        ],
    }),

    // Product label.
    babyFoodPouch: ingredientFactory('Baby Food Pouch (Meat & Veg)', {
        isMeatProduct: true,
        products: [
            {
                brand: 'Serenity Kids', variant: 'Chicken Organic Pouch (3.5 oz)', size: 1, sizeUnit: u.unit, organic: true,
                listings: [{ store: stores.wholeFoods, price: 4.19, link: 'https://www.amazon.com/dp/B07NR6CJLN' }],
                nutrition: {
                    [u.unit.name]: { servings: 1, servingSize: 1, calories: 90, fat: 5, saturatedFat: 1, transFat: 0, cholesterol: 10, carbs: 8, sodium: 60, sugar: 3, protein: 5, fiber: 3 },
                },
            },
            {
                brand: 'Serenity Kids', variant: 'Grass-Fed Bison, Kabocha Squash & Spinach Organic Pouch (3.5 oz)', size: 1, sizeUnit: u.unit, organic: true,
                listings: [{ store: stores.wholeFoods, price: 4.19, link: 'https://www.amazon.com/dp/B07NRKKMRL' }],
                nutrition: {
                    [u.unit.name]: { servings: 1, servingSize: 1, calories: 80, fat: 5, saturatedFat: 1, transFat: 0, cholesterol: 10, carbs: 5, sodium: 25, sugar: 2, protein: 5, fiber: 2 },
                },
            },
            {
                brand: 'Serenity Kids', variant: 'Beef, Sweet Potato & Kale Organic Pouch (3.5 oz)', size: 1, sizeUnit: u.unit, organic: true,
                listings: [{ store: stores.wholeFoods, price: 4.19, link: 'https://www.amazon.com/dp/B07NRCDWGB' }],
                nutrition: {
                    [u.unit.name]: { servings: 1, servingSize: 1, calories: 100, fat: 5, saturatedFat: 2, transFat: 0, cholesterol: 10, carbs: 10, sodium: 25, sugar: 3, protein: 5, fiber: 2 },
                },
            },
        ],
    }),

    // Product label.
    soup: ingredientFactory('Prepared Soup', {
        products: [
            {
                brand: 'Whole Foods Market Kitchens', variant: 'Nana\'s Chicken Noodle Soup (24 oz)', size: 24, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 6.74, link: 'https://www.amazon.com/dp/B0884VYWR3' }],
                nutrition: {
                    [u.cup.name]: { servings: 3, servingSize: 1, calories: 80, fat: 1, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 11, sodium: 620, sugar: 2, protein: 7, fiber: 1 },
                },
            },
            {
                brand: 'Whole Foods Market Kitchens', variant: 'Turkey & Wild Rice Soup (24 oz)', size: 24, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 6.74, link: 'https://www.amazon.com/dp/B089PMDGR3' }],
                nutrition: {
                    [u.cup.name]: { servings: 3, servingSize: 1, calories: 190, fat: 8, saturatedFat: 4.5, transFat: 0, cholesterol: 35, carbs: 22, sodium: 720, sugar: 3, protein: 8, fiber: 3 },
                },
            },
            {
                brand: 'Whole Foods Market Kitchens', variant: 'Double Cheddar Broccoli Soup (24 oz)', size: 24, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 9.99, link: 'https://www.amazon.com/dp/B089PMG9LB' }],
                nutrition: {
                    [u.cup.name]: { servings: 3, servingSize: 1, calories: 310, fat: 23, saturatedFat: 14, transFat: 1, cholesterol: 75, carbs: 14, sodium: 870, sugar: 3, protein: 13, fiber: 1 },
                },
            },
            {
                brand: 'Whole Foods Market Kitchens', variant: 'Chile Verde Chicken Soup (24 oz)', size: 24, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 10.79, link: 'https://www.amazon.com/dp/B09XC2L3DS' }],
                nutrition: {
                    [u.cup.name]: { servings: 3, servingSize: 1, calories: 159, fat: 7, saturatedFat: 1, transFat: 0, cholesterol: 14.7, carbs: 18, sodium: 629.7, sugar: 4, protein: 7, fiber: 2 },
                },
            },
            {
                brand: 'Whole Foods Market Kitchens', variant: 'Classic Beef Chili (24 oz)', size: 24, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 7.34, link: 'https://www.amazon.com/dp/B089PMTQ67' }],
                nutrition: {
                    [u.cup.name]: { servings: 2.5, servingSize: 1, calories: 300, fat: 17, saturatedFat: 6, transFat: 0, cholesterol: 55, carbs: 25, sodium: 600, sugar: 7, protein: 20, fiber: 9 },
                },
            },
        ],
    }),

    // Product label.
    frozenPizza: ingredientFactory('Frozen Pizza', {
        products: [
            {
                brand: 'Whole Foods Market', variant: 'Mushroom with Truffle Sauce Pizza (13.4 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 7.69, link: 'https://www.amazon.com/dp/B0CNS3V1CM' }],
                nutrition: {
                    [u.gram.name]: { servings: 3, servingSize: 126, calories: 310, fat: 13, saturatedFat: 4.5, transFat: 0, cholesterol: 20, carbs: 37, sodium: 550, sugar: 1, protein: 12, fiber: 3 },
                },
            },
            {
                brand: 'Caulipower', variant: 'Cheese Lovers Cauliflower Crust Pizza (11.1 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 7.74, link: 'https://www.amazon.com/dp/B0B9J5DXP6' }],
                nutrition: {
                    [u.gram.name]: { servings: 2, servingSize: 157, calories: 400, fat: 18, saturatedFat: 7, transFat: 0, cholesterol: 55, carbs: 46, sodium: 630, sugar: 4, protein: 14, fiber: 3 },
                },
            },
            {
                brand: 'Caulipower', variant: 'Veggie Cauliflower Crust Pizza (10.9 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 7.74, link: 'https://www.amazon.com/dp/B0747V9FBB' }],
                nutrition: {
                    [u.gram.name]: { servings: 2, servingSize: 165, calories: 310, fat: 14, saturatedFat: 4, transFat: 0, cholesterol: 0, carbs: 37, sodium: 500, sugar: 2, protein: 10, fiber: 3 },
                },
            },
            {
                brand: 'Whole Foods Market', variant: 'Burrata Pesto Pizza (13.5 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 7.69, link: 'https://www.amazon.com/dp/B0CNS4KYFR' }],
                nutrition: {
                    [u.gram.name]: { servings: 3, servingSize: 128, calories: 330, fat: 15, saturatedFat: 5, transFat: 0, cholesterol: 15, carbs: 38, sodium: 620, sugar: 2, protein: 11, fiber: 3 },
                },
            },
        ],
    }),

    // Product label.
    tacoShell: ingredientFactory('Taco Shells', {
        products: [
            {
                brand: '365', variant: 'Organic Blue Corn Taco Shells (5.5 oz)', size: 12, sizeUnit: u.unit, organic: true,
                listings: [{ store: stores.wholeFoods, price: 3.49, link: 'https://www.amazon.com/dp/B074J7QC8R' }],
                nutrition: {
                    [u.unit.name]: { servings: 6, servingSize: 2, calories: 120, fat: 7, saturatedFat: 0.5, transFat: 0, cholesterol: 0, carbs: 14, sodium: 0, sugar: 0, protein: 2, fiber: 1 },
                },
            },
            {
                brand: '365', variant: 'Organic Yellow Corn Taco Shells (5.5 oz)', size: 12, sizeUnit: u.unit, organic: true,
                listings: [{ store: stores.wholeFoods, price: 3.49, link: 'https://www.amazon.com/dp/B074H577W3' }],
                nutrition: {
                    [u.unit.name]: { servings: 6, servingSize: 2, calories: 120, fat: 7, saturatedFat: 0.5, transFat: 0, cholesterol: 0, carbs: 14, sodium: 0, sugar: 0, protein: 2, fiber: 1 },
                },
            },
        ],
    }),

    // Product label.
    bagel: ingredientFactory('Bagels', {
        products: [
            {
                brand: 'Dave\'s Killer Bread', variant: 'Organic Cinnamon Raisin Remix Bagels (5 ct)', size: 5, sizeUnit: u.unit, organic: true,
                listings: [{ store: stores.wholeFoods, price: 6.39, link: 'https://www.amazon.com/dp/B01N5I0QS2' }],
                nutrition: {
                    [u.unit.name]: { servings: 5, servingSize: 1, calories: 270, fat: 3, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 51, sodium: 400, sugar: 11, protein: 12, fiber: 3 },
                },
            },
            {
                brand: '365', variant: 'Everything Bagels (6 ct, 18 oz)', size: 6, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 3.19, link: 'https://www.amazon.com/dp/B0DPXJWSQD' }],
                nutrition: {
                    [u.unit.name]: { servings: 6, servingSize: 1, calories: 240, fat: 2, saturatedFat: 0.5, transFat: 0, cholesterol: 0, carbs: 44, sodium: 280, sugar: 3, protein: 8, fiber: 1 },
                },
            },
        ],
    }),

    // Product label.
    crescentRoll: ingredientFactory('Crescent Rolls', {
        products: [
            {
                brand: 'Immaculate Baking Company', variant: 'Organic Crescent Rolls (8 oz, 8 ct)', size: 8, sizeUnit: u.unit, organic: true,
                listings: [{ store: stores.wholeFoods, price: 5.34, link: 'https://www.amazon.com/dp/B07N3F2PDV' }],
                nutrition: {
                    [u.unit.name]: { servings: 8, servingSize: 1, calories: 90, fat: 3, saturatedFat: 1.5, transFat: 0, cholesterol: 0, carbs: 13, sodium: 300, sugar: 2, protein: 1, fiber: 0 },
                },
            },
        ],
    }),

    // Typical nutrition.
    cinnamonRoll: ingredientFactory('Cinnamon Rolls', {
        products: [
            {
                brand: 'Immaculate Baking Company', variant: 'Organic Gingerbread Cinnamon Rolls with Icing (5 ct, 17.5 oz)', size: 5, sizeUnit: u.unit, organic: true,
                listings: [{ store: stores.wholeFoods, price: 6, link: 'https://www.amazon.com/dp/B0FG8FZFSZ' }],
                nutrition: {
                    [u.unit.name]: { servings: 5, servingSize: 1, calories: 330, fat: 12, saturatedFat: 5, transFat: 0, cholesterol: 0, carbs: 53, sodium: 710, sugar: 24, protein: 4, fiber: 2 },
                },
            },
        ],
    }),

    // Product label.
    croissant: ingredientFactory('Croissants', {
        products: [
            {
                brand: 'Whole Foods Market', variant: 'Frozen Mini Butter Croissants (12 ct, 11 oz)', size: 12, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 5.44, link: 'https://www.amazon.com/dp/B0HCNRFW2W' }],
                nutrition: {
                    [u.unit.name]: { servings: 12, servingSize: 1, calories: 130, fat: 7, saturatedFat: 4.5, transFat: 0, cholesterol: 25, carbs: 14, sodium: 135, sugar: 2, protein: 3, fiber: 1 },
                },
            },
        ],
    }),

    // Product label.
    cupcake: ingredientFactory('Cupcake', {
        products: [
            {
                brand: 'Whole Foods Market Kitchens', variant: 'Carrot Cupcake, Vegan (3 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 3.29, link: 'https://www.amazon.com/dp/B0DTB3RP54' }],
                nutrition: {
                    [u.unit.name]: { servings: 1, servingSize: 1, calories: 380, fat: 20, saturatedFat: 4, transFat: 0, cholesterol: 0, carbs: 48, sodium: 240, sugar: 34, protein: 3, fiber: 1 },
                },
            },
        ],
    }),

    // Product label.
    pretzelCrisps: ingredientFactory('Pretzel Crisps', {
        products: [
            {
                brand: 'Snack Factory', variant: 'Brioche Pretzel Crisps (7.2 oz)', size: 7.2, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 3.27, link: 'https://www.amazon.com/dp/B0DCQJBDFK' }],
                nutrition: {
                    [u.ounce.name]: { servings: 7, servingSize: 1, calories: 110, fat: 1, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 23, sodium: 220, sugar: 2, protein: 3, fiber: 0.5 },
                },
            },
        ],
    }),

    // Product label.
    cereal: ingredientFactory('Cereal', {
        products: [
            {
                brand: 'Food for Life', variant: 'Ezekiel 4:9 Organic Sprouted Cinnamon Raisin (16 oz)', size: 16, sizeUnit: u.ounce, organic: true,
                listings: [{ store: stores.wholeFoods, price: 8.49, link: 'https://www.amazon.com/dp/B000VK9VY0' }],
                nutrition: {
                    [u.cup.name]: { servings: 8, servingSize: 0.5, calories: 190, fat: 1, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 41, sodium: 160, sugar: 8, protein: 7, fiber: 5 },
                },
            },
        ],
    }),

    // Product label.
    frozenWaffles: ingredientFactory('Frozen Waffles', {
        products: [
            {
                brand: 'Van\'s', variant: 'Power Grains Waffles (9 oz)', size: 6, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 4.69, link: 'https://www.amazon.com/dp/B00CJ5U2IE' }],
                nutrition: {
                    [u.unit.name]: { servings: 3, servingSize: 2, calories: 200, fat: 7, saturatedFat: 0.5, transFat: 0, cholesterol: 0, carbs: 26, sodium: 170, sugar: 6, protein: 10, fiber: 1 },
                },
            },
        ],
    }),

    // Product label.
    fruitNutCrisps: ingredientFactory('Fruit & Nut Crisps', {
        products: [
            {
                brand: 'Raincoast Crisps', variant: 'Rosemary Raisin Pecan (5.3 oz)', size: 5.3, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 7.19, link: 'https://www.amazon.com/dp/B0781225KS' }],
                nutrition: {
                    [u.unit.name]: { servings: 10, servingSize: 3, calories: 70, fat: 2.5, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 9, sodium: 90, sugar: 3, protein: 2, fiber: 1 },
                },
            },
        ],
    }),

    // Product label.
    tacoSeasoning: ingredientFactory('Taco Seasoning Mix', {
        products: [
            {
                brand: 'Simply Organic', variant: 'Mild Taco Seasoning Mix (1 oz)', size: 1, sizeUnit: u.ounce, organic: true,
                listings: [{ store: stores.wholeFoods, price: 1.99, link: 'https://www.amazon.com/dp/B06X9TWZHM' }],
                nutrition: {
                    [u.tbsp.name]: { servings: 4, servingSize: 1, calories: 20, fat: 0.5, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 4, sodium: 310, sugar: 1, protein: 1, fiber: 2 },
                },
            },
        ],
    }),

    // Product label.
    plantBasedWings: ingredientFactory('Plant-Based Chicken Wings (Frozen)', {
        products: [
            {
                brand: 'Daring', variant: 'Plant-Based Buffalo Chicken Wings (8 oz)', size: 8, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 5.39, link: 'https://www.amazon.com/dp/B0BC26YRDT' }],
                nutrition: {
                    [u.unit.name]: { servings: 3, servingSize: 6, calories: 170, fat: 8, saturatedFat: 1, transFat: 0, cholesterol: 0, carbs: 17, sodium: 760, sugar: 0, protein: 9, fiber: 4 },
                },
            },
        ],
    }),

    // Product label.
    plantBasedSteak: ingredientFactory('Plant-Based Steak (Frozen)', {
        products: [
            {
                brand: 'Chunk', variant: 'Plant Based Steaks (2 ct, 8 oz)', size: 2, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 10.49, link: 'https://www.amazon.com/dp/B0G7LRDGZV' }],
                nutrition: {
                    [u.unit.name]: { servings: 2, servingSize: 1, calories: 160, fat: 4.5, saturatedFat: 3.5, transFat: 0, cholesterol: 0, carbs: 4, sodium: 220, sugar: 0, protein: 25, fiber: 3 },
                },
            },
        ],
    }),

    // Product label.
    blueZonesSpicySweetHawaiianBowl: ingredientFactory('Blue Zones Kitchen Spicy Sweet Hawaiian Bowl', {
        products: [
            {
                brand: 'Blue Zones Kitchen', variant: 'Spicy Sweet Hawaiian Bowl (8.5 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 5.96, link: 'https://www.amazon.com/dp/B0F24SJSRT' }],
                nutrition: {
                    // Label micronutrients: calcium 70 mg, iron 2.3 mg, potassium 570 mg.
                    [u.unit.name]: { servings: 1, servingSize: 1, calories: 250, fat: 9, saturatedFat: 4.5, transFat: 0, cholesterol: 0, carbs: 35, sodium: 430, sugar: 6, protein: 10, fiber: 8, calcium: 70, iron: 2.3, potassium: 570 },
                },
            },
        ],
    }),

    // Product label.
    blueZonesGingerSesameBowl: ingredientFactory('Blue Zones Kitchen Ginger Sesame Bowl', {
        products: [
            {
                brand: 'Blue Zones Kitchen', variant: 'Ginger Sesame Bowl (8 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 5.96, link: 'https://www.amazon.com/dp/B0CDZL6QSD' }],
                nutrition: {
                    // Label micronutrients: calcium 69 mg, iron 3 mg, potassium 434 mg.
                    [u.unit.name]: { servings: 1, servingSize: 1, calories: 240, fat: 7, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 35, sodium: 460, sugar: 5, protein: 11, fiber: 7, calcium: 69, iron: 3, potassium: 434 },
                },
            },
        ],
    }),

    // Product label.
    saladKit: ingredientFactory('Salad Kit', {
        products: [
            {
                brand: '365', variant: 'Organic Kale Caesar Salad Kit (9.25 oz)', size: 9.25, sizeUnit: u.ounce, organic: true,
                listings: [{ store: stores.wholeFoods, price: 4.99, link: 'https://www.amazon.com/dp/B07B66G7MT' }],
                nutrition: {
                    [u.cup.name]: { servings: 2, servingSize: 1, calories: 25, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 5, sodium: 15, sugar: 2, protein: 2, fiber: 2 },
                },
            },
            {
                brand: '365', variant: 'Organic Classic Caesar Salad Kit (7.8 oz)', size: 7.8, sizeUnit: u.ounce, organic: true,
                listings: [{ store: stores.wholeFoods, price: 5.19, link: 'https://www.amazon.com/dp/B08TZBCD7R' }],
                nutrition: {
                    [u.cup.name]: { servings: 2, servingSize: 1, calories: 10, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 2, sodium: 5, sugar: 0.99, protein: 0.99, fiber: 1 },
                },
            },
            {
                brand: 'Ark Foods', variant: 'Chopped Taco Truck Salad Kit (9 oz)', size: 9, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 4.49, link: 'https://www.amazon.com/dp/B0DJFQ9WJN' }],
                nutrition: {
                    [u.cup.name]: { servings: 2.5, servingSize: 1, calories: 180, fat: 14, saturatedFat: 2.5, transFat: 0, cholesterol: 15, carbs: 11, sodium: 200, sugar: 3, protein: 4, fiber: 2 },
                },
            },
            {
                brand: 'Gotham Greens', variant: 'Caesar Salad Kit (6.35 oz)', size: 6.35, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 5.49, link: 'https://www.amazon.com/dp/B0D84DFBF1' }],
                nutrition: {
                    [u.unit.name]: { servings: 1, servingSize: 1, calories: 390, fat: 33, saturatedFat: 8, transFat: 0, cholesterol: 45, carbs: 14, sodium: 690, sugar: 4, protein: 12, fiber: 2 },
                },
            },
        ],
    }),

    // Kinder's organic wing sauce, per 1 tbsp (17 g).
    wingSauce: ingredientFactory('Wing Sauce', {
        products: [
            {
                brand: 'Kinder\'s', variant: 'Organic Bourbon Peach BBQ Wing Sauce (15.2 oz)', size: 15.2, sizeUnit: u.ounce, organic: true,
                listings: [{ store: stores.wholeFoods, price: 8.49, link: 'https://www.amazon.com/dp/B0DGHQ81H2' }],
                nutrition: {
                    [u.tbsp.name]: { servings: 25, servingSize: 1, calories: 30, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 7, sodium: 150, sugar: 7, protein: 0, fiber: 0 },
                },
            },
        ],
    }),

    // Product label.
    kombucha: ingredientFactory('Kombucha', {
        products: [
            {
                brand: 'Health-Ade', variant: 'Organic Berry Lemonade Kombucha (16 fl oz bottle)', size: 1, sizeUnit: u.unit, organic: true,
                listings: [{ store: stores.wholeFoods, price: 4.19, link: 'https://www.amazon.com/dp/B09RQK2BYQ' }],
                nutrition: {
                    [u.unit.name]: { servings: 1, servingSize: 1, calories: 80, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 17, sodium: 0, sugar: 16, protein: 0, fiber: 0 },
                },
            },
        ],
    }),

    // Product label.
    tortillaChips: ingredientFactory('Tortilla Chips', {
        products: [
            {
                brand: '365', variant: 'Organic Restaurant Style White Corn Tortilla Chips (14 oz)', size: 14, sizeUnit: u.ounce, organic: true,
                listings: [{ store: stores.wholeFoods, price: 3.99, link: 'https://www.amazon.com/dp/B07NQVC7VR' }],
                nutrition: {
                    [u.ounce.name]: { servings: 14, servingSize: 1, calories: 140, fat: 7, saturatedFat: 0.5, transFat: 0, cholesterol: 0, carbs: 18, sodium: 65, sugar: 0, protein: 2, fiber: 2 },
                },
            },
        ],
    }),

    // Product label.
    sparklingWhiteTea: ingredientFactory('Sparkling White Tea', {
        products: [
            {
                brand: 'TÖST', variant: 'Rosé Ginger & Elderberry Sparkling White Tea (25.4 fl oz)', size: 25.4, sizeUnit: u.fluidOunce,
                listings: [{ store: stores.wholeFoods, price: 6.99, link: 'https://www.amazon.com/dp/B091GPJRLX' }],
                nutrition: {
                    [u.fluidOunce.name]: { servings: 3.175, servingSize: 8, calories: 40, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 9, sodium: 0, sugar: 9, protein: 0, fiber: 0 },
                },
            },
            {
                brand: 'TÖST', variant: 'White Cranberry Ginger & Spice Sparkling White Tea (750 ml)', size: 25.4, sizeUnit: u.fluidOunce,
                listings: [{ store: stores.wholeFoods, price: 6.99, link: 'https://www.amazon.com/dp/B07GVVRM35' }],
                nutrition: {
                    [u.fluidOunce.name]: { servings: 3.175, servingSize: 8, calories: 45, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 11, sodium: 0, sugar: 11, protein: 0, fiber: 0 },
                },
            },
        ],
    }),

    goodlesMacAndCheese: ingredientFactory('Goodles Assortment', {
        products: [
            {
                brand: 'Goodles', variant: 'Down The Hatch Mac & Cheese (5.25 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 4.59, link: 'https://www.amazon.com/dp/B0BPTPKKDJ' }],
                nutrition: {
                    [u.unit.name]: { servings: 2, servingSize: 0.5, calories: 260, fat: 4, saturatedFat: 1.5, transFat: 0, cholesterol: 10, carbs: 47, sodium: 570, sugar: 5, protein: 14, fiber: 8 },
                },
            },
            {
                brand: 'Goodles', variant: 'Wild Wild Pesto Mac & Cheese (5.25 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 4.59, link: 'https://www.amazon.com/dp/B0GSHB8Z9J' }],
                nutrition: {
                    [u.unit.name]: { servings: 2, servingSize: 0.5, calories: 260, fat: 4, saturatedFat: 2, transFat: 0, cholesterol: 10, carbs: 45, sodium: 650, sugar: 4, protein: 14, fiber: 7 },
                },
            },
            {
                brand: 'Goodles', variant: 'Twirly Hot Shot / Hotshot Jackpot Mac & Cheese (5.25 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 4.59, link: 'https://www.amazon.com/dp/B0GV19GPQC' }],
                nutrition: {
                    [u.unit.name]: { servings: 2, servingSize: 0.5, calories: 260, fat: 3.5, saturatedFat: 1.5, transFat: 0, cholesterol: 10, carbs: 47, sodium: 690, sugar: 5, protein: 14, fiber: 7 },
                },
            },
            {
                brand: 'Goodles', variant: 'Twist My Parm Asiago & Parmesan Spirals Mac & Cheese (5.25 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 4.59, link: 'https://www.amazon.com/dp/B09Y54W719' }],
                nutrition: {
                    [u.unit.name]: { servings: 2, servingSize: 0.5, calories: 260, fat: 4, saturatedFat: 2, transFat: 0, cholesterol: 10, carbs: 47, sodium: 630, sugar: 4, protein: 14, fiber: 6 },
                },
            },
            {
                brand: 'Goodles', variant: 'Vegan Is Believin\' Mac & Cheese (5.25 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 5.79, link: 'https://www.amazon.com/dp/B0B1SQ2WSY' }],
                nutrition: {
                    [u.unit.name]: { servings: 2, servingSize: 0.5, calories: 260, fat: 3.5, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 49, sodium: 530, sugar: 3, protein: 12, fiber: 7 },
                },
            },
            {
                brand: 'Goodles', variant: 'Twirly Alfredo Heights Mac & Cheese (5.25 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 4.59, link: 'https://www.amazon.com/dp/B0GVVKSNSD' }],
                nutrition: {
                    [u.unit.name]: { servings: 2, servingSize: 0.5, calories: 260, fat: 4.5, saturatedFat: 2, transFat: 0, cholesterol: 10, carbs: 46, sodium: 680, sugar: 3, protein: 14, fiber: 7 },
                },
            },
            {
                brand: 'Goodles', variant: 'Shella Good Aged White Cheddar & Shells Mac (6 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 4.59, link: 'https://www.amazon.com/dp/B09RV1ZH11' }],
                nutrition: {
                    [u.unit.name]: { servings: 2.5, servingSize: 0.4, calories: 260, fat: 4, saturatedFat: 2, transFat: 0, cholesterol: 10, carbs: 46, sodium: 590, sugar: 6, protein: 14, fiber: 6 },
                },
            },
            {
                brand: 'Goodles', variant: 'Smokey Dokey Mac & Cheese (6 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 4.59, link: 'https://www.amazon.com/dp/B0CP4M1Y4L' }],
                nutrition: {
                    [u.unit.name]: { servings: 2.5, servingSize: 0.4, calories: 260, fat: 3.5, saturatedFat: 1.5, transFat: 0, cholesterol: 10, carbs: 47, sodium: 600, sugar: 5, protein: 14, fiber: 7 },
                },
            },
            {
                brand: 'Goodles', variant: 'Dreamy Creamy Mac & Cheese (5.25 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 4.59, link: 'https://www.amazon.com/dp/B0DPGP3CGR' }],
                nutrition: {
                    [u.unit.name]: { servings: 2, servingSize: 0.5, calories: 270, fat: 5, saturatedFat: 2.5, transFat: 0, cholesterol: 15, carbs: 46, sodium: 620, sugar: 3, protein: 14, fiber: 7 },
                },
            },
            {
                brand: 'Goodles', variant: 'Here Comes Truffle Mac & Cheese (6 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 5.79, link: 'https://www.amazon.com/dp/B0BPTXRFRN' }],
                nutrition: {
                    [u.unit.name]: { servings: 2.5, servingSize: 0.4, calories: 260, fat: 3.5, saturatedFat: 1.5, transFat: 0, cholesterol: 10, carbs: 47, sodium: 600, sugar: 5, protein: 14, fiber: 7 },
                },
            },
            {
                brand: 'Goodles', variant: 'Thrilled Cheese Mac & Cheese (listed 6 oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 4.59, link: 'https://www.amazon.com/dp/B0F7RRBKN8' }],
                nutrition: {
                    [u.unit.name]: { servings: 2, servingSize: 0.5, calories: 260, fat: 4, saturatedFat: 1.5, transFat: 0, cholesterol: 10, carbs: 47, sodium: 610, sugar: 4, protein: 14, fiber: 7 },
                },
            },
        ],
    }),

    // Product label.
    jerky: ingredientFactory('Jerky', {
        isMeatProduct: true,
        products: [
            {
                brand: 'Krave', variant: 'Wagyu Garlic Truffle Beef Jerky (2.1 oz)', size: 2.1, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 8.29, link: 'https://www.amazon.com/dp/B0D1KLCLP5' }],
                nutrition: {
                    [u.ounce.name]: { servings: 2, servingSize: 1, calories: 70, fat: 2, saturatedFat: 0.5, transFat: 0, cholesterol: 25, carbs: 2, sodium: 400, sugar: 2, protein: 10, fiber: 0 },
                },
            },
            {
                brand: 'Archer', variant: 'Original Bison Jerky (2 oz)', size: 2, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 5.61, link: 'https://www.amazon.com/dp/B0CSPQJ6P3' }],
                nutrition: {
                    [u.ounce.name]: { servings: 1, servingSize: 2, calories: 140, fat: 1, saturatedFat: 0, transFat: 0, cholesterol: 50, carbs: 12, sodium: 770, sugar: 8, protein: 19, fiber: 0 },
                },
            },
        ],
    }),

    // Product label.
    reducedFatMilk: ingredientFactory('Reduced-Fat (2%) Milk', {
        milkSubstitute: true,
        products: [
            {
                brand: '365', variant: 'Reduced Fat 2% Milk (32 fl oz)', size: 32, sizeUnit: u.fluidOunce,
                listings: [{ store: stores.wholeFoods, price: 2.29, link: 'https://www.amazon.com/dp/B074VDB4V4' }],
                nutrition: {
                    [u.cup.name]: { servings: 4, servingSize: 1, calories: 130, fat: 5, saturatedFat: 3, transFat: 0, cholesterol: 20, carbs: 12, sodium: 130, sugar: 12, protein: 8, fiber: 0 },
                },
            },
        ],
    }),

    // Spindrift sparkling water, one 16 fl oz can per serving.
    sparklingWater: ingredientFactory('Sparkling Water', {
        products: [
            {
                brand: 'Spindrift', variant: 'Cherry Sparkling Water (16 fl oz can)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 2.29, link: 'https://www.amazon.com/dp/B0HFP56Y6W' }],
                nutrition: {
                    [u.fluidOunce.name]: { servings: 1, servingSize: 16, calories: 28, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 6, sodium: 0, sugar: 4, protein: 0, fiber: 0 },
                },
            },
            {
                brand: 'Spindrift', variant: 'Island Punch Sparkling Water (16 fl oz can)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 2.29, link: 'https://www.amazon.com/dp/B0HFP3327H' }],
                nutrition: {
                    [u.fluidOunce.name]: { servings: 1, servingSize: 16, calories: 18, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 4, sodium: 0, sugar: 2, protein: 0, fiber: 0 },
                },
            },
        ],
    }),

    // Product label.
    greekYogurtDrink: ingredientFactory('Greek Yogurt Drink', {
        products: [
            {
                brand: 'Chobani', variant: 'Lowfat 20g Protein Greek Yogurt Drink, Peaches & Cream (10 fl oz)', size: 1, sizeUnit: u.unit,
                listings: [{ store: stores.wholeFoods, price: 3.79, link: 'https://www.amazon.com/dp/B0DLZNSM6F' }],
                nutrition: {
                    // Label micronutrients: calcium 320 mg, iron 1 mg, potassium 420 mg.
                    [u.unit.name]: { servings: 1, servingSize: 1, calories: 160, fat: 3, saturatedFat: 2, transFat: 0, cholesterol: 20, carbs: 14, sodium: 115, sugar: 11, protein: 20, fiber: 1, calcium: 320, iron: 1, potassium: 420 },
                },
            },
        ],
    }),

    // Product label.
    ham: ingredientFactory('Sliced Ham', {
        isMeatProduct: true,
        products: [
            {
                brand: 'North Country Smokehouse', variant: 'Organic Applewood Smoked Ham, sliced (6 oz)', size: 6, sizeUnit: u.ounce, organic: true,
                listings: [{ store: stores.wholeFoods, price: 8.29, link: 'https://www.amazon.com/dp/B07XCXXD8S' }],
                nutrition: {
                    [u.ounce.name]: { servings: 3, servingSize: 2, calories: 50, fat: 0.6, saturatedFat: 0.5, transFat: 0, cholesterol: 30, carbs: 1, sodium: 440, sugar: 0, protein: 12, fiber: 0 },
                },
            },
        ],
    }),

    // Product label.
    raspberry: ingredientFactory('Raspberries', {
        products: [
            {
                brand: 'Whole Foods Market', variant: 'Red Raspberries (12 oz)', size: 12, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 4.99, link: 'https://www.amazon.com/dp/B0029BLMFK' }],
                nutrition: {
                    // USDA FDC 167755, Raspberries, raw. 1 cup = 123 g. Folate is DFE.
                    [u.cup.name]: { servings: 1.38, servingSize: 1, calories: 64, fat: 0.8, saturatedFat: 0.02, transFat: 0, cholesterol: 0, carbs: 15, sodium: 1.2, sugar: 5.44, protein: 1.48, fiber: 8, potassium: 185.7, magnesium: 27.06, calcium: 30.75, iron: 0.8487, zinc: 0.5166, copper: 0.1107, selenium: 0.246, manganese: 0.8241, phosphorus: 35.67, folate: 25.83, thiamin: 0.0394, riboflavin: 0.0467, niacin: 0.7355, vitaminB6: 0.0677, vitaminA: 2.46, vitaminC: 32.226, vitaminE: 1.0701, vitaminK1: 9.594, choline: 15.129 },
                },
            },
        ],
    }),

    // Product label.
    salsa: ingredientFactory('Salsa', {
        products: [
            {
                brand: 'Jalapa Jar', variant: 'Medium Brooklyn Blend Salsa (16 oz)', size: 16, sizeUnit: u.ounce,
                listings: [{ store: stores.wholeFoods, price: 9.49, link: 'https://www.amazon.com/dp/B072YX84R2' }],
                nutrition: {
                    [u.tbsp.name]: { servings: 16, servingSize: 2, calories: 10, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 2, sodium: 230, sugar: 1, protein: 0, fiber: 0 },
                },
            },
        ],
    }),

    superShrooms: ingredientFactory('Super Shrooms', {
        products: [{
            brand: 'Blueprint', variant: 'Mushroom coffee', listings: [{ price: 29 }], size: 30, sizeUnit: u.unit,
            nutrition: scoop(15, 4, 50, 2),
        }],
    }),

    // USDA SR Legacy 173430, Butter, unsalted, scaled from per 100 g to 1 tbsp (14.2 g).
    unsaltedButter: ingredientFactory('Unsalted Butter', {
        nutrition: {
            [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 102, fat: 11.52, saturatedFat: 7.29, transFat: 0.47, cholesterol: 30.53, carbs: 0.01, sodium: 2, sugar: 0.01, protein: 0.12, fiber: 0 },
        },
    }),

    // Label serving is 2 capsules; stored per 1 capsule so 2 units equal the Supplement Facts.
    essentialCapsules: blueprintPill('Essential Capsules', 0, 0, { vitaminD: 25, vitaminE: 33.5, thiamin: 0.55, riboflavin: 0.7, niacin: 7.5, vitaminB6: 0.7, folate: 100, vitaminB12: 62.5, biotin: 25, pantothenicAcid: 3, calcium: 25, iodine: 100, zinc: 7.5, selenium: 14, manganese: 0.5, nicotinamideRiboside: 150, broccoliSeedExtract: 100, glucoraphanin: 10, fisetin: 50, luteolin: 50, ubiquinol: 25, lactobacillusAcidophilus: 10, spermidine: 5, boron: 1.5, lithium: 0.5 }),
    advancedAntioxidants: blueprintPill('Advanced Antioxidants', 0, 0, { vitaminK1: 1500, lycopene: 15, astaxanthin: 12, lutein: 10, vitaminK2Mk4: 5, zeaxanthin: 2, vitaminK2Mk7: 600 }),
    // Label serving is 2 capsules; stored per 1 capsule.
    omega3: blueprintPill('Omega-3', 6, 0.675, { totalOmega3: 400, epa: 200, dha: 200 }),
    ashwagandhaRhodiola: blueprintPill('Ashwagandha + Rhodiola', 0, 0, { rhodiola: 300, rosavins: 9, ashwagandha: 120 }),
    essentialMicrobiome: blueprintPill('Essential Microbiome', 0, 0, { butyrate: 300, akkermansia: 50 }),

    // USDA FDC 169968, Broccoli, frozen, chopped, unprepared, per 100 g. Folate is DFE.
    broccoli: ingredientFactory('Broccoli', {
        products: [{
            brand: '365', variant: 'Organic Broccoli Florets (frozen, 16 oz)', size: 16, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, link: 'https://www.amazon.com/dp/B074H4SHGV' }],
        }],
        nutrition: { [u.gram.name]: { servings: 1, servingSize: 100, calories: 26, fat: 0.29, saturatedFat: 0.044, transFat: 0, cholesterol: 0, carbs: 4.78, sodium: 24, sugar: 1.35, protein: 2.81, fiber: 3, potassium: 212, magnesium: 18, calcium: 56, iron: 0.81, zinc: 0.48, copper: 0.038, selenium: 2.8, manganese: 0.294, phosphorus: 50, folate: 67, thiamin: 0.053, riboflavin: 0.096, niacin: 0.47, vitaminB6: 0.13, vitaminA: 52, vitaminC: 56.4, vitaminE: 1.22, vitaminK1: 81.1, choline: 14.9 } },
    }),
    // USDA FDC 170398, Cauliflower, frozen, unprepared, per 100 g. Folate is DFE.
    cauliflower: ingredientFactory('Cauliflower', {
        products: [{
            brand: '365', variant: 'Organic Cauliflower (frozen, 16 oz)', size: 16, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, link: 'https://www.amazon.com/dp/B074H5HG49' }],
        }],
        nutrition: { [u.gram.name]: { servings: 1, servingSize: 100, calories: 24, fat: 0.27, saturatedFat: 0.041, transFat: 0, cholesterol: 0, carbs: 4.68, sodium: 24, sugar: 2.22, protein: 2.01, fiber: 2.3, potassium: 193, magnesium: 12, calcium: 22, iron: 0.54, zinc: 0.17, copper: 0.031, selenium: 0.8, manganese: 0.197, phosphorus: 35, folate: 64, thiamin: 0.051, riboflavin: 0.07, niacin: 0.429, vitaminB6: 0.123, vitaminA: 1, vitaminC: 48.8, vitaminE: 0.07, vitaminK1: 14.8, choline: 41.9 } },
    }),
    // USDA FDC 169242, Mushrooms, shiitake, raw, per 100 g. Saturated fat, cholesterol, vitamin A, vitamin C, vitamin E, vitamin K, and choline are not reported. Folate is DFE.
    shiitakeMushroom: ingredientFactory('Shiitake Mushroom', {
        products: [{
            brand: 'Woodstock', variant: 'Organic Shiitake (frozen, 10 oz)', size: 10, sizeUnit: u.ounce, organic: true,
            listings: [{ store: stores.wholeFoods, link: 'https://www.amazon.com/dp/B0789F6D16' }],
        }],
        nutrition: { [u.gram.name]: { servings: 1, servingSize: 100, calories: 34, fat: 0.49, transFat: 0, carbs: 6.79, sodium: 9, sugar: 2.38, protein: 2.24, fiber: 2.5, potassium: 304, magnesium: 20, calcium: 2, iron: 0.41, zinc: 1.03, copper: 0.142, selenium: 5.7, manganese: 0.23, phosphorus: 112, folate: 13, thiamin: 0.015, riboflavin: 0.217, niacin: 3.88, vitaminB6: 0.293 } },
    }),
    // USDA FDC 169231, Ginger root, raw, per 100 g. Folate is DFE.
    gingerRoot: ingredientFactory('Ginger Root', {
        products: [{
            brand: 'Organic', variant: 'Organic Ginger Root', size: 1, sizeUnit: u.unit, organic: true,
            listings: [{ store: stores.wholeFoods, link: 'https://www.amazon.com/dp/B0C6V3416T' }],
        }],
        nutrition: { [u.gram.name]: { servings: 1, servingSize: 100, calories: 80, fat: 0.75, saturatedFat: 0.203, transFat: 0, cholesterol: 0, carbs: 17.8, sodium: 13, sugar: 1.7, protein: 1.82, fiber: 2, potassium: 415, magnesium: 43, calcium: 16, iron: 0.6, zinc: 0.34, copper: 0.226, selenium: 0.7, manganese: 0.229, phosphorus: 34, folate: 11, thiamin: 0.025, riboflavin: 0.034, niacin: 0.75, vitaminB6: 0.16, vitaminC: 5, vitaminE: 0.26, vitaminK1: 0.1, choline: 28.8 } },
    }),
    // USDA FDC 168155, Limes, raw. 1 fruit (2" dia) = 67 g. Folate is DFE.
    lime: ingredientFactory('Lime', {
        products: [{
            brand: 'Whole Foods Market', variant: 'Lime Regular Conventional, 1 Each', size: 1, sizeUnit: u.unit,
            listings: [{ store: stores.wholeFoods, link: 'https://www.amazon.com/dp/B07811WM8Z' }],
        }],
        nutrition: { [u.unit.name]: { servings: 1, servingSize: 1, calories: 20.1, fat: 0.134, saturatedFat: 0.01474, transFat: 0, cholesterol: 0, carbs: 7.035, sodium: 1.34, sugar: 1.1323, protein: 0.469, fiber: 1.876, potassium: 68.34, magnesium: 4.02, calcium: 22.11, iron: 0.402, zinc: 0.0737, copper: 0.0436, selenium: 0.268, manganese: 0.0054, phosphorus: 12.06, folate: 5.36, thiamin: 0.0201, riboflavin: 0.0134, niacin: 0.134, vitaminB6: 0.0288, vitaminA: 1.34, vitaminC: 19.497, vitaminE: 0.1474, vitaminK1: 0.402, choline: 3.417 } },
    }),
    // USDA FDC 173469, Vinegar, cider. 1 tbsp = 14.9 g. Folate is DFE.
    appleCiderVinegar: ingredientFactory('Apple Cider Vinegar', {
        products: [{
            brand: '365', variant: 'Organic Raw Apple Cider Vinegar (16 fl oz)', size: 16, sizeUnit: u.fluidOunce, organic: true,
            listings: [
                { store: stores.wholeFoods, price: 3.28, link: 'https://www.amazon.com/dp/B07NRSPWL2' },
                { store: stores.amazon, price: 3.12, subscribeAndSave: true, link: 'https://www.amazon.com/dp/B07NRSPWL2' },
            ],
        }],
        nutrition: { [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 3.129, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 0.13857, sodium: 0.745, sugar: 0.0596, protein: 0, fiber: 0, potassium: 10.877, magnesium: 0.745, calcium: 1.043, iron: 0.0298, zinc: 0.006, copper: 0.0012, selenium: 0.0149, manganese: 0.0371, phosphorus: 1.192 } },
    }),

    // USDA FDC 170569, Nuts, brazilnuts, dried, unblanched. 1 kernel = 5 g. Folate is DFE. Trans fat is not reported. Vitamin A and vitamin K are reported as 0.
    brazilNut: ingredientFactory('Brazil Nuts', {
        products: [{
            brand: 'Aurora', variant: 'Raw Brazil Nuts (6.75 oz)', size: 6.75, sizeUnit: u.ounce,
            listings: [{ store: stores.wholeFoods, link: 'https://www.amazon.com/dp/B09P5YFLHB' }],
        }, {
            // NOW label differs mainly in selenium (59 mcg per 5 nuts) and nut weight. USDA stays the nutrition basis.
            brand: 'NOW Foods', variant: 'Organic Raw Brazil Nuts (10 oz)', size: 10, sizeUnit: u.ounce, organic: true,
            listings: [
                { store: stores.amazon, price: 11.99, link: 'https://www.amazon.com/dp/B00CJDX558' },
                { store: stores.amazon, price: 11.39, subscribeAndSave: true, link: 'https://www.amazon.com/dp/B00CJDX558' },
            ],
        }],
        nutrition: { [u.unit.name]: { servings: 1, servingSize: 1, calories: 32.95, fat: 3.355, saturatedFat: 0.805, cholesterol: 0, carbs: 0.585, sodium: 0.15, sugar: 0.1165, protein: 0.715, fiber: 0.375, potassium: 32.95, magnesium: 18.8, calcium: 8, iron: 0.1215, zinc: 0.203, copper: 0.087, selenium: 96, manganese: 0.061, phosphorus: 36.25, folate: 1.1, thiamin: 0.0308, riboflavin: 0.0018, niacin: 0.0147, vitaminB6: 0.005, vitaminC: 0.035, vitaminE: 0.2825, choline: 1.44 } },
    }),

    // USDA FDC 170556, Seeds, pumpkin and squash seed kernels, dried. 1 cup = 129 g, so 1 tbsp = 8.0625 g and 1/4 cup = 32.25 g. Folate is DFE.
    pumpkinSeed: ingredientFactory('Pumpkin Seeds (Pepitas)', {
        products: [{
            brand: '365', variant: 'Organic Pumpkin Seeds (8 oz)', size: 8, sizeUnit: u.ounce, organic: true,
            listings: [
                { store: stores.wholeFoods, price: 4.99, link: 'https://www.amazon.com/dp/B07GL6JLZY' },
                { store: stores.amazon, price: 4.74, subscribeAndSave: true, link: 'https://www.amazon.com/dp/B07GL6JLZY' },
            ],
        }],
        nutrition: {
            [u.tbsp.name]: { servings: 1, servingSize: 1, calories: 45.0694, fat: 3.9506, saturatedFat: 0.6982, transFat: 0.0052, cholesterol: 0, carbs: 0.8627, sodium: 0.5644, sugar: 0.1129, protein: 2.4349, fiber: 0.4838, potassium: 65.2256, magnesium: 47.73, calcium: 3.7088, iron: 0.7111, zinc: 0.6297, copper: 0.108, selenium: 0.7579, manganese: 0.366, phosphorus: 99.1688, folate: 4.6762, thiamin: 0.022, riboflavin: 0.0123, niacin: 0.4023, vitaminB6: 0.0115, vitaminA: 0.0806, vitaminC: 0.1532, vitaminE: 0.1758, vitaminK1: 0.5886, choline: 5.0794 },
            [u.cup.name]: { servings: 1, servingSize: 0.25, calories: 180.2775, fat: 15.8025, saturatedFat: 2.7929, transFat: 0.0206, cholesterol: 0, carbs: 3.4507, sodium: 2.2575, sugar: 0.4515, protein: 9.7395, fiber: 1.935, potassium: 260.9025, magnesium: 190.92, calcium: 14.835, iron: 2.8445, zinc: 2.5187, copper: 0.4322, selenium: 3.0315, manganese: 1.4641, phosphorus: 396.675, folate: 18.705, thiamin: 0.088, riboflavin: 0.0493, niacin: 1.6093, vitaminB6: 0.0461, vitaminA: 0.3225, vitaminC: 0.6128, vitaminE: 0.7031, vitaminK1: 2.3542, choline: 20.3175 },
        },
    }),

    // USDA FDC 167746, Lemons, raw, without peel. 1 fruit (2-1/8" dia) = 58 g, the NLEA fruit. Folate is DFE. Vitamin K is reported as 0.
    lemon: ingredientFactory('Lemon', {
        products: [{
            brand: 'Whole Foods Market', variant: 'Lemon, 1 Count', size: 1, sizeUnit: u.unit,
            listings: [{ store: stores.wholeFoods, link: 'https://www.amazon.com/dp/B001L1KRNC' }],
            nutrition: {
                [u.unit.name]: { servings: 1, servingSize: 1, calories: 16.82, fat: 0.174, saturatedFat: 0.0226, transFat: 0, cholesterol: 0, carbs: 5.4056, sodium: 1.16, sugar: 1.45, protein: 0.638, fiber: 1.624, potassium: 80.04, magnesium: 4.64, calcium: 15.08, iron: 0.348, zinc: 0.0348, copper: 0.0215, selenium: 0.232, manganese: 0.0174, phosphorus: 9.28, folate: 6.38, thiamin: 0.0232, riboflavin: 0.0116, niacin: 0.058, vitaminB6: 0.0464, vitaminA: 0.58, vitaminC: 30.74, vitaminE: 0.087, vitaminK1: 0, choline: 2.958 },
            },
        }],
    }),

    // USDA FDC 171890, Beverages, coffee, brewed, prepared with tap water, per 100 g. 8 fl oz = 237 g. Folate is DFE.
    brewedCoffee: ingredientFactory('Brewed Coffee', {
        conversions: {
            [u.fluidOunce.name]: { to: u.gram, factor: 29.625 }, // USDA portion: 8 fl oz = 237 g
            [u.gram.name]: { to: u.fluidOunce, factor: 1 / 29.625 },
        },
        nutrition: {
            [u.fluidOunce.name]: { servings: 1, servingSize: 8, calories: 2.37, fat: 0.0474, saturatedFat: 0.00474, transFat: 0, cholesterol: 0, carbs: 0, sodium: 4.74, sugar: 0, protein: 0.2844, fiber: 0, potassium: 116.13, magnesium: 7.11, calcium: 4.74, iron: 0.0237, zinc: 0.0474, copper: 0.00474, selenium: 0, manganese: 0.05451, phosphorus: 7.11, folate: 4.74, thiamin: 0.03318, riboflavin: 0.18012, niacin: 0.45267, vitaminB6: 0.00237, vitaminA: 0, vitaminC: 0, vitaminE: 0.0237, vitaminK1: 0.237, choline: 6.162 },
        },
    }),

    // Generic granulated allulose. No purchased product is recorded. 1 tsp is about 4 g.
    // FDA guidance, October 2020, "The Declaration of Allulose and Calories from Allulose on Nutrition and Supplement Facts Labels": 0.4 kcal/g; exclude allulose from Total Sugars and Added Sugars; include it in Total Carbohydrate.
    alluloseGranulated: ingredientFactory('Allulose (granulated)', {
        conversions: {
            [u.tsp.name]: { to: u.gram, factor: 4 },
        },
        products: [{
            brand: 'Generic', variant: 'Granulated, no product link',
            nutrition: {
                [u.gram.name]: { servings: 1, servingSize: 1, calories: 0.4, fat: 0, saturatedFat: 0, transFat: 0, cholesterol: 0, carbs: 1, sodium: 0, sugar: 0, protein: 0, fiber: 0 },
            },
        }],
    }),

    // USDA FDC 168568, Carrots, baby, raw, per 100 g. Folate is DFE. Vitamin E is not reported.
    babyCarrot: ingredientFactory('Baby Carrots', {
        products: [{
            brand: 'Whole Foods Market', variant: 'Baby Carrots, Cut & Peeled (16 oz)', size: 16, sizeUnit: u.ounce,
            listings: [{ store: stores.wholeFoods, link: 'https://www.amazon.com/dp/B00AR0KKLM' }],
            nutrition: {
                [u.ounce.name]: { servings: 16, servingSize: 1, calories: 9.9223, fat: 0.0369, saturatedFat: 0.0065, transFat: 0, cholesterol: 0, carbs: 2.336, sodium: 22.1126, sugar: 1.3494, protein: 0.1814, fiber: 0.8221, potassium: 67.1884, magnesium: 2.835, calcium: 9.0718, iron: 0.2523, zinc: 0.0482, copper: 0.0283, selenium: 0.2551, manganese: 0.0428, phosphorus: 7.9379, folate: 7.6544, thiamin: 0.0085, riboflavin: 0.0102, niacin: 0.1576, vitaminB6: 0.0298, vitaminA: 195.6117, vitaminC: 0.7371, vitaminK1: 2.6649, choline: 2.1262 },
            },
        }],
    }),

};

// RECIPES
const blueprintSmoothie = withPlan(createRecipe('blueprint-smoothie', 'Blueprint Smoothie', (() => {
        const mixer = e.bulletMixer();
        const knife = e.knife();
        const board = e.cuttingBoard();
        const MACADAMIA_MILK = i.macadamiaNutMilk(420, u.gram);
        const MACADAMIA_NUT  = i.macadamiaNut(0.25, u.cup);
        // Frozen weights from each label serving. Cherries: 3/15 cup × 140 g. Kale: ½ × 85 g / 1⅓ cup. Spinach: ¼ × 85 g / ¾ cup. Berry blend: ½ × 140 g.
        const CHERRY         = i.cherry(28, u.gram);
        const BERRY_BLEND    = i.antiOxidantBerryBlend(70, u.gram);
        const KALE           = i.kale(31.875, u.gram);
        const SPINACH        = i.spinach(85 / 3, u.gram);
        const CELERY         = i.celery(1, u.unit);
        const BANANA         = i.banana(1, u.unit);
        const LEMON          = i.lemonJuice(2, u.tbsp);
        const NIBS           = i.cocoaNibs(1, u.tsp);
        const CHIA           = i.chiaSeed(1, u.tsp);
        const HEMP           = i.hempSeed(1, u.tbsp);
        const VANILLA        = i.vanillaExtract(0.25, u.tsp);
        const FROZEN_PACK    = [BANANA, CHERRY, BERRY_BLEND, KALE, SPINACH, CELERY];
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        s(info(`Use ${formatIngredient(MACADAMIA_MILK)} (1.75–2 cups liquid) so chia does not gel the smoothie into pudding overnight. Batch-blend ×4 or ×5, pour into single-serve jars with about 1 inch of headspace, freeze, and move one jar to the fridge overnight to thaw. Shake and drink, with no daily blending. Or blend fresh from pre-mixed dry ingredients plus loose frozen berries and cherries. Keep ${formatIngredient(MACADAMIA_NUT)}, ${formatIngredient(NIBS)}, ${formatIngredient(CHIA)}, and ${formatIngredient(HEMP)} pre-portioned in a pantry jar.`));
        s(prepOnly(`Slice ${formatIngredient(BANANA)}`, {
            ingredients: [BANANA], equipment: [knife.name, board.name],
        }));
        s(prepOnly(`Weigh frozen ${formatIngredient(KALE)}, ${formatIngredient(SPINACH)}, ${formatIngredient(BERRY_BLEND)}, and ${formatIngredient(CHERRY)}`, {
            ingredients: [KALE, SPINACH, BERRY_BLEND, CHERRY],
        }));
        s(prepOnly(`Pat ${formatIngredient(CELERY)} dry. Use frozen ${formatIngredient(KALE)} and frozen ${formatIngredient(SPINACH)}`, {
            ingredients: [CELERY, KALE, SPINACH],
        }));
        s(prepOnly(`Chop ${formatIngredient(CELERY)} into about ½-inch pieces`, {
            ingredients: [CELERY], equipment: [knife.name, board.name],
        }));
        s(prepOnly(`For batch prep, freeze ${formatIngredient(BANANA)} and ${formatIngredient(CELERY)} loose, and keep ${formatIngredient(CHERRY)}, ${formatIngredient(BERRY_BLEND)}, ${formatIngredient(KALE)}, and ${formatIngredient(SPINACH)} frozen, or blend now and freeze in jars`, {
            ingredients: [BANANA, CHERRY, BERRY_BLEND, KALE, SPINACH, CELERY],
        }));

        s(mixer.add([MACADAMIA_MILK, MACADAMIA_NUT, LEMON, NIBS, CHIA, HEMP, VANILLA]));
        s(mixer.mix());
        s(mixer.add(FROZEN_PACK));
        s(Timer.set(4, 'm', 'Let the frozen fruit sit in the cup (3–5 min)', { equipment: [mixer.name] }));
        s(mixer.mix());

        return steps;
    })(), undefined, 8), { planMinutes: 8, portable: false, prepMinutes: 15, scalable: true });

registerGroup('Breakfast', [
    blueprintSmoothie,
    withPlan(createRecipe('instant-oatmeal-maple-brown-sugar', 'Instant Oatmeal (Maple & Brown Sugar, Lower Sugar)', (() => {
        const bowl   = e.bowl();
        const kettle = e.kettle();
        const OATMEAL = i.instantOatmeal(2, u.unit);
        const WATER   = i.water(8, u.fluidOunce);
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        s(bowl.add([OATMEAL]));
        s(kettle.add([WATER]));
        s(kettle.cook('Boil water', time.minutes(3), 475));
        s(kettle.transfer(bowl, [WATER]));
        s(bowl.mix());
        s(Timer.set(60, 's', 'Let sit', { equipment: [bowl.name] }));

        return steps;
    })()), { planMinutes: 5, portable: false, scalable: true }),
    withPlan(createRecipe('scrambled-eggs', 'Scrambled Eggs (NuWave, Stainless Steel)', (() => {
        const bowl = e.bowl();
        const pan  = e.pan();
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        s(bowl.add([
            i.egg(3, u.unit),
            i.seaSalt(0.125, u.tsp),
            i.blackPepper(0.125, u.tsp),
        ]));
        s(bowl.mix('whisked eggs'));
        const WHISKED = bowl.result;
        const EGG     = i.egg(3, u.unit);

        s(pan.preheat(300, 700));
        s(instruction('Flick a wet finger at the pan to test - the droplet should bead and skitter rather than vanish instantly. If it violently sprays everywhere, the pan is too hot - lower the temperature briefly', { equipment: [pan.name] }));
        const OIL         = i.oliveOil(1.5, u.tsp);
        s(pan.addOil(OIL));
        s(pan.heatUp(OIL));

        s(pan.setTemp(250, 700));
        s(bowl.transfer(pan, [WHISKED]));
        s(Timer.set(18, 's', "Don't touch - let the bottom begin to set", { equipment: [pan.name], ingredients: [WHISKED] }));
        s(instruction(`Gently push the cooked ${formatIngredient(WHISKED)} toward the center with a silicone spatula, tilting the pan so uncooked egg runs into the empty areas`, { equipment: [pan.name], ingredients: [WHISKED, EGG] }));
        s(Timer.set(12, 's', 'Let sit before the next fold', { equipment: [pan.name], ingredients: [WHISKED] }));
        s(instruction(`Fold ${formatIngredient(WHISKED)} again, gently - avoid aggressively stirring against the stainless steel`, { equipment: [pan.name], ingredients: [WHISKED] }));
        s(Timer.set(90, 's', 'Finish cooking, folding every 10-15s, until the eggs still look slightly wet - then turn off the NuWave', { equipment: [pan.name], ingredients: [WHISKED, EGG] }));
        s(instruction('Turn off the NuWave', { equipment: [pan.name] }));
        s(Timer.set(25, 's', 'Let residual heat finish the eggs', { equipment: [pan.name], ingredients: [WHISKED] }));

        return steps;
    })()), { planMinutes: 6, portable: false }),
    withPlan(createRecipe('iced-coffee', 'Iced Coffee', (() => {
        const glass = e.glass();
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        const ICE = i.iceCube(3, u.unit);
        const CREAMER = i.coffeeCreamer(3, u.tbsp);
        const COLD_BREW = i.coldBrewCoffee(8, u.fluidOunce);
        s(glass.add([ICE]));
        s(instruction(`Pour ${formatIngredient(CREAMER)} into the glass until it reaches about ¾ of the way up to the bottom ice cube`, {
            equipment: [glass.name],
            ingredients: [ICE, CREAMER],
        }));
        s(instruction(`Pour ${formatIngredient(COLD_BREW)} into the glass until full`, {
            equipment: [glass.name],
            ingredients: [COLD_BREW],
        }));

        return steps;
    })(), undefined, 2), { planMinutes: 2, portable: true }),
    withPlan(createRecipe('macadamia-vanilla-coffee', 'Macadamia Vanilla Coffee', (() => {
        const glass = e.glass();
        const scale = e.scale();
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);
        // Same serving as before, weighed. Coffee: USDA 8 fl oz = 237 g. Allulose: catalog 1 tsp = 4 g.
        // Vanilla: USDA 1 tsp = 4.2 g, so ¼ tsp = 1.05 g. Milk: ¼ cup of the 240 g / 8 fl oz label serving = 60 g.
        const COFFEE = i.brewedCoffee(237, u.gram);
        const MILK = i.macadamiaNutMilk(60, u.gram);
        const VANILLA = i.vanillaExtract(1.05, u.gram);
        const ALLULOSE = i.alluloseGranulated(4, u.gram);
        s(info('Macadamia Vanilla Coffee, 1 serving. Vegan. Start with brewed black coffee. Weigh each ingredient on the kitchen scale, dissolve the allulose and vanilla in the coffee, then add the macadamia milk. The milk can be warmed or frothed first if you want.'));
        s(instruction('Get out the kitchen scale.', { equipment: [scale.name] }));
        s(instruction(`Put the ${glass.name} on the scale and tare it to zero.`, { equipment: [scale.name, glass.name] }));
        s(glass.add([
            [COFFEE, 'weigh into the glass on the scale, then tare'],
            [ALLULOSE, 'weigh into the glass on the scale, then tare'],
            [VANILLA, 'weigh into the glass on the scale, then tare'],
        ]));
        const dissolve = instruction(`Stir the ${formatIngredient(ALLULOSE)} and ${formatIngredient(VANILLA)} into the coffee until the allulose dissolves and no grains remain on the bottom of the glass`, {
            equipment: [glass.name],
            ingredients: [ALLULOSE, VANILLA, COFFEE],
        });
        s(dissolve);
        const warmMilk = instruction(`Optional: warm or froth ${formatIngredient(MILK)} before adding it. Skip this if you want the milk cold.`, {
            ingredients: [MILK],
        });
        warmMilk.waitFor(dissolve);
        s(warmMilk);
        s(glass.add([[MILK, 'weigh into the glass on the scale']]));
        s(instruction(`Stir ${formatIngredient(MILK)} into the coffee once or twice to combine`, {
            equipment: [glass.name],
            ingredients: [MILK, COFFEE],
        }));
        return steps;
    })()), { planMinutes: 5, portable: true }),

withPlan(createRecipe(
    'shelf-stable-vanilla-chip-chewy-granola-bars',
    'Shelf-Stable Vanilla-Chip Chewy Granola Bars (Makes 10)',
    (() => {
        const bowl         = e.bowl();
        const foodProcessor = e.bulletMixer();
        const pan          = e.pan('8×8-inch pan');
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        const OATS       = i.rolledOats(180, u.gram);
        const PEANUT_BUTTER = i.peanutButter(128, u.gram);
        const DATES      = i.medjoolDate(120, u.gram);
        const ALLULOSE   = i.allulose(15, u.gram);
        const WATER      = i.water(2, u.tbsp);
        const MAPLE      = i.mapleExtract(0.5, u.tsp);
        const PSYLLIUM   = i.psyllium(1, u.tbsp);
        const PSYLLIUM_WATER = i.water(4, u.tbsp);
        const HEMP       = i.hempSeed(2, u.tbsp);
        const VANILLA    = i.vanillaExtract(1, u.tsp);
        const SALT       = i.seaSalt(0.5, u.tsp);
        const VANILLA_POWDER = i.vanillaPowder(0.25, u.tsp);
        const CHOCOLATE  = i.miniDarkChocolateChip(0.25, u.cup);

        const soakStep = Timer.set(7, 'm', `Soak ${formatIngredient(DATES)} in water for 5–10 minutes, then drain`, {
            ingredients: [DATES, WATER],
        });
        s(soakStep);

        s(foodProcessor.add([PSYLLIUM, PSYLLIUM_WATER]));
        const psylliumTimer = Timer.set(2, 'm', `Let ${formatIngredient(PSYLLIUM)} and ${formatIngredient(PSYLLIUM_WATER)} thicken into a gel in the bullet mixer`, {
            equipment: [foodProcessor.name],
            ingredients: [PSYLLIUM, PSYLLIUM_WATER],
        });
        s(psylliumTimer);

        const addStickyBase = foodProcessor.add([
            PEANUT_BUTTER,
            ALLULOSE,
            MAPLE,
            VANILLA,
            SALT,
        ]).waitFor(psylliumTimer);
        s(addStickyBase);
        const addDates = foodProcessor.add([DATES]).waitFor(soakStep);
        s(addDates);
        foodProcessor.mix('sticky date-nut butter paste');
        const DATE_PASTE = foodProcessor.result;
        s(Timer.set(25, 's', 'Pulse on low for 25 seconds into a sticky date-nut butter paste', {
            equipment: [foodProcessor.name],
            ingredients: [PSYLLIUM, PSYLLIUM_WATER, PEANUT_BUTTER, ALLULOSE, MAPLE, VANILLA, SALT, DATES, DATE_PASTE],
        }));
        s(bowl.add([
            OATS,
            HEMP,
        ]));
        s(bowl.mix());
        s(instruction(`Pour ${formatIngredient(DATE_PASTE)} over the oats and mix extremely well`, {
            equipment: [bowl.name],
            ingredients: [DATE_PASTE, OATS, PSYLLIUM, HEMP],
        }));
        s(instruction(`Fold in ${formatIngredient(CHOCOLATE)}`, {
            ingredients: [CHOCOLATE],
        }));
        if (VANILLA_POWDER) {
            s(instruction(`Fold in ${formatIngredient(VANILLA_POWDER)} (optional)`, {
                ingredients: [VANILLA_POWDER],
            }));
        }
        s(instruction('Line an 8×8-inch pan with parchment paper', { equipment: [pan.name] }));
        s(instruction(`Press the mixture down very firmly in the pan so the bars don't crumble`, {
            equipment: [pan.name],
        }));
        s(Timer.set(2, 'h', 'Refrigerate for at least 2 hours', { equipment: [pan.name] }));
        s(instruction('Cut into 10 equal bars'));
        s(useByLabel(14));
        s(info('No baking needed. Since the bars use water, not milk, they stay shelf-stable. If they are soft, chill them longer before cutting.'));

        return steps;
    })(), undefined, 15), { planMinutes: 2, portable: true, prepMinutes: 15, perishableDays: 14 }),
]);

// Moved out of the Dinner array - registers itself under its own 'Cleaning' group
registerRecipe(createRecipe(
    'clean-water-bottle',
    'Clean Water Bottle',
    (() => {
        // Tap water - free and nutritionally zero either way, so an approximate fill
        // amount here doesn't affect any cost/nutrition totals; it just lets each
        // "dump out" step reference the same water that was added.
        const RINSE_1 = i.water(15, u.fluidOunce);
        const RINSE_2 = i.water(15, u.fluidOunce);
        const RINSE_3 = i.water(15, u.fluidOunce);
        const QUARTER_FILL = i.water(2, u.fluidOunce);
        const VINEGAR = i.whiteVinegar(1, u.tsp);
        const BAKING_SODA = i.bakingSoda(0.5, u.tsp);
        return [
            instruction('Make sure the straw is seated in the bottle'),
            instruction('Power wash the top to remove dust'),
            instruction('Add about 15 ounces of water to the bottle', { ingredients: [RINSE_1] }),
            instruction(`Add ${formatIngredient(VINEGAR)}`, {
                ingredients: [VINEGAR],
            }),
            Timer.set(45, 's', 'Shake'),
            instruction(`Dump out ${formatIngredient(RINSE_1)}`, { ingredients: [RINSE_1] }),
            instruction('Clean the straw with a straw pipe cleaner'),
            instruction('Add about 15 ounces of water to the bottle', { ingredients: [RINSE_2] }),
            instruction(`Add ${formatIngredient(BAKING_SODA)}`, {
                ingredients: [BAKING_SODA],
            }),
            Timer.set(45, 's', 'Shake'),
            instruction(`Dump out ${formatIngredient(RINSE_2)}`, { ingredients: [RINSE_2] }),
            instruction('Add about 15 ounces of water to the bottle', { ingredients: [RINSE_3] }),
            Timer.set(20, 's', 'Shake'),
            instruction(`Dump out ${formatIngredient(RINSE_3)}`, { ingredients: [RINSE_3] }),
            instruction('Fill the bottle about ¼ full with water', { ingredients: [QUARTER_FILL] }),
            instruction(`Dump out ${formatIngredient(QUARTER_FILL)}`, { ingredients: [QUARTER_FILL] }),
            instruction('Let the bottle air dry'),
        ];
    })(),
    'Cleaning',
));

registerRecipe(createRecipe(
    'dill-dip',
    'Dill Dip',
    (() => {
        const bowl         = e.bowl();
        const cuttingBoard = e.cuttingBoard();
        const ONION = i.whiteOnion(2, u.tbsp);
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        s(instruction(`Mince ${formatIngredient(ONION)}`, { ingredients: [ONION], equipment: [cuttingBoard.name] }));
        s(bowl.add([
            i.sourCream(1, u.cup),
            i.mayonnaise(1, u.cup),
            i.dillWeed(2, u.tbsp),
            ONION,
            i.parsleyFlakes(2, u.tbsp),
            i.seaSalt(2, u.tsp),
        ]));
        s(bowl.mix());

        return steps;
    })(),
    'Sides',
));

registerRecipe(withPlan(createRecipe(
    'taco-ames-hot-sauce',
    'Taco Ames Hot Sauce',
    (() => {
        const cuttingBoard = e.cuttingBoard();
        const pot          = e.pot();
        const mixer        = e.bulletMixer();
        const colander     = e.colander();
        const jar          = e.bowl('jar');
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        const CHILE_ARBOL  = i.chileDeArbol(6, u.unit);
        const CHILE_PEQUIN = i.chilePequin(3, u.unit);
        const WATER        = i.water(1, u.cup);
        const BELL_PEPPER  = i.redBellPepper(0.5, u.unit);
        const GARLIC       = i.garlicClove(1, u.unit);
        const ONION        = i.whiteOnion(0.25, u.cup);
        const CELERY       = i.celery(2, u.tbsp);
        const CARROT       = i.carrot(2, u.tbsp);

        s(instruction(`Remove stems from ${formatIngredient(CHILE_ARBOL)} and ${formatIngredient(CHILE_PEQUIN)} (keep the veins in for more heat, scrape them out for less)`, {
            equipment: [cuttingBoard.name],
            ingredients: [CHILE_ARBOL, CHILE_PEQUIN],
        }));
        s(pot.add([CHILE_ARBOL, CHILE_PEQUIN, WATER]));
        s(Timer.set(6, 'm', 'Bring to a simmer and cook until the chiles have softened and turned a deep red-brown', { equipment: [pot.name] }));
        s(instruction(`Roughly chop ${formatIngredient(BELL_PEPPER)}, ${formatIngredient(GARLIC)}, ${formatIngredient(ONION)}, ${formatIngredient(CELERY)}, and ${formatIngredient(CARROT)}`, {
            equipment: [cuttingBoard.name],
            ingredients: [BELL_PEPPER, GARLIC, ONION, CELERY, CARROT],
        }));
        s(pot.transfer(mixer, [CHILE_ARBOL, CHILE_PEQUIN, WATER]));
        s(mixer.add([
            BELL_PEPPER,
            GARLIC,
            ONION,
            CELERY,
            CARROT,
            i.cilantro(1, u.tbsp),
            i.cumin(0.5, u.tsp),
            i.chiliPowder(0.5, u.tsp),
            i.seaSalt(0.5, u.tsp),
            i.blackPepper(0.125, u.tsp),
            i.whiteVinegar(0.333, u.cup),
        ]));
        s(mixer.mix('blended hot sauce'));
        const BLENDED = mixer.result;
        s(mixer.transfer(colander, [BLENDED]));
        s(instruction(`Strain ${formatIngredient(BLENDED)} into the jar, pressing with a spoon to push liquid through and leave the pulp and skins behind`, {
            equipment: [colander.name, jar.name],
            ingredients: [BLENDED],
        }));
        s(instruction('Taste and adjust seasoning if needed, then cap and refrigerate'));
        s(useByLabel(14));
        return steps;
    })(),
    'Sauces',
), { planMinutes: 1, portable: true, prepMinutes: 20, perishableDays: 14 }));

registerGroup('Dinner', [
    withPlan(createRecipe('tingly-chili-momofuku-noodles', 'Tingly Chili Momofuku Noodles', (() => {
        const pot     = e.pot();
        const colander = e.colander();
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        const WATER  = i.water(26, u.ounce);
        const NOODLES = i.tinglyChiliMomofukuNoodles(1, u.unit);

        s(pot.add([WATER]));
        s(pot.setTemp(525));
        s(Timer.set(10, 'm', 'Bring water to a boil - start the 4 minute timer once it is boiling, not before', { equipment: [pot.name], ingredients: [WATER] }));
        s(Timer.gate('Is the water boiling?', 1, 'm', { equipment: [pot.name], ingredients: [WATER] }));
        s(pot.add([NOODLES], 'gently separate with tongs'));
        s(pot.cook(`Cook ${formatIngredient(NOODLES)}`, time.minutes(4), 525));
        s(instruction(`Drain ${formatIngredient(NOODLES)}`, {
            equipment: [pot.name, colander.name],
            ingredients: [NOODLES],
        }));

        return steps;
    })()), { planMinutes: 10, portable: false }),
    // Cheddy Mac box: 6 cups water, cook 8–9 minutes, 1/4 cup low-fat milk,
    // optional 2 Tbsp butter, then the cheese packet. Water here is 30 ounces. Butter is 1.5 Tbsp.
    withPlan(createRecipe('goodles-noodles', 'Goodles Cheddy Mac', (() => {
        const pot = e.pot();
        const colander = e.colander();
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        const WATER = i.water(30, u.ounce);
        const GOODLES = i.goodlesCheddyMac(1, u.unit);
        const MILK = i.lowFatMilk(0.25, u.cup);
        const BUTTER = i.unsaltedButter(1.5, u.tbsp);

        s(info(`Cheddy Mac box directions boil the macaroni in 6 cups of water for 8–9 minutes, then stir in ${formatIngredient(MILK)} and the cheese packet. This recipe uses 30 ounces of water. The box lists 2 Tbsp butter as optional for richer flavor, and this recipe uses 1.5 Tbsp. The box does not season the boiling water.`, {
            ingredients: [WATER, MILK, BUTTER],
        }));
        s(pot.add([WATER]));
        const boil = pot.boilWater(575, 32);
        const boilSeconds = (boil.durationSeconds ?? 0) - 30;
        boil.durationSeconds = boilSeconds;
        boil.text = `Bring water to a boil in ${pot.name} (575°) Estimated ~${Math.floor(boilSeconds / 60)} min ${boilSeconds % 60} sec`;
        s(boil);
        s(pot.add([[GOODLES, 'macaroni only; set the cheese packet aside']]));
        s(...pot.cookWithPeriodicStirs('Cook the macaroni, stirring occasionally', time.minutes(9), 3));
        s(instruction(`Drain ${formatIngredient(GOODLES)} in the colander, without rinsing, and return the macaroni to the pot.`, {
            equipment: [pot.name, colander.name],
            ingredients: [GOODLES],
        }));
        s(pot.add([
            MILK,
            BUTTER,
            [GOODLES, 'cheese packet'],
        ]));
        s(pot.stirWithSpatula({ ingredients: [GOODLES, MILK, BUTTER] }));

        return steps;
    })()), { planMinutes: 15, portable: false }),
    withPlan(createRecipe('nuwave-ribeye-steak', 'NuWave Ribeye Steak', (() => {
        const pan = e.pan();
        const board = e.cuttingBoard();
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        const STEAK = i.beefSteak(18, u.ounce);
        STEAK.defaultVariant = 'Boneless Ribeye Steak (fresh, sold by lb)';
        const OIL = i.avocadoOil(1, u.tbsp);
        const BUTTER = i.unsaltedButter(2, u.tbsp);
        const SALT = i.seaSalt(1, u.tsp);
        const PEPPER = i.blackPepper(0.5, u.tsp);
        const GARLIC = i.garlicClove(2, u.unit);
        const ROSEMARY = i.rosemary(1, u.tsp);
        const THYME = i.thyme(1, u.tsp);

        s(info('One 18 oz boneless ribeye, 1 serving. Sear on the NuWave at 1500W, then baste at 700W. Optional garlic, rosemary, and thyme go in with the butter.', {
            ingredients: [STEAK, OIL, BUTTER, SALT, PEPPER],
        }));
        s(instruction(`Pat ${formatIngredient(STEAK)} completely dry and season generously on all sides with ${formatIngredient(SALT)} and ${formatIngredient(PEPPER)}`, {
            ingredients: [STEAK, SALT, PEPPER], equipment: [board.name],
        }));
        s(pan.preheat(450, 1500));
        s(pan.addOil(OIL));
        s(pan.add([[STEAK, 'lay away from you']]));
        s(pan.cook('Sear side 1, untouched', time.minutes(3), 450, 1500));
        s(pan.flip());
        s(pan.cook('Sear side 2', time.minutes(3), 450, 1500));
        s(instruction(`Hold the thick fat edge of ${formatIngredient(STEAK)} against ${pan.name} for about 30 seconds with tongs to render`, {
            ingredients: [STEAK], equipment: [pan.name],
        }));
        s(pan.setTemp(325, 700));
        s(pan.add([
            BUTTER,
            [GARLIC, 'optional'],
            [ROSEMARY, 'optional'],
            [THYME, 'optional'],
        ]));
        s(pan.cook('Baste with the foaming butter', time.minutes(2), 325, 700));
        s(Timer.gate('Is the steak at 125–128°F for medium-rare, or 135–138°F for medium?', 30, 's', { ingredients: [STEAK], equipment: [pan.name] }));
        s(Timer.set(10, 'm', `Rest ${STEAK.name} on a cutting board before slicing against the grain`, { ingredients: [STEAK], equipment: [board.name] }));
        s(instruction(`Slice ${formatIngredient(STEAK)} against the grain`, { ingredients: [STEAK], equipment: [board.name] }));

        return steps;
    })()), { planMinutes: 25, portable: false }),
    createRecipe('breaded-mushrooms', 'Breaded Mushrooms', (() => {
        const pankoPan     = e.pan('panko pan');
        const pankoBowl    = e.bowl('panko bowl');
        const oven         = e.oven();
        const batter       = e.bowl('batter bowl');
        const cuttingBoard = e.cuttingBoard();
        const PANKO        = i.pankoBreadCrumbs(3, u.cup);
        const MUSHROOMS    = i.kingOysterMushroom(4, u.unit);
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        s(oven.preheat(450));
        s(pankoPan.add([PANKO]));
        s(oven.place(pankoPan, 'Toast panko', time.minutes(5), 450));
        const transferToBowl = pankoPan.transfer(pankoBowl, [PANKO]);
        s(transferToBowl);

        s(batter.add([
            i.water(7, u.ounce),
            i.seaSalt(0.5, u.tsp),
            i.garlicPowder(0.5, u.tsp),
            i.cornstarch(2, u.tbsp),
            i.cassavaFlour(0.5, u.cup),
        ]));
        s(batter.mix('batter'));
        s(cuttingBoard.slice(MUSHROOMS));
        s(batter.combine([MUSHROOMS], 'dip, let drain').waitFor(transferToBowl));
        s(...pankoPan.spray(i.avocadoOil(1, u.spray)));
        s(pankoBowl.combine([batter.result], 'coat with panko'));
        pankoBowl.result.rename('Breaded King Oyster Mushroom');
        s(pankoBowl.transfer(pankoPan, [pankoBowl.result]));
        s(...pankoPan.spray(i.avocadoOil(1, u.spray)));
        s(oven.place(pankoPan));
        s(oven.cook('Bake mushrooms (first half)', time.minutes(12), 450));
        s(pankoPan.flip());
        s(oven.cook('Bake mushrooms (second half)', time.minutes(13), 450));
        s(oven.broil('Broil mushrooms', time.minutes(1)));

        return steps;
    })()),

    createRecipe('steakhouse-roasted-vegetables', 'Heart-Healthy "Steakhouse" Roasted Vegetables', (() => {
        const oven      = e.oven();
        const bowl      = e.bowl();
        const CARROTS        = i.carrot(1, u.pound);
        const BELLA_MUSHROOMS = i.babyBellaMushroom(8, u.ounce);
        const YELLOW_ONION    = i.yellowOnion(1, u.unit);
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        const preheat = oven.preheat(450);
        s(preheat);
        s(instruction('Place sheet pan in oven while it preheats', { equipment: ['oven', 'sheet pan'] }));
        s(bowl.add([
            [CARROTS, 'peeled, cut lengthwise or into thick diagonals'],
            [BELLA_MUSHROOMS, 'halved'],
            [YELLOW_ONION, 'cut into 8 wedges'],
            i.oliveOil(1, u.tbsp),
            i.seaSalt(1, u.tsp),
            i.rosemary(2, u.tsp),
            i.thyme(2, u.tsp),
        ]));
        s(bowl.mix());
        const spread = instruction(`Carefully spread ${formatIngredient(CARROTS)}, ${formatIngredient(BELLA_MUSHROOMS)}, and ${formatIngredient(YELLOW_ONION)} onto the hot sheet pan in a single layer, leaving space between pieces`, {
            equipment: [bowl.name, 'sheet pan'],
            ingredients: [CARROTS, BELLA_MUSHROOMS, YELLOW_ONION],
        });
        s(spread);
        const firstRoast = Timer.set(20, 'm', 'Roast - do not move').waitFor(preheat, spread);
        s(firstRoast);
        s(instruction(`Flip ${formatIngredient(CARROTS)}, ${formatIngredient(BELLA_MUSHROOMS)}, and ${formatIngredient(YELLOW_ONION)} on the sheet pan`, { equipment: ['sheet pan'], ingredients: [CARROTS, BELLA_MUSHROOMS, YELLOW_ONION] }).waitFor(firstRoast));
        const finalRoast = Timer.set(17, 'm', 'Roast until carrots are caramelized, mushrooms deeply browned, onions soft with crispy tips', { equipment: ['sheet pan'], ingredients: [CARROTS, BELLA_MUSHROOMS, YELLOW_ONION] }).waitFor(firstRoast);
        s(finalRoast);
        const rest = Timer.set(5, 'm', 'Rest vegetables before serving').waitFor(finalRoast);
        s(rest);
        s(createStep({ type: 'cleanup', text: 'Clean and put away the sheet pan', equipment: ['sheet pan'] }).waitFor(rest));

        return steps;
    })(), undefined, 45),

    createRecipe('pan-seared-chicken-sausage', 'Pan-Seared Chicken Sausage (Sear + Cover to Finish)', (() => {
        const pan = e.pan();
        const SAUSAGES = i.chickenSausage(5, u.unit);
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        s(pan.preheat(350, 700));
        s(pan.add([
            i.avocadoOil(1, u.spray),
            [SAUSAGES, 'add in a single layer'],
        ]));
        s(pan.cook('Sear first side, uncovered - golden crust, no lid', time.minutes(5), 325, 700));
        s(pan.flip());
        s(pan.cook('Sear second side, uncovered - golden crust, no lid', time.minutes(5), 325, 700));
        s(instruction(`Cover the pan with the lid over ${formatIngredient(SAUSAGES)}`, { equipment: [pan.name], ingredients: [SAUSAGES] }));
        s(pan.cook(`Cook with the lid on until the sausages reach ${donenessTemps.chicken} in the center`, time.minutes(6), 325, 700));
        s(Timer.gate('Are the sausages at least {temp} in the center?', 2, 'm', { doneness: 'chicken', ingredients: [SAUSAGES], equipment: [pan.name] }));
        s(instruction('Remove the lid and rest the sausages 5 minutes before serving', { equipment: [pan.name], ingredients: [SAUSAGES] }));
        s(Timer.set(5, 'm', 'Rest before serving', { equipment: [pan.name], ingredients: [SAUSAGES] }));

        return steps;
    })()),

    createRecipe('abbot-pea-protein-spaghetti', 'Abbot Pea Protein Spaghetti', (() => {
        const pot = e.pot();
        const pan = e.pan();
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        s(pan.add([i.avocadoOil(1, u.spray), i.abbotPeaItalianSausage(1, u.bag)]));
        s(pan.cook('Cook sausage', time.minutes(5), 5, 700));
        s(pot.add([i.water(30, u.ounce)]));
        s(pot.cook('Bring water to boil', time.minutes(6), 9));
        s(pot.add([
            i.avocadoOil(1, u.spray),
            [i.lentilSpaghetti(8, u.ounce), 'break into 3 even sections first'],
        ]));
        s(pan.cook('Continue cooking sausage', time.minutes(10), 7, 700));
        s(...pot.cookWithPeriodicStirs('Cook spaghetti', time.minutes(14), 2, 7));
        s(pan.add([i.spaghettiSauce(1, u.bag)]));
        s(pan.cook('Simmer sauce with sausage', time.minutes(5), 7, 700));

        return steps;
    })()),

    withPlan(createRecipe('asian-dense-bean-salad-kit', 'Asian Dense Bean Salad (Kit Version)', (() => {
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);
        const bowl = e.bowl('salad bowl');
        const microwave = e.microwave();

        const EDAMAME = i.edamame(1, u.cup);
        s(bowl.add([i.asianSaladKit(1, u.unit)]));
        s(Timer.set(80, 's', 'Microwave edamame until just thawed', { equipment: [microwave.name], ingredients: [EDAMAME] }));
        s(instruction(`Pat ${formatIngredient(EDAMAME)} dry, then add to bowl`, { ingredients: [EDAMAME, i.blueZonesBasilPestoVeggieBowl(0, u.unit)], equipment: [bowl.name] }));
        s(bowl.add([
            i.chickpeas(1, u.cup),
            i.cannelliniBean(1, u.cup),
        ]));
        s(instruction('Add the included flavor packet and toppings from the kit, toss to combine', { equipment: [bowl.name] }));

        return steps;
    })()), { planMinutes: 10, portable: false, hidden: true }),

    withPlan(createRecipe('asian-dense-bean-salad-original', 'Asian Dense Bean Salad (Original Blueprint Version)', (() => {
        const saladBowl = e.bowl('salad bowl');
        const dressBowl = e.bowl('dressing bowl');
        const ALMONDS   = i.almond(1, u.handful);
        const CARROTS   = i.carrot(1, u.cup);
        CARROTS.defaultBrand = 'CAL ORGANIC';  // this recipe shreds whole carrots itself, not pre-shredded
        const CABBAGE   = i.cabbage(2, u.cup);
        const CHICKPEAS = i.chickpeas(1, u.cup);
        const CANNELLINI = i.cannelliniBean(1, u.cup);
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        s(prep('Soak chickpeas and cannellini beans overnight', { ingredients: [CHICKPEAS, CANNELLINI] }));
        s(prep('Peel and shred carrots', { ingredients: [CARROTS] }));
        s(prep('Shred cabbage (can be done the day before)', { ingredients: [CABBAGE] }));

        s(saladBowl.add([
            [CHICKPEAS,                  'cooked, soaked overnight'],
            [CANNELLINI,                 'cooked, soaked overnight'],
            i.edamame(1, u.cup),
            [CABBAGE,                    'shredded'],
            [CARROTS,                    'shredded'],
            [i.greenOnion(4, u.unit),    'thinly sliced'],
        ]));

        s(dressBowl.add([
            i.whiteMiso(3, u.tbsp),
            i.tamari(2, u.tbsp),
            i.riceVinegar(2, u.tbsp),
            i.sesameSeed(2, u.tbsp),
            i.lime(0.35, u.unit),  // USDA FDC 168156: 1 lime yields 44 g juice, 1 fl oz = 30.8 g, so 1 tbsp juice = 15.4 g = 0.35 lime
            i.oliveOil(1, u.tsp),
            i.manukaHoney(1, u.tsp),
        ]));
        const dressingReady = dressBowl.mix('miso sesame dressing');
        s(dressingReady);

        s(saladBowl.combine([dressBowl.result], 'pour dressing over salad, toss gently to coat').waitFor(dressingReady));
        s(instruction(`Divide into bowls and top with ${formatIngredient(ALMONDS)}`, { ingredients: [ALMONDS] }));
        s(Timer.set(30, 'm', 'Optional: chill before serving'));

        return steps;
    })()), { hidden: true }),

    createRecipe('asian-dense-bean-salad', 'Asian Dense Bean Salad', (() => {
        const saladBowl = e.bowl('salad bowl');
        const CARROTS      = i.carrot(1, u.cup);
        CARROTS.defaultBrand = 'CAL ORGANIC';  // this recipe shreds whole carrots itself, not pre-shredded
        const CABBAGE      = i.cabbage(2, u.cup);
        // whole-can "1.5 cups" that's actually measured out per batch.
        const CHICKPEAS    = i.chickpeas(1.125, u.cup);
        const CANNELLINI   = i.cannelliniBean(1.125, u.cup);
        const EDAMAME      = i.edamame(1, u.cup);
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);
        const microwave = e.microwave();

        s(Timer.set(80, 's', 'If eating right away and edamame is frozen: microwave edamame', { equipment: [microwave.name], ingredients: [EDAMAME] }));
        s(prep('Peel and shred whole carrots', { ingredients: [CARROTS] }));
        s(prep('Shred cabbage (can be done the day before)', { ingredients: [CABBAGE] }));

        const addProduce = saladBowl.add([
            [CARROTS,                 'whole, shredded'],
            [CABBAGE,                 'shredded'],
            [i.greenOnion(2, u.unit), 'chopped'],
            EDAMAME,
        ]);
        addProduce.prep = true;
        s(addProduce);

        s(instruction('Add 1.5 cups chickpeas to salad bowl', { ingredients: [CHICKPEAS, i.blueZonesBasilPestoVeggieBowl(0, u.unit)], equipment: [saladBowl.name] }));
        s(instruction('Add 1.5 cups cannellini beans to salad bowl', { ingredients: [CANNELLINI, i.blueZonesBasilPestoVeggieBowl(0, u.unit)], equipment: [saladBowl.name] }));

        s(saladBowl.add([i.creamySesameDressing(2, u.tbsp)], 'pour dressing over salad, toss gently to coat'));

        return steps;
    })()),

    createRecipe('asian-dense-bean-salad-4x', 'Asian Dense Bean Salad (4x)', (() => {
        const saladBowl = e.bowl('salad bowl');
        const CARROTS      = i.carrot(4, u.cup);
        CARROTS.defaultBrand = 'CAL ORGANIC';  // this recipe shreds whole carrots itself, not pre-shredded
        const CABBAGE      = i.cabbage(8, u.cup);
        const CHICKPEAS    = i.chickpeas(4, u.cup);
        const CANNELLINI   = i.cannelliniBean(4, u.cup);
        const EDAMAME      = i.edamame(4, u.cup);
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);
        const microwave = e.microwave();

        s(Timer.set(80, 's', 'If eating right away and edamame is frozen: microwave edamame', { equipment: [microwave.name], ingredients: [EDAMAME] }));
        s(prep('Peel and shred carrots', { ingredients: [CARROTS] }));
        s(prep('Shred cabbage (can be done the day before)', { ingredients: [CABBAGE] }));
        s(prep('Get out 3 packages of chickpeas and 3 packages of cannellini beans, open the tops', { ingredients: [CHICKPEAS, CANNELLINI] }));
        s(prep('Strain chickpeas, then measure ~1.5 cups into each of the 4 salad bowl tops', { ingredients: [CHICKPEAS, i.blueZonesBasilPestoVeggieBowl(0, u.unit)], equipment: [saladBowl.name] }));
        s(prep('Strain cannellini beans, then measure ~1.5 cups into each of the 4 salad bowl tops', { ingredients: [CANNELLINI, i.blueZonesBasilPestoVeggieBowl(0, u.unit)], equipment: [saladBowl.name] }));

        const addProduce = saladBowl.add([
            [CARROTS,                 'shredded'],
            [CABBAGE,                 'shredded'],
            [i.greenOnion(8, u.unit), 'chopped'],
            CHICKPEAS,
            CANNELLINI,
            EDAMAME,
        ]);
        addProduce.prep = true;
        s(addProduce);

        s(saladBowl.add([i.creamySesameDressing(8, u.tbsp)], 'pour dressing over salad, toss gently to coat'));

        return steps;
    })()),

    createRecipe('nuwave-chicken-thighs', 'Nuwave Chicken Thighs (325°F)', (() => {
        const pan = e.pan();
        const seasoningBowl = e.bowl('seasoning bowl');
        const THIGHS = i.chickenThigh(2, u.unit);
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        s(seasoningBowl.add([
            i.seaSalt(0.5, u.tsp),
            i.blackPepper(0.5, u.tsp),
            i.paprika(0.5, u.tsp),
            i.garlicPowder(0.5, u.tsp),
        ]));
        s(seasoningBowl.mix());
        s(instruction(`Season ${formatIngredient(THIGHS)} on both sides with seasoning mixture`, { ingredients: [THIGHS] }));
        s(pan.preheat(325, 700));
        const OIL = i.avocadoOil(1, u.spray);
        s(...pan.spray(OIL, { heatUp: true }));
        s(pan.add([[THIGHS, 'smooth side down']]));
        s(instruction('Place lid fully on pan', { equipment: [pan.name] }));
        s(pan.cook('Cook first side, covered - do not move', time.minutes(6), 325, 700));
        s(pan.flip());
        s(pan.cook('Cook second side, covered', time.minutes(6), 325, 700));
        s(instruction('Remove lid', { equipment: [pan.name] }));
        s(Timer.gate('Is the thickest thigh at least {temp}?', 2, 'm', { doneness: 'chickenThighs', ingredients: [THIGHS], equipment: [pan.name] }));
        s(Timer.set(5, 'm', `Rest ${THIGHS.name} before eating`, { ingredients: [THIGHS], equipment: [pan.name] }));

        return steps;
    })()),

    createRecipe('fennel-radicchio-citrus-salad', 'Fennel, Radicchio, and Citrus Salad', (() => {
        const board     = e.cuttingBoard();
        const knife     = e.knife();
        const soakBowl  = e.bowl('lemon water bowl');
        const platter   = e.platter();
        const dressBowl = e.bowl('dressing bowl');

        const FENNEL     = i.fennel(2, u.unit);
        const RADICCHIO  = i.radicchio(1, u.unit);
        const ARUGULA    = i.arugula(140, u.gram);
        const ORANGE     = i.orange(1, u.unit);
        const GRAPEFRUIT = i.grapefruit(1, u.unit);

        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        s(prep('Trim fennel stalks and slice bulbs thinly, reserving the fronds', {
            equipment: [board.name, knife.name], ingredients: [FENNEL],
        }));
        s(soakBowl.add([
            [i.water(2, u.cup), 'with a squeeze of lemon juice'],
            FENNEL,
        ], 'to prevent browning'));

        s(prep('Remove core from radicchio and slice thinly', {
            equipment: [board.name, knife.name], ingredients: [RADICCHIO],
        }));

        s(prep('Peel and segment orange and grapefruit', {
            equipment: [board.name, knife.name], ingredients: [ORANGE, GRAPEFRUIT],
        }));

        s(platter.add([RADICCHIO, FENNEL, ORANGE, GRAPEFRUIT, ARUGULA], 'arrange on platter'));

        s(dressBowl.add([
            i.oliveOil(2, u.tbsp),
            i.champagneVinegar(30, u.milliliter),
            i.lemonJuice(30, u.milliliter),
            i.honeyDijonMustard(5, u.gram),
            FENNEL,
        ]));
        const dressingReady = dressBowl.mix('fennel vinaigrette');
        s(dressingReady);

        s(platter.combine([dressBowl.result], 'drizzle dressing over salad').waitFor(dressingReady));
        s(instruction('Season with ¼ teaspoon Sea Salt and ¼ teaspoon Black Pepper, garnish, and serve', {
            ingredients: [i.seaSalt(0.25, u.tsp), i.blackPepper(0.25, u.tsp)], equipment: [platter.name],
        }));

        return steps;
    })()),

    createRecipe('dr-praegers-cauliflower-burger-nuwave', "Dr. Praeger's Crunchy Cauliflower Burger - NuWave", (() => {
        const pan    = e.pan();
        const board  = e.cuttingBoard();
        const knife  = e.knife();
        const BURGER = i.drPraegersCrunchyCauliflowerBurger(2, u.unit);
        const OIL    = i.oliveOil(1, u.spray);
        const ONION  = i.whiteOnion(1, u.unit);
        const BUN    = i.hamburgerBun(2, u.unit);
        const MUSTARD = i.mustard(1, u.tbsp);
        const PICKLE = i.pickle(2, u.unit);
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        s(pan.preheat(320, 700));
        s(...pan.spray(OIL, { heatUp: true }));
        s(pan.add([[BURGER, 'both frozen, straight from the freezer']]));
        const firstCook  = pan.cook('Cook first side - both burgers at once', time.minutes(5), 320, 700);
        s(firstCook);
        s(pan.flip());
        const secondCook = pan.cook('Cook second side - both burgers at once', time.minutes(5), 320, 700);
        s(secondCook);
        // Unlock the onion slicing the moment the second side's cook timer starts, but
        // don't wait for it to finish - the cutter can prep while the burgers cook.
        const sliceOnion = prep(`While the second side cooks, slice ${formatIngredient(ONION)}`, {
            equipment: [board.name, knife.name], ingredients: [ONION],
        });
        s(sliceOnion.startWhen(secondCook));

        // Burgers are done - toast the buns (cut side down) on the still-hot pan.
        s(instruction(`Place ${formatIngredient(BUN)} cut-side down on the pan`, {
            equipment: [pan.name], ingredients: [BUN],
        }));
        s(pan.cook('Toast buns cut-side down until golden and crisp', time.minutes(1), 320, 700));

        s(instruction(`Assemble burger on ${formatIngredient(BUN)} with ${formatIngredient(MUSTARD)}, ${formatIngredient(ONION)}, ${formatIngredient(PICKLE)}, and ${formatIngredient(BURGER)}`, {
            ingredients: [BUN, MUSTARD, ONION, PICKLE, BURGER],
        }));

        return steps;
    })(), 'Dinner', 18),

    withPlan(createRecipe('quinoa-falafel', 'Quinoa Falafel', (() => {
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);
        const bowl      = e.bowl('mixing bowl');
        const pasteBowl = e.bowl('small bowl');
        const colander  = e.colander();
        const pot       = e.pot();
        const oven      = e.oven();

        const QUINOA = i.quinoa(1, u.cup);
        const BEANS  = i.blackBean(1.5, u.cup);
        const GARLIC = i.garlicClove(3, u.unit);

        s(info('Makes 24 patties. Keeps 3-4 days in the fridge, or 1 month in the freezer'));
        s(prep('Rinse 1 cup dry quinoa in a fine-mesh strainer under cold water', { equipment: [pot.name], ingredients: [QUINOA, i.water(1, u.cup)] }));
        s(prep('Add the rinsed quinoa and 2 cups water to a small pot, cover, and set over high heat', { equipment: [pot.name], ingredients: [QUINOA, i.water(2, u.cup)] }));
        s(timerStep('Bring quinoa and water to a boil on the induction stovetop (set to 475°)', time.minutes(3), { prep: true, equipment: [pot.name], ingredients: [QUINOA, i.water(2, u.cup)] }));
        s(timerStep('Simmer quinoa, covered, on the induction stovetop (set to 215°)', time.minutes(15), { prep: true, equipment: [pot.name], ingredients: [QUINOA, i.water(2, u.cup)] }));
        const quinoaCooled = timerStep('Fluff the quinoa and let it cool completely before using', time.minutes(15), { prep: true, equipment: [pot.name], ingredients: [QUINOA] });
        s(quinoaCooled);
        s(colander.add([BEANS]));
        s(instruction(`Strain ${formatIngredient(BEANS)} and mash them`, { ingredients: [BEANS], equipment: [colander.name] }));

        s(pasteBowl.add([
            [i.water(4.5, u.tsp), ''],
            [i.psyllium(1.5, u.tsp), ''],
        ]));
        s(pasteBowl.stirWithSpatula({ text: 'Stir the small bowl with a rubber spatula into a smooth paste', ingredients: pasteBowl.getContents() }));
        s(bowl.add([
            [QUINOA,       'cooked and cooled'],
            [BEANS,        'mashed'],
            [GARLIC,       'minced'],
            [i.seaSalt(0.5, u.tsp), ''],
            [i.cumin(1, u.tsp), ''],
            [i.coriander(0.5, u.tsp), ''],
        ]).waitFor(quinoaCooled));
        s(bowl.stirWithSpatula({ text: 'Stir the mixing bowl with a rubber spatula into a textured dough', ingredients: bowl.getContents() }).waitFor(quinoaCooled));
            s(instruction(`Fold the ${formatIngredient(i.psyllium(1.5, u.tsp))} paste into the dough until evenly combined`, {
            equipment: [bowl.name, pasteBowl.name],
            ingredients: [i.psyllium(1.5, u.tsp)],
        }));

        s(instruction('Scoop 1.5 tbsp portions and press into discs about 1.5 in across and ½ in thick', {
            equipment: [bowl.name],
        }));

        s(instruction(`Line a sheet pan with parchment, place the discs, and spray lightly with ${formatIngredient(i.oliveOil(1, u.spray))}`, {
            equipment: [oven.name, 'sheet pan'],
            ingredients: [i.oliveOil(1, u.spray)],
        }));

        s(oven.preheat(375));
        s(oven.cook('Bake until golden and set', time.minutes(15), 375));
        s(instruction('Flip the patties', { equipment: [oven.name] }));
        s(oven.cook('Bake until edges are golden', time.minutes(10), 375));
        s(Timer.gate('Are the edges golden?', 2, 'm', { equipment: [oven.name] }));
        s(useByLabel(4, { freezerMonths: 1 }));

        return steps;
    })()), { planMinutes: 20, portable: false, prepMinutes: 25, perishableDays: 4 }),

    withPlan(createRecipe(
        'blue-zones-basil-pesto-veggie-bowl',
        'Blue Zones Kitchen Basil Pesto Veggie Bowl',
        (() => {
            const microwave = e.microwave();
            const BOWL = i.blueZonesBasilPestoVeggieBowl(1, u.unit);
            /** @type {Step[]} */
            const steps = [];
            /** @param {...Step} newSteps */
            const s = (...newSteps) => steps.push(...newSteps);

            s(instruction(`Peel back the film and microwave ${formatIngredient(BOWL)} without it`, {
                equipment: [microwave.name, 'bowl'],
                ingredients: [BOWL],
            }));
            s(Timer.set(3, 'm', 'Microwave on high', { equipment: [microwave.name], ingredients: [BOWL] }));
            s(e.bowl().stirWithSpatula({ equipment: [microwave.name], ingredients: [BOWL] }));
            s(Timer.set(30, 's', 'Microwave until steaming hot all the way through', { equipment: [microwave.name], ingredients: [BOWL] }));
            s(Timer.set(120, 's', 'Let rest, then enjoy straight from the bowl', { equipment: ['bowl'], ingredients: [BOWL] }));

            return steps;
        })(),
    ), { planMinutes: 7, portable: false }),

    createRecipe('nuwave-pork-shoulder', 'Pork Shoulder (NuWave, 2 lb)', (() => {
        const pan = e.pan();
        const PORK = i.porkShoulder(2, u.pound);
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        s(info(`For a 2 lb pork shoulder. Set the NuWave to 375°F, brown the pork uncovered, then cook it covered at 225°F for 2–3 hours until it hits ${donenessTemps.porkShoulder} inside.`));

        s(pan.setTemp(375, 700));
        s(pan.addOil(i.avocadoOil(1, u.spray), 'a little oil for browning'));
        s(pan.add([[PORK, 'brown uncovered, 3–5 minutes per side']]));
        s(pan.cook('Brown first side, uncovered', time.minutes(5), 375, 700));
        s(pan.flip());
        s(pan.cook('Brown second side, uncovered', time.minutes(5), 375, 700));

        s(pan.add([
            [i.water(1.5, u.cup), 'or broth, a third to halfway up the meat'],
            [i.blackPepper(1, u.tsp), 'only if using water'],
            [i.garlicPowder(1, u.tsp), 'only if using water'],
            [i.onionPowder(1, u.tsp), 'only if using water'],
            [i.paprika(1, u.tsp), 'optional'],
        ], 'season the liquid - no extra salt, the pork is already salted'));

        s(instruction('Bring to a gentle simmer, put the lid on', { equipment: [pan.name] }));
        s(pan.setTemp(225, 700));
        s(instruction('If you need to keep a few slow bubbles going, go up toward 275°F', { equipment: [pan.name] }));
        s(pan.cook('Cook covered', time.minutes(90), 225, 700));
        s(Timer.gate('Has it cooked at least 1.5 hours?', 30, 'm', { equipment: [pan.name], ingredients: [PORK] }));
        s(instruction(`Turn ${formatIngredient(PORK)} and add ${formatIngredient(i.water(1, u.cup))} if it gets low`, { equipment: [pan.name], ingredients: [PORK, i.water(1, u.cup)] }));
        s(pan.cook('Cook covered, second half', time.minutes(60), 225, 700));
        s(Timer.gate('Can a fork twist easily in the meat?', 15, 'm', { equipment: [pan.name], ingredients: [PORK] }));
        s(instruction(`Check the center temperature - it should read ${donenessTemps.porkShoulder}. Add 1 cup of water if it gets low`, {
            equipment: [pan.name], ingredients: [PORK, i.water(1, u.cup)],
        }));
        s(Timer.gate('Is the pork at {temp} in the center?', 15, 'm', { doneness: 'porkShoulder', equipment: [pan.name], ingredients: [PORK] }));
        s(Timer.set(10, 'm', 'Rest before serving', { equipment: [pan.name], ingredients: [PORK] }));

        return steps;
    })()),

    withPlan(createRecipe(
        'cranberry-sauce-serves-24',
        'Cranberry Sauce (Serves 24, about 9 cups)',
        (() => {
            const pot = e.pot('6-quart pot');
            /** @type {Step[]} */
            const steps = [];
            /** @param {...Step} newSteps */
            const s = (...newSteps) => steps.push(...newSteps);

            const CRANBERRIES = i.cranberry(4, u.bag);
            const SUGAR       = i.sugar(4, u.cup);
            const ORANGE_JUICE = i.orangeJuice(2, u.cup);
            const WATER        = i.water(2, u.cup);
            const ZEST        = i.orangeZest(2, u.unit);
            const SALT        = i.seaSalt(0.125, u.tsp);

            s(info('Makes about 9 cups, enough for 24 people. It thickens as it sits, and keeps about 10 days in the fridge.'));
            s(pot.add([
                [CRANBERRIES, '4 bags (12 oz each)'],
                [SUGAR, '4 cups'],
                [ORANGE_JUICE, 'or water if you do not have juice'],
                [WATER, '2 cups'],
                [ZEST, 'zest of 2 oranges'],
                [SALT, 'a pinch'],
            ], 'simmer everything in a big pot'));
            s(instruction('Set the NuWave induction to 215°F and bring everything to a gentle simmer', { equipment: [pot.name], ingredients: [CRANBERRIES, SUGAR, ORANGE_JUICE, WATER, ZEST, SALT] }));
            s(Timer.set(2, 'm', 'Reach a gentle simmer at 215°F', { equipment: [pot.name], ingredients: [CRANBERRIES, SUGAR, ORANGE_JUICE, WATER, ZEST, SALT] }));
            s(Timer.gate('Is the mixture simmering gently (215°F on the NuWave)?', 5, 'm', { equipment: [pot.name], ingredients: [CRANBERRIES, SUGAR, ORANGE_JUICE, WATER, ZEST, SALT] }));
            s(Timer.set(15, 'm', 'Simmer at 215°F until the berries pop - start checking at 10 minutes', { equipment: [pot.name], ingredients: [CRANBERRIES, SUGAR, ORANGE_JUICE, WATER, ZEST, SALT] }));
            s(Timer.gate('Have the berries popped?', 3, 'm', { equipment: [pot.name], ingredients: [CRANBERRIES, SUGAR, ORANGE_JUICE, WATER, ZEST, SALT] }));
            s(Timer.set(30, 'm', 'Let cool until lukewarm or room temperature (about 30 minutes)', { equipment: [pot.name], ingredients: [CRANBERRIES, SUGAR, ORANGE_JUICE, WATER, ZEST, SALT] }));
            s(instruction('Portion into containers'));
            s(useByLabel(10));

            return steps;
        })(),
    ), { planMinutes: 15, portable: false, prepMinutes: 30, perishableDays: 10 }),

    createRecipe('spaghetti-nuwave-pan', 'Spaghetti on a NuWave Pan', (() => {
        const pan      = e.pan();
        const colander = e.colander();
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        const WATER     = i.water(40, u.ounce);
        const SALT      = i.seaSalt(0.5, u.tsp);
        const SPAGHETTI = i.spaghetti(8, u.ounce);
        const OIL       = i.oliveOil(1, u.tbsp);
        const GARLIC    = i.garlicClove(2, u.unit);
        const SAUCE     = i.spaghettiSauce(1.5, u.cup);
        const PEPPER    = i.blackPepper(0.25, u.tsp);
        const CHEESE    = i.romanoParmigiano(0, u.none);
        const BASIL     = i.freshBasil(2, u.tbsp);

        s(info('Serves 2. Boil the spaghetti in 40 oz of water on the NuWave pan, drain it, then toss it with a quick garlic marinara made in the same pan.'));
        s(info('Wattage: 1500W at 575°F for the 10-minute boil-up and the 13-minute pasta cook; the sauce finishes at 300°F and 700W, the default Nicholas uses on the NuWave.'));

        // Start: water, lid on, 575°F - before any pasta steps.
        s(pan.add([WATER], 'fill the NuWave pan with 40 oz water'));
        s(instruction('Place lid fully on pan', { equipment: [pan.name] }));
        s(pan.setTemp(575, 1500));
        s(instruction('Bring the water to a boil at 575°F with the lid on', { equipment: [pan.name], ingredients: [WATER] }));
        s(Timer.set(10, 'm', 'Bring the water to a boil with the lid on', { equipment: [pan.name], ingredients: [WATER] }));

        s(instruction('Remove the lid', { equipment: [pan.name] }));
        s(pan.add([SALT, [SPAGHETTI, 'break in half if needed so it lies flat in the pan']], 'gently separate with tongs'));
        s(...pan.cookWithPeriodicStirs('Cook the spaghetti, stirring with tongs every minute or so so it does not stick', time.minutes(13), 4, 575, 1500, e.tongs()));
        s(Timer.gate('Is the spaghetti al dente?', 1, 'm', { equipment: [pan.name], ingredients: [SPAGHETTI] }));
        s(instruction(`Drain ${formatIngredient(SPAGHETTI)} in the colander, reserving about 1/4 cup of the pasta water, and set the spaghetti aside`, {
            equipment: [pan.name, colander.name],
            ingredients: [SPAGHETTI, WATER],
        }));

        s(pan.addOil(OIL, 'pour out any water left in the pan first'));
        s(pan.setTemp(300, 700));
        s(pan.cook('Warm the olive oil', time.seconds(30), 300, 700));
        s(pan.add([[GARLIC, 'minced']]));
        s(pan.cook('Sauté the garlic until fragrant, about 30-60 seconds - do not let it brown', time.seconds(45), 300, 700));
        s(pan.add([SAUCE, PEPPER, [CHEESE, 'cheese, amount unspecified / to taste'], [i.oliveOil(1, u.tsp), 'a few splashes, right after the sauce and cheese']]));
        s(pan.cook('Simmer the sauce', time.minutes(3), 300, 700));
        s(pan.add([[SPAGHETTI, 'drained']]));
        s(instruction(`Toss ${formatIngredient(SPAGHETTI)} in the sauce until coated, adding a splash of the reserved pasta water if it looks dry`, {
            equipment: [pan.name],
            ingredients: [SPAGHETTI, SAUCE, WATER],
        }));
        s(instruction('Turn off the NuWave', { equipment: [pan.name] }));
        s(pan.add([[BASIL, 'torn, optional']]));
        s(instruction(`Toss with ${formatIngredient(BASIL)}, then serve`, {
            equipment: [pan.name],
            ingredients: [BASIL],
        }));

        return steps;
    })(), undefined, 30),
]);

/** @param {string} flavor */
function longevityDrink(flavor) {
    const mix = i.longevityMix(1, u.unit);
    mix.defaultVariant = flavor;
    const creatine = i.creatine(1, u.unit);
    return [
        instruction(`Add 1 scoop Blueprint Longevity Mix (${flavor}) to 9 fl oz of water`, { equipment: ['glass'], ingredients: [mix, i.water(9, u.fluidOunce), i.orange(1, u.unit)] }),
        instruction('Add 1 scoop Blueprint Collagen Peptides', { ingredients: [i.collagenPowder(1, u.unit)] }),
        instruction('Add 1 scoop (5g) Blueprint Creatine Monohydrate', { equipment: ['glass'], ingredients: [creatine] }),
        instruction('Mix the glass with the handheld electric mixer until the creatine dissolves', {
            equipment: ['glass', 'handheld electric mixer'],
        }),
        randomStep(instruction('Charge the handheld electric mixer', { equipment: ['handheld electric mixer'] }), 10),
    ];
}

/** @param {boolean} [withShrooms] */
function nuttyPudding(withShrooms) {
    const steps = [
        instruction('Have 1 scoop Blueprint longevity protein on hand', { ingredients: [i.longevityProtein(1, u.unit)] }),
        instruction('Have 1 scoop Blueprint blueberry nut mix on hand', { ingredients: [i.blueberryNutMix(1, u.unit)] }),
        instruction('Take 2 shots of Blueprint olive oil', { ingredients: [i.oliveOil(2, u.shot)] }),
    ];
    if (withShrooms) steps.push(instruction('Have 1 scoop Blueprint Super Shrooms on hand', { ingredients: [i.superShrooms(1, u.unit)] }));
    return steps;
}

registerGroup('Blueprint', [
    withPlan(createRecipe('protein-nutmix-oliveoil', 'Blueprint (Nutty Pudding) - Protein, Nut Mix & Olive Oil', nuttyPudding()), { planMinutes: 5 }),
    withPlan(createRecipe('protein-nutmix-oliveoil-super-shrooms', 'Blueprint (Nutty Pudding) - Protein, Nut Mix, Olive Oil & Super Shrooms', nuttyPudding(true)), { planMinutes: 5 }),
    withPlan(createRecipe('blueprint-longevity-drink', 'Morning Blueprint Vitamin Mix', longevityDrink('Blood Orange')), { planMinutes: 3 }),
    withPlan(createRecipe('blueprint-longevity-drink-raspberry', 'Blueprint Longevity Drink (Raspberry Longevity Mix)', longevityDrink('Raspberry')), { planMinutes: 3 }),
    withPlan(createRecipe('super-veggie', 'Super Veggie', (() => {
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);
        const LENTILS = i.blackLentils(45, u.gram);
        const BROCCOLI = i.broccoli(250, u.gram);
        const CAULIFLOWER = i.cauliflower(150, u.gram);
        const MUSHROOMS = i.shiitakeMushroom(50, u.gram);
        const GARLIC = i.garlicClove(1, u.unit);
        const GINGER = i.gingerRoot(3, u.gram);
        const LIME = i.lime(1, u.unit);
        const CUMIN = i.cumin(1, u.tbsp);
        const VINEGAR = i.appleCiderVinegar(1, u.tbsp);
        const HEMP = i.hempSeed(1, u.tbsp);
        const OIL = i.oliveOil(1, u.tbsp);
        const pan = e.pan();
        const lentilPot = e.pot('lentil pot');
        const colander = e.colander();
        const spatula = e.rubberSpatula();
        const scale = e.scale();
        const lentilBowl = e.bowl('lentil bowl');
        s(info('Bryan Johnson Super Veggie, 1 serving. https://blueprint.bryanjohnson.com/blogs/news/how-to-make-my-anti-aging-lunch-live-to-120. 45 g dry black lentils (~150 g cooked). Shiitake or maitake; nutrition uses shiitake. Thaw the frozen vegetables in the NuWave pan. Do not boil, steam, or brown them.'));
        s(info('For this pan, Nicholas uses 1500W set to 225°F. There is one NuWave induction cooktop, and it is used for the vegetable pan. Start the black lentils first on the stove and simmer them 18-20 min. About 8 minutes after the lentils start, weigh the frozen vegetables straight into the cold pan on the scale, then set the NuWave to 225°F at 1500W and thaw them so the lentils and vegetables finish together. Do not preheat the pan to 275°F. While the vegetables thaw, grate the ginger into the lentils and stir in the hemp seeds in a bowl. Keep the Hemp Seed unheated.'));
        const weighLentils = prepOnly(`Weigh dry ${formatIngredient(LENTILS)} before cooking`, { ingredients: [LENTILS] });
        weighLentils.component = 'lentils';
        s(weighLentils);
        s(instruction(`Weigh ${formatIngredient(GINGER)} and ${formatIngredient(GARLIC)}`, { ingredients: [GINGER, GARLIC] }));
        s(instruction(`Mince ${formatIngredient(GARLIC)}`, { ingredients: [GARLIC] }));
        const lentilPotStep = instruction(`Put ${formatIngredient(LENTILS)} in the lentil pot and cover them with water`, { equipment: [lentilPot.name], ingredients: [LENTILS] });
        const lentilLid = instruction("Place the lid on the lentil pot, slid slightly to one side so there's a small gap for steam to escape.", { equipment: [lentilPot.name] });
        const lentilSimmerStart = instruction(`Set the lentil pot on the stove, not the NuWave, and bring ${formatIngredient(LENTILS)} to a simmer. The NuWave stays free for the vegetable pan.`, { equipment: [lentilPot.name], ingredients: [LENTILS] });
        const lentilSimmer = Timer.set(20, 'm', 'Simmer the lentils on the stove until al dente, 18-20 min', { equipment: [lentilPot.name], ingredients: [LENTILS] });
        const panDelay = Timer.set(8, 'm', 'Wait 8 minutes after the lentils start simmering. Leave the lentil timer running, then weigh the frozen vegetables into the pan.');
        panDelay.startWhen(lentilSimmer);
        for (const step of [lentilPotStep, lentilLid, lentilSimmerStart, lentilSimmer, panDelay]) step.component = 'lentils';
        s(lentilPotStep, lentilLid, lentilSimmerStart, lentilSimmer, panDelay);
        const getScale = instruction('Get out the kitchen scale.', { equipment: [scale.name] });
        getScale.waitFor(panDelay);
        s(getScale);
        s(instruction(`Put the cold, empty ${pan.name} on the scale and tare it to zero.`, { equipment: [scale.name, pan.name] }));
        s(instruction(`Add ${formatIngredient(BROCCOLI)} frozen to the pan, then tare the scale.`, { equipment: [scale.name, pan.name], ingredients: [BROCCOLI] }));
        s(instruction(`Add ${formatIngredient(CAULIFLOWER)} frozen to the pan, then tare the scale.`, { equipment: [scale.name, pan.name], ingredients: [CAULIFLOWER] }));
        s(instruction(`Add ${formatIngredient(MUSHROOMS)} frozen to the pan.`, { equipment: [scale.name, pan.name], ingredients: [MUSHROOMS] }));
        const panToNuwave = pan.setTemp(225, 1500);
        panToNuwave.text = `Put the lid on the ${pan.name}, move the pan to the NuWave, and set it to 225°F at 1500W.`;
        s(panToNuwave);
        const thawSteps = pan.cookWithPeriodicStirs(
            'Thaw covered until nothing is icy in the middle, 8-12 min, stirring halfway. Check the broccoli stems',
            time.minutes(12),
            2,
            225,
            1500,
            spatula,
        );
        s(...thawSteps);
        const thawTimer = thawSteps[0];
        const drainLentils = instruction(`While the vegetables thaw, drain ${formatIngredient(LENTILS)} in a colander and rinse under a cold tap, then put them in the lentil bowl`, { equipment: [lentilPot.name, colander.name, lentilBowl.name], ingredients: [LENTILS] });
        drainLentils.waitFor(lentilSimmer);
        drainLentils.startWhen(thawTimer);
        drainLentils.component = 'lentils';
        s(drainLentils);
        const gingerIntoLentils = instruction(`While the vegetables thaw, grate ${formatIngredient(GINGER)} into the drained ${formatIngredient(LENTILS)} and stir in ${formatIngredient(HEMP)} in the lentil bowl. Keep the Hemp Seed unheated.`, { equipment: [lentilBowl.name], ingredients: [GINGER, LENTILS, HEMP] });
        gingerIntoLentils.waitFor(drainLentils);
        gingerIntoLentils.startWhen(thawTimer);
        gingerIntoLentils.preparedWhen = { lentils: `While the vegetables thaw, grate ${formatIngredient(GINGER)} into your already-cooked lentils (about 150 g cooked) and stir in ${formatIngredient(HEMP)} in the lentil bowl. Keep the Hemp Seed unheated.` };
        s(gingerIntoLentils);
        s(Timer.gate('Is nothing icy in the middle? Check the broccoli stems.', 2, 'm', { equipment: [pan.name], ingredients: [BROCCOLI, CAULIFLOWER, MUSHROOMS] }));
        s(instruction('Uncover the pan. Do not drain the vegetables; keep any liquid in the pan.', { equipment: [pan.name] }));
        s(pan.add([GARLIC, CUMIN], 'stir into the thawed vegetables'));
        s(pan.cook('Keep the same NuWave setting and warm the garlic and cumin, 1-2 min', time.minutes(2), 225, 1500));
        s(instruction('Turn off the NuWave and take the pan off the heat', { equipment: [pan.name] }));
        const addLentils = instruction(`Add the ${formatIngredient(LENTILS)}, ${formatIngredient(GINGER)}, and ${formatIngredient(HEMP)} mixture to the pan`, { equipment: [pan.name, lentilBowl.name], ingredients: [LENTILS, GINGER, HEMP] });
        addLentils.waitFor(gingerIntoLentils);
        addLentils.preparedWhen = { lentils: 'Add your already-cooked lentils with the ginger and hemp seeds (about 150 g cooked) to the pan' };
        s(addLentils);
        s(instruction(`Off the heat, finish with ${formatIngredient(LIME)}, ${formatIngredient(VINEGAR)}, and ${formatIngredient(OIL)}`, {
            equipment: [pan.name],
            ingredients: [LIME, VINEGAR, OIL],
        }));
        return steps;
    })()), { planMinutes: 40, portable: false, preparedComponents: [{ id: 'lentils', label: 'lentils', ingredientName: 'Black Lentils' }] }),
]);

/**
 * Exact induction black-lentil steps for one allowed batch scale.
 * The 1× batch stays at 15 fl oz water and 21 min. The 3× batch uses 18 fl oz water and 21 min.
 * Dry lentils are 45 g per serving: 45 g at 1× and 135 g at 3×.
 * @param {1 | 3} scale
 * @returns {Step[]}
 */
function blackLentilsInductionSteps(scale) {
    /** @type {Step[]} */
    const steps = [];
    /** @param {...Step} newSteps */
    const s = (...newSteps) => steps.push(...newSteps);
    const batch = scale === 3
        ? {
            lentils: 135,
            water: 18,
            cookMinutes: 21,
            heat: 215,
            yieldNote: '135g dry lentils → about 289g cooked (~96g per portion), scaled from the measured 195g → 418g yield. Keeps in the fridge for 3 days.',
            portion: 'Portion cooked lentils into thirds (~96g each) into three stainless steel containers',
        }
        : {
            lentils: 45,
            water: 15,
            cookMinutes: 21,
            heat: 215,
            yieldNote: '45g dry lentils → about 114g cooked, scaled from the measured 65g → 165g yield. Keeps in the fridge for 3 days.',
            portion: 'Portion the cooked lentils (about 114g) into a stainless steel container',
        };
    const LENTILS = i.blackLentils(batch.lentils, u.gram);
    const WATER = i.water(batch.water, u.fluidOunce);
    const pot = e.pot();
    const colander = e.colander();
    s(info(batch.yieldNote));
    s(prepOnly(`Weigh dry ${formatIngredient(LENTILS)} before cooking`, { ingredients: [LENTILS] }));
    s(pot.add([LENTILS, WATER]));
    s(instruction("Place the lid on the pot, slid slightly to one side so there's a small gap (about a finger's width) at the edge for steam to escape.", { equipment: [pot.name] }));
    s(instruction(`Set induction stovetop to ${batch.heat}°`, { equipment: [pot.name] }));
    const cookTimer = Timer.set(batch.cookMinutes, 'm', 'Cook lentils', { equipment: [pot.name], ingredients: [LENTILS, WATER] });
    s(cookTimer);
    const strainStep = instruction(`Strain ${formatIngredient(LENTILS)} through a colander`, { equipment: [pot.name, colander.name], ingredients: [LENTILS] });
    Object.assign(WATER, { estimate: true, checkAfter: strainStep });
    Object.assign(cookTimer, { estimate: true, checkAfter: strainStep });
    s(strainStep);
    s(Timer.set(15, 'm', 'Let lentils cool before portioning', { ingredients: [LENTILS] }));
    const portionStep = instruction(batch.portion, { ingredients: [LENTILS] });
    s(portionStep);
    const portionCoolStep = Timer.set(10, 'm', 'Let portioned lentils cool before refrigerating', { ingredients: [LENTILS] }).waitFor(portionStep);
    s(portionCoolStep);
    s(useByLabel(3).waitFor(portionStep, portionCoolStep));
    s(instruction('Rinse pot and wipe dry with a paper towel (Otherwise Pot Stains)', { equipment: [pot.name] }));
    return steps;
}

const blackLentilsInduction = withPlan(
    createRecipe('ing-black-lentils-induction', 'Black Lentils (Induction Stovetop)', blackLentilsInductionSteps(1)),
    {
        planMinutes: 3,
        portable: true,
        prepMinutes: 24,
        perishableDays: 3,
        sortOrder: 0,
        scalable: true,
        allowedScales: [1, 3],
        defaultScale: 3,
        stepsByScale: {
            1: createRecipe('ing-black-lentils-induction', 'Black Lentils (Induction Stovetop)', blackLentilsInductionSteps(1)).steps,
            3: createRecipe('ing-black-lentils-induction', 'Black Lentils (Induction Stovetop)', blackLentilsInductionSteps(3)).steps,
        },
    },
);

registerGroup('Lentils', [
    blackLentilsInduction,
    withPlan(createRecipe('ing-black-lentils-induction-130g', 'Black Lentils (90g ×2) (Induction Stovetop)', (() => {
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);
        const LENTILS = i.blackLentils(90, u.gram);
        const WATER = i.water(24, u.fluidOunce);
        const pot = e.pot();
        const colander = e.colander();
        s(info('90g dry lentils → about 228g cooked. Keeps in the fridge for 3 days.'));
        s(info('Tip: you can cook 3 days worth in one batch instead.', { linkRecipeId: 'ing-black-lentils-induction' }));
        s(prepOnly(`Weigh dry ${formatIngredient(LENTILS)} before cooking`, { ingredients: [LENTILS] }));
        s(pot.add([LENTILS, WATER]));
        s(instruction("Place the lid on the pot, slid slightly to one side so there's a small gap (about a finger's width) at the edge for steam to escape.", { equipment: [pot.name] }));
        s(instruction('Set induction stovetop to 215°', { equipment: [pot.name] }));
        const cookTimer = Timer.set(24, 'm', 'Cook lentils', { equipment: [pot.name], ingredients: [LENTILS, WATER] });
        s(cookTimer);
        const strainStep = instruction(`Strain ${formatIngredient(LENTILS)} through a colander`, { equipment: [pot.name, colander.name], ingredients: [LENTILS] });
        Object.assign(WATER, { estimate: true, checkAfter: strainStep });
        Object.assign(cookTimer, { estimate: true, checkAfter: strainStep });
        s(strainStep);
        s(Timer.set(15, 'm', 'Let lentils cool before portioning', { ingredients: [LENTILS] }));
        const portionStep = instruction('Portion cooked lentils in half (~114g each) into two stainless steel containers', { ingredients: [LENTILS] });
        s(portionStep);
        const portionCoolStep = Timer.set(10, 'm', 'Let portioned lentils cool before refrigerating', { ingredients: [LENTILS] }).waitFor(portionStep);
        s(portionCoolStep);
        s(useByLabel(3).waitFor(portionStep, portionCoolStep));
        s(instruction('Rinse pot and wipe dry with a paper towel (Otherwise Pot Stains)', { equipment: [pot.name] }));
        return steps;
    })()), { planMinutes: 3, portable: true, prepMinutes: 24, perishableDays: 3, sortOrder: 1, hidden: true }),
    withPlan(createRecipe('ing-black-lentils-gas', 'Black Lentils (45g ×1) (Gas Stovetop)', (() => {
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);
        const LENTILS = i.blackLentils(45, u.gram);
        const WATER = i.water(15, u.fluidOunce);
        const pot = e.pot();
        const colander = e.colander();
        s(info('45g dry lentils → about 114g cooked. Keeps in the fridge for 3 days.'));
        s(info('Tip: you can cook 3 days worth in one batch instead.', { linkRecipeId: 'ing-black-lentils-induction' }));
        s(prepOnly(`Weigh dry ${formatIngredient(LENTILS)} before cooking`, { ingredients: [LENTILS] }));
        s(pot.add([LENTILS]));
        s(instruction(`Add ${formatIngredient(WATER)} to pot`, { equipment: [pot.name], ingredients: [WATER] }));
        const cookTimer = Timer.set(21, 'm', 'Cook lentils', { equipment: [pot.name], ingredients: [LENTILS, WATER] });
        s(cookTimer);
        const strainStep = instruction(`Strain ${formatIngredient(LENTILS)} through a colander`, { equipment: [pot.name, colander.name], ingredients: [LENTILS] });
        Object.assign(WATER, { estimate: true, checkAfter: strainStep });
        Object.assign(cookTimer, { estimate: true, checkAfter: strainStep });
        s(strainStep);
        s(Timer.set(15, 'm', 'Let lentils cool before portioning', { ingredients: [LENTILS] }));
        const portionStep = instruction('Portion the cooked lentils (about 114g) into a stainless steel container', { ingredients: [LENTILS] });
        s(portionStep);
        const portionCoolStep = Timer.set(10, 'm', 'Let portioned lentils cool before refrigerating', { ingredients: [LENTILS] }).waitFor(portionStep);
        s(portionCoolStep);
        s(useByLabel(3).waitFor(portionStep, portionCoolStep));
        s(instruction('Rinse pot and wipe dry with a paper towel (Otherwise Pot Stains)', { equipment: [pot.name] }));
        return steps;
    })()), { planMinutes: 3, portable: true, prepMinutes: 21, perishableDays: 3, sortOrder: 3, hidden: true }),
]);

registerGroup('Ingredients', [
    withPlan(createRecipe('ing-macadamia-bar', 'Blueprint Macadamia Bar', [
        instruction('Have 1 Blueprint Macadamia Bar on hand', {
            ingredients: [i.macadamiaBar(1, u.unit)],
        }),
    ]), { planMinutes: 2, portable: true }),
    withPlan(createRecipe('ing-psyllium-husk', 'Psyllium Husk (1 tbsp)', [
        instruction('Have 1 tbsp psyllium husk on hand', {
            ingredients: [i.psyllium(1, u.tbsp)],
        }),
    ]), { planMinutes: 3, portable: false }),
    withPlan(createRecipe('blueprint-pills', 'Blueprint Pills', (() => {
        const capsules = i.essentialCapsules(2, u.unit);
        const antioxidants = i.advancedAntioxidants(1, u.unit);
        const omega3 = i.omega3(2, u.unit);
        const ashwagandha = i.ashwagandhaRhodiola(1, u.unit);
        const microbiome = i.essentialMicrobiome(1, u.unit);
        return [instruction(`Have ${formatIngredient(capsules)}, ${formatIngredient(antioxidants)}, ${formatIngredient(omega3)} (400 mg EPA + 400 mg DHA), ${formatIngredient(ashwagandha)}, and ${formatIngredient(microbiome)} on hand`, {
            ingredients: [capsules, antioxidants, omega3, ashwagandha, microbiome],
        })];
    })()), { planMinutes: 1, portable: true }),
]);

registerRecipe(createRecipe(
    'freeze-bananas',
    'Freeze Bananas',
    (() => {
        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);
        const BANANA = i.banana(4, u.unit);
        const bag    = e.siliconeBag();

        s(instruction(`Peel ${formatIngredient(BANANA)}`, { ingredients: [BANANA] }));
        s(instruction('Cut off both ends of each one'));
        s(instruction('Cut each one in half crosswise'));
        s(bag.add([BANANA]));
        s(Timer.set(60, 'm', 'Freeze'));
        s(instruction('Shuffle the pieces around in the bag so they do not stick together', { equipment: [bag.name] }));
        s(instruction('Return the bag to the freezer', { equipment: [bag.name] }));

        return steps;
    })(),
    'Ingredients',
    70,
));

// TESTING
// Hidden smoke-test recipe covering step types and nutrition edge cases.
// Reachable via search, Show hidden, or ?recipe=test-recipe-all-features.
// Timers/gates are ≤10s; tap 3× to skip.

registerRecipe(withPlan(createRecipe(
    'test-recipe-all-features',
    'Test Recipe (All Features)',
    (() => {
        const bowl         = e.bowl('test bowl');
        const mixBowl      = e.bowl('mix bowl');
        const pan          = e.pan('test pan');
        const pot          = e.pot();
        const oven         = e.oven();
        const nuwave       = e.pan();
        const cuttingBoard = e.cuttingBoard();
        const platter      = e.platter();

        // requiresDateLabel: true - exercises the auto-inserted put-away/date-label step
        const MACADAMIA_MILK = i.macadamiaNutMilk(240, u.gram);
        const CARROT_OK      = i.carrot(1, u.cup);
        const CARROT_NO_UNIT = i.carrot(1, u.unit);
        const CHICKPEAS_BAG  = i.chickpeas(1, u.bag);
        // missing nutrition + missing cost: no nutrition block, no products at all
        const OIL_SPRAY       = i.avocadoOil(1, u.spray);
        const PEPPER_OZ        = i.blackPepper(1, u.ounce);
        const MUSHROOM         = i.kingOysterMushroom(1, u.unit);

        /** @type {Step[]} */
        const steps = [];
        /** @param {...Step} newSteps */
        const s = (...newSteps) => steps.push(...newSteps);

        s(info('Test recipe - exercises every step type, equipment method, and nutrition/cost edge case. Tap 3× rapidly on any timer/gate to skip it instantly.'));
        s(info('Info steps can link to another recipe.', { linkRecipeId: 'blueprint-smoothie' }));

        s(prepOnly('Prep-only step - only visible on the Prep screen'));
        s(prep('Prep step - visible on both the Prep screen and here'));

        s(bowl.add([MACADAMIA_MILK, CARROT_OK, CARROT_NO_UNIT, CHICKPEAS_BAG, OIL_SPRAY, PEPPER_OZ], 'nutrition/cost edge cases'));
        // Auto-inserted cleanup-label step for MACADAMIA_MILK lands right here.
        s(bowl.mix('test mix result'));
        s(instruction(`Use ${formatIngredient(bowl.result)} (composite ingredient - excluded from the nutrition breakdown)`, {
            ingredients: [bowl.result, i.blueZonesBasilPestoVeggieBowl(0, u.unit)], equipment: [bowl.name],
        }));

        s(oven.preheat(400));    // fixed 15 min duration - tap 3× to skip
        s(nuwave.preheat(325, 700));  // Pan preheat - 2 min - tap 3× to skip

        s(pan.add([i.oliveOil(1, u.tbsp)]));
        s(cuttingBoard.slice(MUSHROOM));
        s(pan.add([MUSHROOM]));
        s(pot.add([i.seaSalt(0.25, u.tsp), i.water(8, u.fluidOunce)]));
        s(oven.place(pan, 'Bake test pan', time.seconds(8), 375));
        s(oven.place(pot));  // label/duration-less overload - plain instruction step
        const panTransferred = pan.transfer(mixBowl, [MUSHROOM]);
        s(panTransferred);
        s(...mixBowl.spray(i.avocadoOil(1, u.spray)));
        s(mixBowl.flip());
        s(mixBowl.stir());
        s(oven.broil('Broil test', time.seconds(8)));  // inherits contents from both nested vessels (pan + pot)

        s(pot.combine([i.blackPepper(0.1, u.tsp)], 'season'));
        s(platter.combine([pot.result], 'plate it').waitFor(panTransferred));

        s(Timer.gate('Did it finish cooking?', 5, 's'));

        const garnishPrepped = instruction('Garnish prep (no shared resources with the next step)');
        s(garnishPrepped);
        s(instruction('Add garnish').waitFor(garnishPrepped));

        s(Timer.set(5, 's', '⏰ Quick alarm test'));

        s(cleanup(pan.name));
        s(cleanup(mixBowl.name));

        s(instruction('Test recipe complete ✅'));

        return steps;
    })(),
    'Testing',
    2,
), { planMinutes: 2, portable: false, prepMinutes: 1, perishableDays: 1, hidden: true }));

// BUNDLES
/** @type {string[]} */
const DAILY_BLUEPRINT_RECIPE_IDS = [
    'blueprint-smoothie',
    'blueprint-longevity-drink',
    'ing-black-lentils-induction',
    'ing-macadamia-bar',
    'ing-macadamia-bar',
    'ing-psyllium-husk',
    'protein-nutmix-oliveoil',
    'asian-dense-bean-salad',
];

registerBundle({
    id: 'daily-blueprint',
    name: 'Daily Blueprint',
    recipeIds: DAILY_BLUEPRINT_RECIPE_IDS,
});

registerBundle({
    id: 'weekly-blueprint',
    name: 'Weekly Blueprint (×5)',
    recipeIds: Array(5).fill(DAILY_BLUEPRINT_RECIPE_IDS).flat(),
});

/** @param {Record<string, unknown> | undefined} src */
function trackerNutrients(src) {
    if (!src || !Number.isFinite(Number(src.calories))) return null;
    const n = (/** @type {unknown} */ value, /** @type {string} */ unit) => ({ value: Number.isFinite(Number(value)) ? Number(value) : 0, unit });
    const fat = 'fat' in src ? src.fat : src.total_fat;
    const sat = 'saturatedFat' in src ? src.saturatedFat : src.saturated_fat;
    /** @type {Record<string, { value: number, unit: string }>} */
    const nutrition = {
        calories: n(src.calories, 'cal'), protein: n(src.protein, 'g'), carbs: n(src.carbs, 'g'),
        total_fat: n(fat, 'g'), saturated_fat: n(sat, 'g'), fiber: n(src.fiber, 'g'),
        sugar: n(src.sugar, 'g'), sodium: n(src.sodium, 'mg'),
    };
    for (const [, key, unit] of MICRO_ROWS) {
        const value = Number(/** @type {Record<string, unknown>} */ (src)[key]);
        if (value) nutrition[key] = n(value, unit);
    }
    return nutrition;
}

/** @param {NutritionLabel | undefined} label */
function trackerFactsFromLabel(label) {
    const unit = label && Object.keys(label)[0];
    const facts = unit ? label[unit] : undefined;
    const nutrition = trackerNutrients(facts);
    return nutrition ? { nutrition, serving: `${facts?.servingSize ?? 1} ${unit}` } : null;
}

/** @param {number} c @param {number} p @param {number} cb @param {number} f @param {number} sf @param {number} fi @param {number} s @param {number} so */
const nStaple = (c, p, cb, f, sf, fi, s, so) => ({ calories: c, protein: p, carbs: cb, fat: f, saturatedFat: sf, fiber: fi, sugar: s, sodium: so });
const TRACKER_STAPLE_PARTS = {
    Blueprint_Vanilla_Metabolic_Protein: { ...nStaple(290, 30, 25, 9, 4.5, 8, 6, 190), vitaminD: 7.4, calcium: 110, iron: 10.2, potassium: 100, phosphorus: 840, magnesium: 275, manganese: 1.65 },
    '4_Kalamata_Olives': nStaple(45, 0, 0, 4.5, 0.5, 0, 0, 190),
    Blueprint_Cocoa: nStaple(15, 1, 3, 0.5, 0, 1, 0, 0),
    Blueprint_Blueberry_Nut_Mix: { ...nStaple(70, 1, 8, 4.5, 0.5, 2, 5, 0), calcium: 10, iron: 0.6, potassium: 90 },
    Blueprint_Longevity_Protein: { ...nStaple(200, 26, 12, 6, 1, 3, 0, 190), calcium: 180, iron: 7.3, potassium: 190, thiamin: 0.02, niacin: 0.2, phosphorus: 420, magnesium: 45, zinc: 0.7, copper: 0.02, manganese: 0.25 },
    Blueprint_Macadamia_Puree: nStaple(190, 2, 3, 20, 3.5, 2, 1, 25),
    Blueprint_Olive_Oil_Tbsp: nStaple(120, 0, 0, 14, 2, 0, 0, 0),
    Blueprint_Longevity_Vitamin_Mix: nStaple(110, 20, 3, 0, 0, 0, 0, 0),
    '1 Cup Milkadamia Unsweetened': nStaple(40, 1, 0, 3.5, 0.5, 0, 0, 105),
    medium_avocado: nStaple(240, 3, 12, 22, 3, 10, 1, 10),
    sixteenth_tsp_salt: nStaple(0, 0, 0, 0, 0, 0, 0, 375),
};
/** @param {{ key: string, quantity: number }[]} parts */
function stapleFromParts(parts) {
    /** @type {Record<string, number>} */
    const totals = { calories: 0, protein: 0, carbs: 0, fat: 0, saturatedFat: 0, fiber: 0, sugar: 0, sodium: 0 };
    for (const { key, quantity } of parts) {
        const part = TRACKER_STAPLE_PARTS[/** @type {keyof typeof TRACKER_STAPLE_PARTS} */ (key)];
        if (!part) continue;
        for (const nutrient of Object.keys(part)) totals[nutrient] = (totals[nutrient] || 0) + (part[/** @type {keyof typeof part} */ (nutrient)] || 0) * quantity;
    }
    return totals;
}
const STAPLE_PART_NAMES = {
    medium_avocado: 'Medium Avocado',
    '4_Kalamata_Olives': '4 Kalamata Olives',
    Blueprint_Longevity_Protein: 'Blueprint Longevity Protein',
    Blueprint_Blueberry_Nut_Mix: 'Blueprint Blueberry Nut Mix',
    Blueprint_Cocoa: 'Blueprint Cocoa',
    Blueprint_Olive_Oil_Tbsp: 'Blueprint Olive Oil',
    Blueprint_Macadamia_Puree: 'Blueprint Macadamia Puree',
    Blueprint_Longevity_Vitamin_Mix: 'Blueprint Longevity Vitamin Mix',
};
const TRACKER_STAPLES = [
    { key: 'bp_longevity_vitamin_mix', name: 'Blueprint Longevity Vitamin Mix', serving: '1 serving', aliases: ['vitamin mix', 'longevity vitamin', 'Blueprint_Longevity_Vitamin_Mix'], parts: [{ key: 'Blueprint_Longevity_Vitamin_Mix', quantity: 1 }], nutrition: stapleFromParts([{ key: 'Blueprint_Longevity_Vitamin_Mix', quantity: 1 }]) },
    { key: 'bp_longevity_protein', name: 'Blueprint Longevity Protein (legacy mix)', serving: '1 bowl', aliases: ['blueprint protein'], parts: [{ key: 'Blueprint_Longevity_Protein', quantity: 1 }, { key: 'Blueprint_Blueberry_Nut_Mix', quantity: 1 }, { key: 'Blueprint_Cocoa', quantity: 1 }, { key: 'Blueprint_Olive_Oil_Tbsp', quantity: 2 }, { key: 'Blueprint_Macadamia_Puree', quantity: 1 }], nutrition: stapleFromParts([{ key: 'Blueprint_Longevity_Protein', quantity: 1 }, { key: 'Blueprint_Blueberry_Nut_Mix', quantity: 1 }, { key: 'Blueprint_Cocoa', quantity: 1 }, { key: 'Blueprint_Olive_Oil_Tbsp', quantity: 2 }, { key: 'Blueprint_Macadamia_Puree', quantity: 1 }]) },
    { key: 'bp_longevity_protein_without_macadamia', name: 'Blueprint Longevity Protein (No Macadamia)', serving: '1 bowl', aliases: ['protein no macadamia'], parts: [{ key: 'Blueprint_Longevity_Protein', quantity: 1 }, { key: 'Blueprint_Blueberry_Nut_Mix', quantity: 1 }, { key: 'Blueprint_Cocoa', quantity: 1 }, { key: 'Blueprint_Olive_Oil_Tbsp', quantity: 2 }], nutrition: stapleFromParts([{ key: 'Blueprint_Longevity_Protein', quantity: 1 }, { key: 'Blueprint_Blueberry_Nut_Mix', quantity: 1 }, { key: 'Blueprint_Cocoa', quantity: 1 }, { key: 'Blueprint_Olive_Oil_Tbsp', quantity: 2 }]) },
    { key: 'avocado_with_olives', name: 'Medium Avocado + 4 Kalamata Olives', serving: '1 plate', aliases: ['avocado olives', 'kalamata'], parts: [{ key: 'medium_avocado', quantity: 1 }, { key: '4_Kalamata_Olives', quantity: 1 }], nutrition: stapleFromParts([{ key: 'medium_avocado', quantity: 1 }, { key: '4_Kalamata_Olives', quantity: 1 }]) },
    { key: 'blueprint_vanilla_metabolic_protein', name: 'Blueprint Vanilla Metabolic Protein (With Water)', serving: '1 shake', aliases: ['vanilla protein', 'blueprint vanilla protein', 'blueprint_bananna_protein'], nutrition: stapleFromParts([{ key: 'Blueprint_Vanilla_Metabolic_Protein', quantity: 1 }]) },
    { key: 'grams_65_black_lentils_dry', name: '365 Organic Black Lentils (65g dry)', serving: '65 g dry', aliases: ['black lentils dry', '365 lentils'], nutrition: nStaple(260, 20, 45, 2, 0, 14, 0, 0) },
    { key: 'psyillium_husks', name: 'Whole Foods Organic Psyllium Husks', serving: '1 tbsp', aliases: ['psyllium husks', 'psyillium'], nutrition: nStaple(20, 0, 8, 0, 0, 7, 0, 0) },
    { key: 'custom_sweet_grens_super_green_goddess', name: 'Sweetgreen Super Green Goddess with Olive Oil', serving: '1 salad', aliases: ['sweetgreen', 'green goddess', 'sweet_grens'], nutrition: nStaple(415, 11, 35, 26, 0, 0, 0, 0) },
];

/** @param {(string | undefined)[]} parts */
function uniqueFoodName(parts) {
    const seen = new Set();
    const out = [];
    for (const part of parts.filter(/** @returns {part is string} */ (part) => Boolean(part))) {
        const words = String(part).split(/\s+/);
        const kept = [];
        for (const word of words) {
            const key = word.toLowerCase().replace(/[^a-z0-9]+/g, '');
            if (!key || seen.has(key)) continue;
            seen.add(key);
            kept.push(word);
        }
        if (kept.length) out.push(kept.join(' '));
    }
    return out.join(' ');
}

/** @param {Recipe} recipe */
function recipeYield(recipe) {
    const scaleSteps = recipe.stepsByScale ? Object.values(recipe.stepsByScale).flat() : recipe.steps;
    const hay = `${recipe.name} ${[...walkSteps(scaleSteps)].map((step) => step.text).join(' ')}`;
    const makesBars = hay.match(/Makes (\d+)/i);
    if (makesBars) {
        const count = Number(makesBars[1]);
        return { count, serving: /bar/i.test(recipe.name) ? '1 bar' : /patt/i.test(hay) ? '1 patty' : `1 of ${count}` };
    }
    const serves = hay.match(/Serves (\d+)/i);
    if (serves) return { count: Number(serves[1]), serving: '1 serving' };
    const batch = recipe.name.match(/\((\d+)\s*[x×]\)/i) || recipe.name.match(/×(\d+)/) || recipe.name.match(/\(x(\d+)\)/i);
    if (batch) return { count: Number(batch[1]), serving: '1 serving' };
    if (recipe.id === 'dill-dip') return { count: 1, serving: '1 batch' };
    return { count: 1, serving: '1 serving' };
}

/** @param {NutritionTotals} totals @param {number} count */
function scaleNutritionTotals(totals, count) {
    if (!(count > 1)) return totals;
    return mapTotals((key) => (totals[key] ?? 0) / count);
}

/** @returns {{ products: object[], recipes: object[], staples: object[] }} */
export function trackerCatalog() {
    /** @type {any[]} */
    const products = [];
    for (const [ingKey, factory] of Object.entries(i)) {
        let ing;
        try { ing = factory(1, u.unit); } catch { continue; }
        const list = ing.products ?? [];
        const add = (/** @type {string} */ key, /** @type {string} */ name, /** @type {NutritionLabel | undefined} */ label, /** @type {string[]} */ aliases, /** @type {string} */ brand) => {
            const parsed = trackerFactsFromLabel(label);
            if (parsed) products.push({ key, name: `${name} (${parsed.serving})`, serving: parsed.serving, kind: 'product', brand, aliases, ...parsed.nutrition });
        };
        const purchaseOnlyKeys = new Set(['almond', 'garlicClove', 'cumin', 'broccoli', 'cauliflower', 'shiitakeMushroom', 'gingerRoot', 'lime', 'appleCiderVinegar', 'brazilNut', 'pumpkinSeed', 'blackBean']);
        if (list.length === 1 && !list[0].nutrition && ing.nutrition && purchaseOnlyKeys.has(ingKey)) {
            const product = list[0];
            add(
                `product:${ingKey}`,
                ing.name,
                ing.nutrition,
                [ingKey, ing.name, product.brand, product.variant].filter(/** @returns {alias is string} */ (alias) => Boolean(alias)),
                product.brand || '',
            );
        } else if (list.length) {
            list.forEach((product, index) => add(
                `product:${ingKey}:${index}`,
                uniqueFoodName([product.brand, product.variant, ing.name]),
                product.nutrition || ing.nutrition,
                [ingKey, ing.name, product.brand, product.variant].filter(/** @returns {alias is string} */ (alias) => Boolean(alias)),
                product.brand || '',
            ));
            if (list.length === 1) {
                const only = products[products.length - 1];
                if (only?.key === `product:${ingKey}:0`) only.aliases = [...new Set([...(only.aliases ?? []), `product:${ingKey}`])];
            }
        } else add(`product:${ingKey}`, ing.name, ing.nutrition, [ingKey, ing.name], '');
    }
    const macadamia = products.find((food) => food.key === 'product:macadamiaBar:0');
    if (macadamia) macadamia.aliases = [...new Set([...(macadamia.aliases ?? []), 'raspberry_bar', 'raspberry'])];
    const psyllium = products.find((food) => food.key === 'product:psyllium:0');
    if (psyllium) psyllium.aliases = [...new Set([...(psyllium.aliases ?? []), 'psyllium'])];
    /** @type {object[]} */
    const recipes = [];
    for (const recipe of state.recipes.values()) {
        if (recipe.hidden) continue;
        try {
            const computed = recipeNutrition(recipe);
            const yielded = recipeYield(recipe);
            const nutrition = computed.covered ? trackerNutrients(scaleNutritionTotals(computed.totals, yielded.count)) : null;
            if (nutrition) recipes.push({ key: `recipe:${recipe.id}`, name: recipe.name, serving: yielded.serving, kind: 'recipe', aliases: [recipe.id, recipe.name, ...(recipe.id === 'blueprint-longevity-drink' ? ['Blueprint Longevity Drink (Blood Orange Longevity Mix)'] : [])], ...nutrition });
        } catch { /* skip incomplete recipes */ }
    }
    const staples = TRACKER_STAPLES.map((food) => ({
        key: food.key, name: food.name, serving: food.serving, kind: 'staple', aliases: food.aliases, parts: food.parts ?? [], ...trackerNutrients(food.nutrition),
    }));
    return { products, recipes, staples };
}

/** @returns {Record<string, any>} */
export function trackerFoods() {
    const catalog = trackerCatalog();
    return Object.fromEntries([...catalog.staples, ...catalog.products, ...catalog.recipes].map((food) => [/** @type {any} */ (food).key, food]));
}

export function nutritionCatalog() {
    const foods = Object.values(trackerFoods());
    return {
        urlTemplate: TRACKER_URL_TEMPLATE,
        items: foods.map((food) => ({
            key: food.key,
            name: food.name,
            type: food.kind,
            serving: food.serving,
            ...(food.brand && !food.name.includes(food.brand) ? { brand: food.brand } : {}),
            ...((aliases) => (aliases.length ? { aliases } : {}))(/** @type {string[]} */ ([...new Set((food.aliases ?? []).filter((/** @type {string} */ alias) => alias && alias !== food.key && alias !== food.name && !food.name.toLowerCase().includes(String(alias).toLowerCase())))].slice(0, 4))),
            calories: Math.round(food.calories.value),
            protein: Math.round(food.protein.value * 10) / 10,
            carbs: Math.round(food.carbs.value * 10) / 10,
            fat: Math.round(food.total_fat.value * 10) / 10,
        })),
    };
}

// START APP
if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        bootstrap();
    });
}
