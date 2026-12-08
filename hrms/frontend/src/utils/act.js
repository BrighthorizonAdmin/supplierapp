// Runs a change against the backend from a button (not a popup): shows the server's answer, reloads what changed,
// and never shows a success message unless the server confirmed it.
import { errorText } from '../api/client.js';
import { reload } from '../store/sync.js';
import { toast } from './ui.js';

export async function act(call, { reload: parts = [], ok } = {}) {
  try {
    const r = await call();
    if (parts.length) await reload(...parts);
    const msg = typeof ok === 'function' ? ok(r) : ok || (r && r.message);
    if (msg) toast(msg);
    return r || true;
  } catch (err) {
    toast(errorText(err));
    return null;
  }
}

// For popups: returns a Promise that resolves to the toast text (popup closes) or false (popup stays open, reason shown)
export async function submit(call, { reload: parts = [], ok } = {}) {
  const r = await call(); // errors propagate to Modal, which keeps the popup open and shows the reason
  if (parts.length) await reload(...parts);
  return typeof ok === 'function' ? ok(r) : ok || (r && r.message) || '';
}

// A form field the user must fill, checked before calling the server
export const need = (v, msg) => { if (!String(v ?? '').trim()) { toast(msg); return false; } return true; };
