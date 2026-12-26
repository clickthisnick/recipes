import { registerOffline } from './offline.js';
import { readTableTool, registerAgentTools } from './site-logic.js';

registerOffline();
registerAgentTools([
    readTableTool('read-meat-temperatures', 'Read the doneness temperatures shown on this chart.', {
        row: 'tbody tr',
        require: 'temp',
        columns: { meat: { selector: 'th' }, temp: { selector: 'td' } },
    }),
]);
