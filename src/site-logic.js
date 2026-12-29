// @ts-nocheck
export const GALLON_RATES = {
    litersPerGallon: 3.78,
    bottlesPerGallon: 5.12,
};

export const TRACKER_NUTRIENTS = [
    ['calories', 'Calories', 'cal'],
    ['protein', 'Protein', 'g'],
    ['carbs', 'Carbs', 'g'],
    ['total_fat', 'Total fat', 'g'],
    ['saturated_fat', 'Saturated fat', 'g'],
    ['fiber', 'Fiber', 'g'],
    ['sugar', 'Sugar', 'g'],
    ['sodium', 'Sodium', 'mg'],
];

function parseAmount(value) {
    if (typeof value === 'number') return value;
    const text = String(value ?? '').trim();
    if (!text) return Number.NaN;
    return Number(text);
}

export function gallonsDrank(liters, cleanBottles, rates = GALLON_RATES) {
    const parsed = [liters, cleanBottles].map(parseAmount);
    if (parsed.some((amount) => !Number.isFinite(amount) || amount < 0)) {
        return {
            ok: false,
            gallons: null,
            error: 'Enter zero or a positive number for each container.',
        };
    }
    if (!(rates.litersPerGallon > 0) || !(rates.bottlesPerGallon > 0)) {
        return { ok: false, gallons: null, error: 'The chart is missing a per-gallon amount.' };
    }
    const [literCount, bottleCount] = parsed;
    const gallons = literCount / rates.litersPerGallon + bottleCount / rates.bottlesPerGallon;
    return { ok: true, gallons, error: null };
}

export function addCalendarDays(date, days) {
    const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    next.setDate(next.getDate() + days);
    return next;
}

export function formatUsDate(date) {
    return date.toLocaleDateString('en-US');
}

export function isoDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

export const TRACKER_SELECTION_KEY = 'nutrition-tracker-selected';
export const TRACKER_LOGS_KEY = 'nutrition-tracker-logs';
export const TRACKER_TARGET_KEY = 'nutrition-tracker-calorie-target';
export const TRACKER_DAY_KEY = 'nutrition-tracker-day';
export const TRACKER_DEFAULT_CALORIES = 2100;
export const TRACKER_URL_TEMPLATE = 'https://www.clickthisnick.com/recipes/main.html?items={items}';

/** Local calendar date as YYYY-MM-DD, using local Date getters rather than UTC ISO strings. */
export function localIsoDate(date) {
    return isoDate(date instanceof Date ? date : new Date());
}

/** @param {Record<string, number> | null | undefined} selected */
export function normalizeTrackerSelection(selected) {
    if (!selected || typeof selected !== 'object' || Array.isArray(selected)) return {};
    return Object.fromEntries(
        Object.entries(selected).filter(([, quantity]) => Number.isFinite(quantity) && quantity > 0),
    );
}

/** @param {Record<string, number>} a @param {Record<string, number>} b */
export function trackerSelectionsEqual(a, b) {
    const left = normalizeTrackerSelection(a);
    const right = normalizeTrackerSelection(b);
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    for (const key of keys) if ((left[key] || 0) !== (right[key] || 0)) return false;
    return true;
}

/** @param {Record<string, number>} base @param {Record<string, number>} extra */
export function mergeTrackerSelections(base, extra) {
    const out = { ...normalizeTrackerSelection(base) };
    for (const [key, quantity] of Object.entries(normalizeTrackerSelection(extra))) {
        out[key] = (out[key] || 0) + quantity;
    }
    return out;
}

export function trackerStorage() {
    try {
        return globalThis.localStorage;
    } catch {
        return undefined;
    }
}

export function readTrackerLogs(storage) {
    try {
        const parsed = JSON.parse(storage?.getItem?.(TRACKER_LOGS_KEY) || '{}');
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        /** @type {Record<string, Record<string, number>>} */
        const logs = {};
        for (const [day, selected] of Object.entries(parsed)) {
            if (/^\d{4}-\d{2}-\d{2}$/.test(day))
                logs[day] = normalizeTrackerSelection(/** @type {Record<string, number>} */ (selected));
        }
        return logs;
    } catch {
        return {};
    }
}

