// Popups and toasts can be opened from anywhere (pages, actions). The hosts in App render them.
import { useSyncExternalStore } from 'react';

const ui = { modal: null, toast: null, v: 0 };
const ls = new Set();
const emit = () => { ui.v++; ls.forEach(l => l()); };
let toastT;

export function openModal(element) { ui.modal = element; emit(); }
export function closeModal() { if (ui.modal) { ui.modal = null; emit(); } }
/** Touch screens have no hover: a tap shows the same text as the hover tooltip. Does nothing with a mouse. */
export const touchScreen = () => typeof matchMedia === 'function' && matchMedia('(hover: none)').matches;
export const tapTip = text => () => { if (text && touchScreen()) toast(text); };
export function toast(msg) { ui.toast = { msg, id: Date.now() }; emit(); clearTimeout(toastT); toastT = setTimeout(() => { ui.toast = null; emit(); }, 2800); }
export function useUI() { useSyncExternalStore(l => { ls.add(l); return () => ls.delete(l); }, () => ui.v); return ui; }

// Remembered page choices (tabs, filters), like state.ui in the original: kept while the app is open.
const keys = {};
export function setUiKey(k, v) { keys[k] = v; emit(); }
export function useUiKey(k, def) { useUI(); return [k in keys ? keys[k] : def, v => setUiKey(k, v)]; }
