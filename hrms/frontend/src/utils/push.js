// Browser and phone push notifications for this device. Nothing here runs until the person turns notifications on
// (Notification settings): the browser's permission popup is only ever shown after that click, never on its own.
import { notificationsApi } from '../api/services.js';

const flagKey = uid => `bv-push:${uid}`; // this device has notifications on for this login (so they come back after signing in again)

/** { ok } or { ok: false, reason: 'insecure' | 'ios-install' | 'unsupported' } */
export function pushSupport() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (!window.isSecureContext) return { ok: false, reason: 'insecure' };
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return { ok: false, reason: ios && !standalone ? 'ios-install' : 'unsupported' };
  return { ok: true };
}
export const permission = () => ('Notification' in window ? Notification.permission : 'unsupported');

const keyBytes = s => { const b = (s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(b), c => c.charCodeAt(0)); };
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** The same short hash the server keeps, so this browser can find its own row in the device list. */
export async function hashOf(endpoint) { return b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint))).slice(0, 22); }

async function registration() { return navigator.serviceWorker.getRegistration('/'); }
export async function currentSubscription() {
  if (!pushSupport().ok) return null;
  const reg = await registration();
  return reg ? reg.pushManager.getSubscription() : null;
}
export async function currentHash() { const s = await currentSubscription(); return s ? hashOf(s.endpoint) : ''; }

/**
 * Turn notifications on for this device. Asks the browser for permission only if it has not been decided yet.
 * Throws Error with .code: unsupported | server | denied | dismissed
 */
export async function enablePush(uid, { silent = false } = {}) {
  const sup = pushSupport();
  const fail = code => Object.assign(new Error(code), { code });
  if (!sup.ok) throw fail(sup.reason);
  const cfg = await notificationsApi.pushConfig();
  if (!cfg.available || !cfg.publicKey) throw fail('server');
  let perm = Notification.permission;
  if (perm === 'denied') throw fail('denied');
  if (perm !== 'granted') {
    if (silent) throw fail('dismissed'); // never ask on our own
    perm = await Notification.requestPermission();
    if (perm !== 'granted') throw fail(perm === 'denied' ? 'denied' : 'dismissed');
  }
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  const key = keyBytes(cfg.publicKey);
  let sub = await reg.pushManager.getSubscription();
  // a subscription made with an older server key cannot receive anything: replace it
  if (sub && sub.options && sub.options.applicationServerKey && b64url(sub.options.applicationServerKey) !== b64url(key)) { await sub.unsubscribe().catch(() => {}); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const r = await notificationsApi.pushSubscribe(sub.toJSON());
  try { localStorage.setItem(flagKey(uid), '1'); } catch (e) { /* private mode */ }
  return r;
}

/** Turn notifications off on this device (the browser subscription and the server's row). */
export async function disablePushHere(uid) {
  try { localStorage.removeItem(flagKey(uid)); } catch (e) { /* private mode */ }
  const s = await currentSubscription();
  if (!s) return;
  const h = await hashOf(s.endpoint);
  await notificationsApi.pushUnsubscribe(h).catch(() => {});
  await s.unsubscribe().catch(() => {});
}

/**
 * After signing in: if this person had turned notifications on here before and the browser still allows them, reconnect quietly.
 * Signing out ends the session, and the server then stops pushing to this device until this runs again.
 */
export async function restorePush(uid) {
  try {
    if (!uid || localStorage.getItem(flagKey(uid)) !== '1' || !pushSupport().ok || Notification.permission !== 'granted') return;
    await enablePush(uid, { silent: true });
  } catch (e) { /* stays off; the settings show why */ }
}
