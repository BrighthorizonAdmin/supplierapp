// Central data store. Same data and same localStorage keys as the original page:
//   bv-demo-db-v1  all HR data      bv-hr-role  the "View as" role      bv-theme  light / dark
// Components read with useStore(); every change goes through update(), which saves and re-renders subscribers.
import { useSyncExternalStore } from 'react';
import seed from '../data/seed.json';
import { ROLE_AS, TODAY } from '../data/constants.js';
import { fmtD, fmt12, nowHM } from '../utils/format.js';

const DB_KEY = 'bv-demo-db-v1', ROLE_KEY = 'bv-hr-role', THEME_KEY = 'bv-theme';
const clone = o => JSON.parse(JSON.stringify(o));

function load() {
  let db = null;
  try { db = JSON.parse(localStorage.getItem(DB_KEY)); } catch (e) { db = null; }
  if (!db || !db.emp || !db.seq) return clone(seed);
  return migrate(db);
}
// data saved by an older version (or a backup): add collections that are missing, keep everything else
function migrate(db) {
  Object.keys(seed).forEach(k => { if (!(k in db)) db[k] = clone(seed[k]); });
  Object.keys(seed.seq).forEach(k => { if (!(k in db.seq)) db.seq[k] = seed.seq[k]; });
  // the "Exited" status is now called "Resigned"
  db.emp.forEach(e => { if (e.st === 'Exited') e.st = 'Resigned'; });
  // people marked as exited before every exit had a record: give them a completed one so they show under Resigned
  db.emp.filter(e => e.st === 'Resigned' && !db.exits.some(x => x.name === e.name && x.status === 'Completed')).forEach(e => {
    const id = 'EX' + (++db.seq.exit);
    db.exits.unshift({ id, name: e.name, des: e.des, dep: e.dep, type: 'Resignation', applied: TODAY, lwd: TODAY, reason: 'Marked as resigned', status: 'Completed',
      checklist: ['Handover and knowledge transfer', 'Company assets returned', 'Reimbursements and advances cleared', 'Email, HRMS and CRM access revoked', 'Exit interview', 'Full and final settlement'].map(t => ({ t, done: false })),
      fnf: { status: 'Not started', amt: 0 }, hist: [`${fmtD(TODAY)} · Marked as resigned`] });
  });
  return db;
}

let role = 'admin';
try { const r = localStorage.getItem(ROLE_KEY); if (ROLE_AS[r]) role = r; } catch (e) {}

export const store = { db: load(), role, version: 0 };
const listeners = new Set();
const emit = () => { store.version++; listeners.forEach(l => l()); };
const subscribe = l => { listeners.add(l); return () => listeners.delete(l); };

export const getDB = () => store.db;
export const getRole = () => store.role;
export const getUser = () => ({ ...ROLE_AS[store.role] });
export const save = () => { try { localStorage.setItem(DB_KEY, JSON.stringify(store.db)); } catch (e) {} };

// Change data: fn receives the database, may change it in place. Saved and re-rendered afterwards.
export function update(fn) { const r = fn(store.db); save(); emit(); return r; }
export function setRole(r) { store.role = r; try { localStorage.setItem(ROLE_KEY, r); } catch (e) {} emit(); }
export function resetData() { store.db = clone(seed); save(); emit(); }
// replace everything with a backup file's data (Data and security > Restore)
export function restoreData(b) { store.db = migrate(b); save(); emit(); }

// re-render on any change
export function useStore() {
  useSyncExternalStore(subscribe, () => store.version);
  return { db: store.db, role: store.role, user: getUser() };
}

// audit log and notifications, same format as the original
export const stamp = () => `${fmtD(TODAY)}, ${fmt12(nowHM())}`;
export const audit = (db, area, act, rec = '') => db.audit.unshift({ when: stamp(), who: getUser().name, area, act, rec });
export const notify = (db, ic, text) => db.notifs.unshift({ id: 'N' + Date.now() + Math.random().toString(36).slice(2, 5), ic, text, when: 'Just now', read: false });

// theme
export const effectiveTheme = () => document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
try { const t = localStorage.getItem(THEME_KEY); if (t) document.documentElement.dataset.theme = t; } catch (e) {}
export function toggleTheme() {
  const next = effectiveTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
  emit();
}
