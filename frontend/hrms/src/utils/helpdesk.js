import { addDays } from './format.js';

// service-level targets: days to resolve by priority
export const TK_SLA = { High: 1, Medium: 3, Low: 5 };
export const tkDue = t => addDays(t.created, TK_SLA[t.pri] || 3);
export const tkActive = t => ['Open', 'In progress'].includes(t.status);
export const priTone = p => p === 'High' ? 'bad' : p === 'Medium' ? 'warn' : 'neu';
