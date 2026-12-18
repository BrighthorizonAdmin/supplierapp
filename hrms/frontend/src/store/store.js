// Central data store. Every HR record shown in the app is loaded from the backend (see store/sync.js);
// nothing is read from sample data or saved to localStorage. Only the theme preference is kept in the browser.
//
//   useStore()      read the data, the signed-in user and their role; re-renders on change
//   setData(patch)  used by the loaders in store/sync.js after an API call
import { useSyncExternalStore } from 'react';
import { ROLE_AS, ROLE_FROM_SERVER, LEAVE_POLICY, TODAY } from '../data/constants.js';

const THEME_KEY = 'bv-theme';


// The shape every screen expects. Everything starts empty and is filled by store/sync.js.
export function emptyDB() {
  return {
    // loaded from the API
    emp: [], history: [], exits: [], corrReqs: [], docs: [], salRev: [],
    leaves: [], attLog: [], attDays: [], attSummary: null, corrections: [], goals: [], reviews: [], pips: [], devs: [], goalSummaries: [], perfCycles: [], perfLoaded: false, audit: [], tasks: [], worklogs: [], teamLogs: [],
    myBalance: null, dash: null, masters: null, attMonth: TODAY.slice(0, 7),
    // company configuration that mirrors the backend (backend/config/leavePolicy.js) or that the backend does not store
    leavePolicy: LEAVE_POLICY.map(p => ({ ...p })),
    shifts: [], defaultShift: null, offices: [], states: [], holStates: [], myState: null, holNotice: '', optHol: null, shiftReqs: [], claimLimits: {}, claimsLoaded: false, onboardLoaded: false, myAssets: [], assetCounts: null, assetsLoaded: false, annUnread: 0, annLoaded: false, tkCats: [], tkSla: { High: 1, Medium: 3, Low: 5 }, ticketsLoaded: false, recStats: null, interviewers: [], recLoaded: false, payEntries: {}, payHistory: [], payNextMonth: null, myLoans: [], myPayslips: [], payrollLoaded: false, modulesOff: [], screensOff: [], notifUnread: 0, punchToday: null, policyDocs: [],
    settings: { idle: 30, cycle: `Q${Math.floor((+TODAY.slice(5, 7) - 1) / 3) + 1} ${TODAY.slice(0, 4)}`, attLock: '', mfa: false, retention: 7, otMin: 30 },
    jobs: [], cands: [], claims: [], onboard: [], assets: [], schedules: [], attTrend: [], kpis: [], reportNames: null, reportEmailOn: false, payruns: [], sessions: [], users: [], loans: [], ot: [],
    delegations: [], delegateTo: [], acks: {}, accessRev: {}, holidays: [], notifs: [], tickets: [], ann: [],
    punch: {}, onsite: [],
  };
}

export const store = {
  db: emptyDB(),
  // auth: 'loading' until GET /api/auth/me answers, then 'in' or 'out'
  auth: { status: 'loading', user: null },
  self: null,       // the signed-in user's employee record summary { id, name, des, loc }
  loading: false,   // data is being (re)loaded from the server
  role: 'employee',
  version: 0,
};
const listeners = new Set();
const emit = () => { store.version++; listeners.forEach(l => l()); };
const subscribe = l => { listeners.add(l); return () => listeners.delete(l); };

export const getDB = () => store.db;
export const getRole = () => store.role;
export const getAuth = () => store.auth;
export function getUser() {
  const u = store.auth.user, s = store.self, r = ROLE_AS[store.role] || {};
  return {
    name: (s && s.name) || (u && u.name) || '',
    role: (s && s.des) || r.title || '',
    loc: (s && s.loc) || '',
    label: r.label || '',
    id: (s && s.id) || (u && u.employeeId) || '',
    email: (u && u.email) || '',
  };
}

/* ── session (set by store/session.js) ── */
export function setAuth(status, user) {
  store.auth = { status, user: user || null };
  store.role = user ? ROLE_FROM_SERVER[user.role] || 'employee' : 'employee';
  if (!user) { store.db = emptyDB(); store.self = null; }
  emit();
}
export function setSelf(self) { store.self = self || null; emit(); }
export function setLoading(on) { store.loading = on; emit(); }

/* ── data ── */
export function setData(patch) { Object.assign(store.db, patch); emit(); }
export function clearData() { store.db = emptyDB(); store.self = null; emit(); }

// re-render on any change
export function useStore() {
  useSyncExternalStore(subscribe, () => store.version);
  return { db: store.db, role: store.role, user: getUser(), auth: store.auth, loading: store.loading };
}

// theme
export const effectiveTheme = () => document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
try { const t = localStorage.getItem(THEME_KEY); if (t) document.documentElement.dataset.theme = t; } catch (e) {}
export function toggleTheme() {
  const next = effectiveTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
  emit();
}
