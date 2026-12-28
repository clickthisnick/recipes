import { registerOffline } from './offline.js';
import { readTableTool, registerAgentTools } from './site-logic.js';

registerOffline();
registerAgentTools([
    readTableTool('read-freezer-notes', 'Read the freezer portion notes on this page.', {
        row: 'main li',
        text: true,
        resultKey: 'notes',
    }),
]);