export function readTrackerSelection(storage, day = localIsoDate()) {
    const logs = readTrackerLogs(storage);
    if (logs[day]) return logs[day];
    if (day !== localIsoDate()) return {};
    try {
        const parsed = JSON.parse(storage?.getItem?.(TRACKER_SELECTION_KEY) || '{}');
        return normalizeTrackerSelection(parsed);
    } catch {
        return {};
    }
}

export function writeTrackerSelection(storage, selected, day = localIsoDate()) {
    try {
        const logs = readTrackerLogs(storage);
        logs[day] = normalizeTrackerSelection(selected);
        storage?.setItem?.(TRACKER_LOGS_KEY, JSON.stringify(logs));
        if (day === localIsoDate()) storage?.setItem?.(TRACKER_SELECTION_KEY, JSON.stringify(logs[day]));
    } catch {
        // Ignore.
    }
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Selected food-log day, clamped to today so a stale or future value cannot
 * open a day the date input would refuse.
 * @param {{ getItem?: (key: string) => string | null } | undefined} storage
 * @param {string} [today]
 */
export function readTrackerDay(storage, today = localIsoDate()) {
    try {
        const raw = storage?.getItem?.(TRACKER_DAY_KEY);
        if (typeof raw === 'string' && ISO_DAY.test(raw) && raw <= today) return raw;
    } catch {
        // Ignore blocked storage.
    }
    return today;
}

/**
 * @param {{ setItem?: (key: string, value: string) => void } | undefined} storage
 * @param {string} day
 * @param {string} [today]
 */
export function writeTrackerDay(storage, day, today = localIsoDate()) {
    try {
        const value = typeof day === 'string' && ISO_DAY.test(day) && day <= today ? day : today;
        storage?.setItem?.(TRACKER_DAY_KEY, value);
    } catch {
        // Ignore blocked storage.
    }
}

/**
 * @typedef {{ status: 'running', endAt: number, startedAt?: number, gateRetry?: boolean }
 *     | { status: 'paused', remainingMs: number, startedAt?: number, gateRetry?: boolean }
 *     | { status: 'completed' }} CookingTimerRecord
 */

/**
 * @param {unknown} value
 * @returns {Record<string, CookingTimerRecord>}
 */
export function normalizeCookingTimers(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    /** @type {Record<string, CookingTimerRecord>} */
    const timers = {};
    for (const [id, raw] of Object.entries(value)) {
        if (!/^\d+$/.test(id) || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
        const rec = /** @type {Record<string, unknown>} */ (raw);
        const start = typeof rec.startedAt === 'number' && Number.isFinite(rec.startedAt) ? { startedAt: rec.startedAt } : {};
        if (rec.status === 'running' && typeof rec.endAt === 'number' && Number.isFinite(rec.endAt)) {
            timers[id] = { status: 'running', endAt: rec.endAt, ...start, gateRetry: rec.gateRetry === true };
        } else if (
            rec.status === 'paused' &&
            typeof rec.remainingMs === 'number' &&
            Number.isFinite(rec.remainingMs) &&
            rec.remainingMs >= 0
        ) {
            timers[id] = { status: 'paused', remainingMs: rec.remainingMs, ...start, gateRetry: rec.gateRetry === true };
        } else if (rec.status === 'completed') {
            timers[id] = { status: 'completed' };
        }
    }
    return timers;
}

/**
 * Decide how a saved timer should look after a reload.
 * Running timers keep their original deadline so remaining time stays accurate
 * even if the tab was frozen. Expired timers complete instead of restarting.
 * @param {CookingTimerRecord | undefined} record
 * @param {number} [now]
 * @returns {{ action: 'none' }
 *     | { action: 'complete', dueAt?: number }
 *     | { action: 'resume', endAt: number, remainingMs: number, gateRetry: boolean }
 *     | { action: 'paused', remainingMs: number, gateRetry: boolean }}
 */
export function cookingTimerRestore(record, now = Date.now()) {
    if (!record) return { action: 'none' };
    if (record.status === 'completed') return { action: 'complete' };
    if (record.status === 'paused') {
        if (!(record.remainingMs > 0)) return { action: 'complete' };
        return { action: 'paused', remainingMs: record.remainingMs, gateRetry: record.gateRetry === true };
    }
    if (record.status === 'running') {
        const remainingMs = record.endAt - now;
        if (remainingMs <= 0) return { action: 'complete', dueAt: record.endAt };
        return { action: 'resume', endAt: record.endAt, remainingMs, gateRetry: record.gateRetry === true };
    }
    return { action: 'none' };
}

/** @param {{ getItem?: (key: string) => string | null } | undefined} storage */
export function trackerLoggedDays(storage) {
    return Object.keys(readTrackerLogs(storage))
        .filter((day) => Object.keys(readTrackerLogs(storage)[day] || {}).length)
        .sort();
}

const TRACKER_QTY = /^(?:\d+|\d*\.\d+)$/;

/** @param {unknown} raw */
export function parseTrackerItemsParam(raw) {
    const selected = {};
    const unknown = [];
    for (const part of String(raw ?? '').split(',')) {
        const token = part.trim();
        if (!token) continue;
        const star = token.lastIndexOf('*');
        const key = (star === -1 ? token : token.slice(0, star)).trim();
        const qtyText = star === -1 ? '1' : token.slice(star + 1).trim();
        const quantity = Number(qtyText);
        if (!key || !TRACKER_QTY.test(qtyText) || !(quantity > 0)) unknown.push(token);
        else selected[key] = (selected[key] || 0) + quantity;
    }
    return { selected, unknown };
}

/** @param {Record<string, number> | null | undefined} selected */
export function serializeTrackerItems(selected) {
    return Object.keys(selected ?? {})
        .filter((key) => Number.isFinite(selected?.[key]) && selected[key] > 0)
        .sort()
        .map((key) => (selected[key] === 1 ? key : `${key}*${selected[key]}`))
        .join(',');
}

function trackerSearchParams(search) {
    const raw = String(search ?? '');
    return new URLSearchParams(raw.startsWith('?') ? raw.slice(1) : raw);
}

/** @param {string} search */
export function parseTrackerItemsSearch(search) {
    const params = trackerSearchParams(search);
    if (!params.has('items')) return { selected: {}, unknown: [] };
    return parseTrackerItemsParam(params.getAll('items').join(','));
}

/** @param {string} search @param {Record<string, number> | null | undefined} selected */
export function writeTrackerItemsSearch(search, selected) {
    const params = trackerSearchParams(search);
    params.delete('items');
    const rest = params.toString();
    const value = serializeTrackerItems(selected);
    const items = value
        ? `items=${encodeURIComponent(value).replaceAll('%3A', ':').replaceAll('%2C', ',').replaceAll('%2A', '*')}`
        : '';
    const joined = [rest, items].filter(Boolean).join('&');
    return joined ? `?${joined}` : '';
}

/** @param {string} href @param {Record<string, number> | null | undefined} selected */
export function trackerShareUrl(href, selected) {
    const url = new URL(href, 'http://localhost');
    return `${url.origin}${url.pathname}${writeTrackerItemsSearch(url.search, selected)}${url.hash}`;
}

/** @param {Record<string, unknown>} foods @param {Record<string, number>} raw */
function resolveTrackerSelection(foods, raw) {
    const selected = {};
    const unknown = [];
    for (const [key, quantity] of Object.entries(raw ?? {})) {
        const food = resolveTrackerFood(foods, key);
        if (food) selected[food.key ?? key] = (selected[food.key ?? key] || 0) + quantity;
        else unknown.push(key);
    }
    return { selected, unknown };
}

/** @param {{ search?: string, storage?: { getItem?: (key: string) => string | null }, foods: Record<string, unknown>, day?: string }} input */
export function resolveTrackerLoad({ search = '', storage, foods, day = localIsoDate() }) {
    const stored = resolveTrackerSelection(foods, readTrackerSelection(storage, day)).selected;
    const params = trackerSearchParams(search);
    if (params.has('items')) {
        const parsed = parseTrackerItemsParam(params.getAll('items').join(','));
        const url = resolveTrackerSelection(foods, parsed.selected);
        const unknown = [...parsed.unknown, ...url.unknown];
        if (!Object.keys(stored).length || trackerSelectionsEqual(stored, url.selected)) {
            return { selected: url.selected, unknown, fromUrl: true, pendingUrl: null };
        }
        return { selected: stored, unknown, fromUrl: false, pendingUrl: url.selected };
    }
    return { selected: stored, unknown: [], fromUrl: false, pendingUrl: null };
}

/** @param {string[]} unknown */
export function trackerUnknownNotice(unknown) {
    const keys = [...new Set((unknown ?? []).map((key) => String(key).trim()).filter(Boolean))];
    return keys.length ? `Unrecognized keys: ${keys.join(', ')}` : '';
}

export function foodMatchesQuery(name, query, extra = '') {
    const hay = `${name ?? ''} ${extra ?? ''}`.toLowerCase();
    const tokens = String(query ?? '')
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
    return tokens.every((token) => hay.includes(token));
}

/** @param {string} [category] */
export function filterTrackerMenu(groups, query, category = 'all') {
    const wanted = String(category ?? 'all').toLowerCase();
    return (groups ?? [])
        .filter((group) => wanted === 'all' || String(group.kind ?? group.label ?? '').toLowerCase() === wanted)
        .map((group) => ({
            ...group,
            items: (group.items ?? []).filter((item) =>
                foodMatchesQuery(
                    item.name,
                    query,
                    [item.key, item.serving, item.brand, ...(item.aliases ?? [])].join(' '),
                ),
            ),
        }))
        .filter((group) => group.items.length);
}

/** @param {Record<string, { key?: string, aliases?: string[] }>} foods @param {string} key */
export function resolveTrackerFood(foods, key) {
    if (foods?.[key]) return foods[key];
    const needle = String(key ?? '');
    return Object.values(foods ?? {}).find((food) => food?.aliases?.includes(needle)) ?? null;
}

/** @param {unknown} raw */
export function parseTrackerQuantity(raw) {
    const text = String(raw ?? '').trim();
    if (!/^(?:\d+|\d*\.\d+)$/.test(text)) return null;
    const quantity = Number(text);
    return Number.isFinite(quantity) && quantity >= 0 ? quantity : null;
}

/** @param {number} current @param {number} delta */
export function stepTrackerQuantity(current, delta) {
    const next = Math.round(((Number(current) || 0) + delta) * 1000) / 1000;
    return next > 0 ? next : 0;
}

/** @param {{ getItem?: (key: string) => string | null } | undefined} storage */
export function readTrackerCalorieTarget(storage) {
    try {
        const value = Number(storage?.getItem?.(TRACKER_TARGET_KEY));
        return Number.isFinite(value) && value > 0 ? value : TRACKER_DEFAULT_CALORIES;
    } catch {
        return TRACKER_DEFAULT_CALORIES;
    }
}

/** @param {{ setItem?: (key: string, value: string) => void } | undefined} storage @param {number} value */
export function writeTrackerCalorieTarget(storage, value) {
    try {
        if (Number.isFinite(value) && value > 0) storage?.setItem?.(TRACKER_TARGET_KEY, String(value));
    } catch {
        // Ignore.
    }
}

/** @param {{ protein?: number, carbs?: number, total_fat?: number, fat?: number }} totals */
export function trackerMacroShares(totals) {
    const protein = (Number(totals?.protein) || 0) * 4;
    const carbs = (Number(totals?.carbs) || 0) * 4;
    const fat = (Number(totals?.total_fat ?? totals?.fat) || 0) * 9;
    const sum = protein + carbs + fat;
    const pct = (part) => (sum > 0 ? Math.round((part / sum) * 100) : 0);
    return {
        protein: { calories: protein, pct: pct(protein) },
        carbs: { calories: carbs, pct: pct(carbs) },
        fat: { calories: fat, pct: pct(fat) },
    };
}

/**
 * @param {Record<string, any>} foods
 * @param {{ key: string, quantity?: number }[] | Record<string, number>} items
 */
export function trackerTotalsForItems(foods, items) {
    const selected = Array.isArray(items)
        ? Object.fromEntries(
              items
                  .map((item) => [resolveTrackerFood(foods, item?.key)?.key ?? item?.key, Number(item?.quantity ?? 1)])
                  .filter(([key, quantity]) => key && Number.isFinite(quantity) && quantity > 0),
          )
        : (items ?? {});
    const nutrients = TRACKER_NUTRIENTS.map(([key]) => key);
    return { selected, totals: sumSelectedNutrition(foods, selected, nutrients) };
}

/** @param {Record<string, number>} selected */
export function trackerItemsUrl(selected, origin = 'https://www.clickthisnick.com/recipes/main.html') {
    const items = serializeTrackerItems(selected);
    return items ? `${origin}?items=${items}` : origin;
}

export function sumSelectedNutrition(foods, selected, nutrients) {
    const totals = {};
    for (const nutrient of nutrients) totals[nutrient] = 0;
    for (const [key, quantity] of Object.entries(selected ?? {})) {
        const food = resolveTrackerFood(foods, key);
        if (!food || !Number.isFinite(quantity)) continue;
        const source = food.nutrition || food;
        for (const nutrient of nutrients) {
            const raw = source[nutrient];
            const value = typeof raw === 'number' ? raw : Number(raw?.value);
            totals[nutrient] += (Number.isFinite(value) ? value : 0) * quantity;
        }
    }
    return totals;
}

export function foodKeyFromName(name) {
    const key = String(name ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
    return key || 'custom_food';
}

export function customFoodRecord(name, values) {
    const errors = [];
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed) errors.push('Name is required.');
    const nutrition = {};
    for (const [key, label, unit] of TRACKER_NUTRIENTS) {
        const raw = values?.[key];
        const amount = typeof raw === 'number' ? raw : Number(String(raw ?? '').trim());
        if (!Number.isFinite(amount)) errors.push(`${label} must be a number.`);
        else if (amount < 0) errors.push(`${label} cannot be negative.`);
        else nutrition[key] = { value: amount, unit };
    }
    if (errors.length) return { ok: false, errors, record: null };
    return {
        ok: true,
        errors: [],
        record: {
            key: foodKeyFromName(trimmed),
            entry: { name: trimmed, ...nutrition },
        },
    };
}

// Keep aria-invalid aligned with the field after blur or submit, not while typing.
export function bindUserInvalid(form) {
    const fields = [...form.querySelectorAll('input, select, textarea')];
    const dirty = new WeakSet();

    const linkError = (field, shown) => {
        const errorId = field.dataset.error;
        if (!errorId) return;
        const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter((id) => id && id !== errorId);
        if (shown) ids.push(errorId);
        if (ids.length) field.setAttribute('aria-describedby', ids.join(' '));
        else field.removeAttribute('aria-describedby');
    };

    const paint = (field, showError) => {
        const invalid = showError && !field.validity.valid;
        field.classList.toggle('user-invalid-fallback', invalid);
        field.setAttribute('aria-invalid', invalid ? 'true' : 'false');
        linkError(field, invalid);
    };

    for (const field of fields) {
        field.setAttribute('aria-invalid', 'false');
        field.addEventListener('input', () => {
            dirty.add(field);
            if (field.validity.valid) paint(field, false);
        });
        field.addEventListener('blur', () => {
            if (!dirty.has(field)) return;
            paint(field, true);
        });
    }

    form.addEventListener('submit', (event) => {
        const invalid = fields.filter((field) => !field.validity.valid);
        if (!invalid.length) return;
        event.preventDefault();
        for (const field of fields) paint(field, true);
        invalid[0].focus();
    });
}

export { registerAgentTools, readTableTool } from './webmcp.js';

// Announces a checklist row change ("Kefir marked tried") in a live region. The row
// highlight itself is CSS (tr:has(input:checked) in site.css).
export function bindRowCheckboxes(status, checkedText, uncheckedText) {
    for (const box of document.querySelectorAll('tbody input[type="checkbox"]')) {
        box.addEventListener('change', () => {
            const name = box.closest('tr').cells[0].textContent;
            status.textContent = `${name} ${box.checked ? checkedText : uncheckedText}`;
        });
    }
}
