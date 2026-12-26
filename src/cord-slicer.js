import { registerOffline } from './offline.js';
import { readTableTool, registerAgentTools } from './site-logic.js';

registerOffline();
registerAgentTools([
    readTableTool('read-slice-amounts', 'Read the cord slicer slice counts shown on this chart.', {
        row: 'tbody tr',
        require: 'slices',
        columns: { item: { selector: 'th' }, slices: { selector: 'td' } },
    }),
]);
