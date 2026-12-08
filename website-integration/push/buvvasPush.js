/* Buvvas website ↔ supplier-app visitor tracking + web push.
 * Copy into the buvvas.com website source (e.g. src/lib/buvvasPush.js).
 *
 * Usage (when the visitor accepts "Offers & notifications" in the cookie banner):
 *   import { initBuvvasVisitor, enableNotifications } from './lib/buvvasPush';
 *   initBuvvasVisitor({ apiBase: import.meta.env.VITE_SUPPLIER_API });   // on every page load after consent
 *   enableNotifications({ apiBase: ... });  // MUST be called from a click handler (e.g. "Allow notifications" button)
 *
 * apiBase = the supplier-app backend origin, e.g. https://api.example.com (no trailing slash).
 * buvvas.com must be listed in the backend's WEBSITE_ORIGINS (it is by default).
 */
const VISITOR_KEY = 'buvvas_visitor_id';
const PUBLIC = '/api/website-visitors/public';

export function getVisitorId() {
  let id = null;
  try { id = localStorage.getItem(VISITOR_KEY); } catch { /* storage blocked */ }
  if (!id || !/^[A-Za-z0-9-]{16,64}$/.test(id)) {
    id = crypto.randomUUID();
    try { localStorage.setItem(VISITOR_KEY, id); } catch { /* ignore */ }
  }
  return id;
}

/** Records the page view. Call on load and on each route change, only after consent. */
export async function trackPage({ apiBase, analytics = true, customer, newVisit = false } = {}) {
  const body = {
    visitorId: getVisitorId(),
    consent: { analytics },
    newVisit,
    page: { path: location.pathname + location.search, title: document.title },
    referrer: document.referrer || undefined,
    device: {
      language: navigator.language,
      screen: `${screen.width}x${screen.height}`,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
    customer,
  };
  const params = new URLSearchParams(location.search);
  if (params.get('utm_source')) {
    body.utm = { source: params.get('utm_source'), medium: params.get('utm_medium'), campaign: params.get('utm_campaign') };
  }
  try {
    await fetch(`${apiBase}${PUBLIC}/track`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true,
    });
  } catch { /* never break the site */ }
}

export async function initBuvvasVisitor(opts) {
  const fresh = !sessionStorage.getItem('buvvas_session');
  try { sessionStorage.setItem('buvvas_session', '1'); } catch { /* ignore */ }
  await trackPage({ ...opts, newVisit: fresh });
  // Already allowed earlier → make sure the subscription is registered (e.g. after key rotation).
  if ('Notification' in window && Notification.permission === 'granted') {
    enableNotifications(opts).catch(() => {});
  }
}

/** Asks for permission and registers the push subscription. Call from a user click. */
export async function enableNotifications({ apiBase } = {}) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('This browser does not support notifications.');
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications were blocked.');

  const keyRes = await fetch(`${apiBase}${PUBLIC}/push-key`);
  const keyJson = await keyRes.json();
  const publicKey = keyJson?.data?.publicKey ?? keyJson?.publicKey;
  if (!publicKey) throw new Error('Push is not configured on the server.');

  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;

  let sub = await reg.pushManager.getSubscription();
  const keyBytes = urlB64ToUint8Array(publicKey);
  // Subscription made with an old key → replace it.
  if (sub && sub.options?.applicationServerKey &&
      !sameBytes(new Uint8Array(sub.options.applicationServerKey), keyBytes)) {
    await sub.unsubscribe();
    sub = null;
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes });

  const visitorId = getVisitorId();
  // Lets the service worker re-subscribe on its own if the browser rotates the subscription.
  try {
    const cache = await caches.open('buvvas-push');
    await cache.put('/__push_config', new Response(JSON.stringify({ apiBase, visitorId, publicKey })));
  } catch { /* ignore */ }

  const res = await fetch(`${apiBase}${PUBLIC}/push-subscription`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ visitorId, subscription: sub.toJSON() }),
  });
  if (!res.ok) throw new Error('Could not save the subscription.');
  return true;
}

/** Visitor turned off "Offers & notifications": unsubscribe and delete their data. */
export async function withdrawConsent({ apiBase } = {}) {
  try {
    const reg = await navigator.serviceWorker?.getRegistration('/');
    const sub = await reg?.pushManager.getSubscription();
    await sub?.unsubscribe();
  } catch { /* ignore */ }
  await fetch(`${apiBase}${PUBLIC}/withdraw`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ visitorId: getVisitorId() }),
  }).catch(() => {});
  try { localStorage.removeItem(VISITOR_KEY); } catch { /* ignore */ }
}

function urlB64ToUint8Array(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
function sameBytes(a, b) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
