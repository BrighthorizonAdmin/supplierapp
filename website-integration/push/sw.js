/* Buvvas web-push service worker.
 * Deploy at the WEBSITE ROOT so it is served as https://buvvas.com/sw.js
 * (for Vite: put this file in the website's `public/` folder).
 * Must be same-origin as the page — it cannot be served from storage.googleapis.com.
 *
 * Payload sent by the supplier-app backend: { title, body, url }
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }

  const title = data.title || 'Buvvas';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    icon: '/favicon.png',      // change to an existing icon on the site
    badge: '/favicon.png',
    data: { url: data.url || 'https://buvvas.com/' },
    requireInteraction: false,
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || 'https://buvvas.com/';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url === url && 'focus' in c) return c.focus();
    }
    return self.clients.openWindow(url);
  })());
});

// Browser rotated the subscription — re-register it with the backend.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    const cfg = await (await caches.open('buvvas-push')).match('/__push_config');
    if (!cfg) return;
    const { apiBase, visitorId, publicKey } = await cfg.json();
    const sub = await self.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlB64ToUint8Array(publicKey),
    });
    await fetch(`${apiBase}/api/website-visitors/public/push-subscription`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId, subscription: sub.toJSON() }),
    });
  })());
});

function urlB64ToUint8Array(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
