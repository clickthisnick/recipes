import { registerOffline } from './offline.js';
import { readTableTool, registerAgentTools } from './site-logic.js';

registerOffline();
registerAgentTools([
    readTableTool('list-kitchen-tools', 'List the kitchen tools linked from this home page.', {
        row: 'nav a',
        resultKey: 'tools',
        columns: { name: {}, href: { attr: 'href' } },
    }),
]);
