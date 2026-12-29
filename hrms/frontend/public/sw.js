/*
 * Buvvas HRMS service worker. It only shows push notifications and opens the right screen when one is tapped.
 * It caches nothing: pages and data always come fresh from the server.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(d.title || 'Buvvas HRMS', {
    body: d.body || 'You have a new notification',
    tag: d.tag || undefined, // the same notification twice replaces itself instead of stacking
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    data: { url: typeof d.url === 'string' && d.url.startsWith('/') ? d.url : '/#/hr-me' },
  }).then(() => self.clients.matchAll({ type: 'window' })).then(ws => ws.forEach(w => w.postMessage({ type: 'bv-push' }))));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data && event.notification.data.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = wins.find(w => new URL(w.url).origin === self.location.origin);
    if (open) { await open.focus(); open.postMessage({ type: 'bv-open', url }); return; }
    await self.clients.openWindow(url);
  })());
});

// the browser replaced the subscription: hand the new one to the server (signed-in cookie is sent with it)
self.addEventListener('pushsubscriptionchange', event => {
  const opts = event.oldSubscription && event.oldSubscription.options;
  if (!opts) return;
  event.waitUntil(self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: opts.applicationServerKey })
    .then(sub => fetch('/api/notifications/push/subscribe', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON() }) }))
    .catch(() => {}));
});
