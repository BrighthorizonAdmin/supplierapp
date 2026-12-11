// Sign-in state, driven only by the backend session (HttpOnly cookie):
//   restoreSession()  on page load: GET /api/auth/me decides whether the user is signed in (survives a refresh)
//   signIn()          POST /api/auth/login, then /api/auth/me for the role in use, then loads the data
//   signOut()         POST /api/auth/logout (server revokes the session), then clears everything in memory
// Passwords, codes and tokens are never stored in the browser; the role always comes from the server.
import { authApi } from '../api/services.js';
import { setUnauthorizedHandler } from '../api/client.js';
import { store, setAuth, clearData, setData, getDB } from './store.js';
import { loadAll } from './sync.js';
import { ROLE_FROM_SERVER } from '../data/constants.js';
import { closeModal, toast } from '../utils/ui.js';
import { navigate } from '../utils/nav.js';

/** Where each role lands after sign-in (docs/ROLE_PERMISSIONS.md §1). */
export const homeRoute = () => (store.role === 'employee' ? '/hr-me' : '/hr-dashboard');

// modules Admin switched off for this role (Users & access) and the inactivity sign-out time, as the server says
function applyMe(d) { setData({ modulesOff: d.modulesOff || [], screensOff: d.screensOff || [], settings: { ...getDB().settings, idle: d.sessionIdleMinutes || 30 } }); }

export async function restoreSession() {
  try {
    const d = await authApi.me();
    applyMe(d);
    setAuth('in', d.user);
    await loadAll();
  } catch (err) {
    setAuth('out', null);
    if (err.status === 0) toast(err.message); // server not running: say so on the sign-in page
  }
}

export async function signIn(email, password, remember) {
  if (pendingLogout) await pendingLogout;
  const r = await authApi.login(email, password, remember);
  // two-step verification is on: no session yet, the page asks for the emailed code (nothing is stored in the browser)
  if (r && r.mfaRequired) return { mfa: r.challenge, message: r.message };
  return finishSignIn();
}

/** After the password (and, when required, the emailed code): the role in use for this session, as the server resolved it. */
export async function finishSignIn() {
  const d = await authApi.me();
  applyMe(d);
  setAuth('in', d.user);
  await loadAll();
  return d.user;
}

let pendingLogout = null;
export function signOut(message) {
  if (store.auth.status !== 'in' && !pendingLogout) { setAuth('out', null); return Promise.resolve(); }
  closeModal();
  setAuth('out', null);
  clearData();
  pendingLogout = authApi.logout().catch(() => {}).finally(() => { pendingLogout = null; });
  // replace the history entry so Back does not reopen a protected page with stale data
  navigate('/login', { replace: true });
  if (message) setTimeout(() => toast(message), 60);
  return pendingLogout;
}

/** Accounts with several roles in MongoDB (the tester account) may switch; the server checks every switch. */
export async function switchRole(key) {
  const role = Object.entries(ROLE_FROM_SERVER).find(([, v]) => v === key);
  if (!role) return;
  const d = await authApi.switchRole(role[0]);
  applyMe(await authApi.me());
  setAuth('in', d.user);
  clearData();
  await loadAll();
  return d.user;
}

// any 401 from a protected API call: the session ended (expired, revoked, signed out elsewhere)
setUnauthorizedHandler(() => {
  if (store.auth.status === 'in') signOut('Your session has ended. Please sign in again.');
});
