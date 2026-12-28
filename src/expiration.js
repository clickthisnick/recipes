import { registerOffline } from './offline.js';
import {
    addCalendarDays,
    bindRowCheckboxes,
    formatUsDate,
    isoDate,
    registerAgentTools,
} from './site-logic.js';

registerOffline();

const today = new Date();
const todayEl = document.getElementById('today');
todayEl.textContent = formatUsDate(today);
todayEl.dateTime = isoDate(today);

for (const cell of document.querySelectorAll('[data-expiration-days]')) {
    const days = Number(cell.getAttribute('data-expiration-days'));
    cell.textContent = formatUsDate(addCalendarDays(today, days));
}

bindRowCheckboxes(
    document.getElementById('expiration-status'),
    'marked used',
    'marked still in the fridge',
);

function expirationItems() {
    return [...document.querySelectorAll('tbody tr')].map((row) => ({
        name: row.querySelector('th')?.textContent ?? '',
        days: Number(row.querySelector('[data-expiration-days]')?.getAttribute('data-expiration-days')),
        date: row.querySelector('[data-expiration-days]')?.textContent ?? '',
        used: Boolean(row.querySelector('input')?.checked),
    }));
}

registerAgentTools([
    {
        name: 'list-expiration-dates',
        description: 'Read each item, how many days it keeps, and the date calculated from today.',
        inputSchema: { type: 'object', properties: {} },
        execute() {
            return { items: expirationItems() };
        },
        annotations: { readOnlyHint: true },
    },
    {
        name: 'set-item-used',
        description: 'Mark an expiration-list item used or still in the fridge.',
        inputSchema: {
            type: 'object',
            properties: {
                name: { type: 'string', description: 'Item name as shown in the table.' },
                used: { type: 'boolean', description: 'Whether the item has been used.' },
            },
            required: ['name', 'used'],
        },
        execute(input) {
            if (typeof input?.name !== 'string' || typeof input?.used !== 'boolean') {
                return { error: 'Pass the item name and whether it is used.' };
            }
            const row = [...document.querySelectorAll('tbody tr')].find(
                (entry) => entry.querySelector('th')?.textContent === input.name,
            );
            if (!row)
                return {
                    error: `No item named "${input.name}".`,
                    items: expirationItems().map((item) => item.name),
                };
            const box = row.querySelector('input');
            box.checked = input.used;
            box.dispatchEvent(new Event('change'));
            return { name: input.name, used: box.checked };
        },
        annotations: { readOnlyHint: false },
    },
]);
