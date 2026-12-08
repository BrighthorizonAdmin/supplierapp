// Formatting helpers, same output as the original.
import { MON } from '../data/constants.js';

export const pad2 = n => String(n).padStart(2, '0');
export const fmtD = iso => { if (!iso) return '—'; const [, m, d] = iso.split('-').map(Number); return `${d} ${MON[m - 1]}`; };
export const fmtMY = iso => { const [y, m] = iso.split('-').map(Number); return `${MON[m - 1]} ${y}`; };
export const fmtDY = iso => iso ? `${fmtD(iso)} ${iso.slice(0, 4)}` : '—';
export const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
export const addDays = (iso, n) => { const d = new Date(iso + 'T00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
export const monthsBetween = (a, b) => { const [ay, am] = a.split('-').map(Number), [by, bm] = b.split('-').map(Number); return (by - ay) * 12 + (bm - am); };
export const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
export const initials = n => n.replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).map(x => x[0]).slice(0, 2).join('').toUpperCase();
export const nowHM = () => { const d = new Date(); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
export const toMin = hm => { const [h, m] = String(hm || '0:0').split(':').map(Number); return h * 60 + m; };
export const fmt12 = hm => { if (!hm) return '—'; const [h, m] = hm.split(':').map(Number); return `${((h + 11) % 12) + 1}:${pad2(m)} ${h >= 12 ? 'PM' : 'AM'}`; };
export const fmtHM = min => { const v = Math.max(min, 0); return `${Math.floor(v / 60)}h ${pad2(v % 60)}m`; };
export const dowOf = iso => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(iso + 'T00:00').getDay()];
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
