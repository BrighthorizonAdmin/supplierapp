import { getDB } from '../store/store.js';
import { addDays } from './format.js';

// service-level targets (days to resolve by priority) come from the server; the due date is set by the server
export const TK_SLA = new Proxy({}, { get: (_, k) => (getDB().tkSla || {})[k] });
export const tkDue = t => t.due || addDays(t.created, (getDB().tkSla || {})[t.pri] || 3);
export const tkActive = t => ['Open', 'In progress'].includes(t.status);
export const priTone = p => p === 'High' ? 'bad' : p === 'Medium' ? 'warn' : 'neu';
