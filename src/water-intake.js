import { registerOffline } from './offline.js';
import { bindUserInvalid, gallonsDrank, registerAgentTools } from './site-logic.js';

registerOffline();

const form = document.getElementById('water-form');
const liters = document.getElementById('liters');
const bottles = document.getElementById('clean-bottles');
const result = document.getElementById('gallons-result');
bindUserInvalid(form);

const params = new URLSearchParams(window.location.search);
if (params.has('liters')) liters.value = params.get('liters');
if (params.has('bottles')) bottles.value = params.get('bottles');

function ratesFromChart() {
    return {
        litersPerGallon: Number(document.getElementById('liters-per-gallon').textContent),
        bottlesPerGallon: Number(document.getElementById('bottles-per-gallon').textContent),
    };
}

function showResult() {
    const outcome = gallonsDrank(liters.value, bottles.value, ratesFromChart());
    if (!outcome.ok) {
        result.textContent = outcome.error;
        return outcome;
    }
    const gallons = outcome.gallons.toFixed(2);
    result.textContent = `Gallons drank: ${gallons}`;
    const next = new URL(window.location.href);
    next.searchParams.set('liters', liters.value);
    next.searchParams.set('bottles', bottles.value);
    window.history.replaceState(null, '', next);
    return outcome;
}

form.addEventListener('submit', (event) => {
    if (!form.checkValidity()) return;
    event.preventDefault();
    showResult();
});

registerAgentTools([
    {
        name: 'calculate-gallons',
        description: 'Convert liters and clean bottles into gallons using the chart on this page.',
        inputSchema: {
            type: 'object',
            properties: {
                liters: { type: 'number', minimum: 0, description: 'How many liters were drunk.' },
                bottles: { type: 'number', minimum: 0, description: 'How many clean bottles were drunk.' },
            },
            required: ['liters', 'bottles'],
        },
        execute(input) {
            if (typeof input?.liters !== 'number' || typeof input?.bottles !== 'number') {
                return { error: 'Enter zero or a positive number for each container.' };
            }
            liters.value = String(input.liters);
            bottles.value = String(input.bottles);
            const outcome = showResult();
            if (!outcome.ok) return { error: outcome.error };
            return { gallons: Number(outcome.gallons.toFixed(2)) };
        },
        annotations: { readOnlyHint: false },
    },
]);

if (params.has('liters') || params.has('bottles')) showResult();
