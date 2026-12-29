/**
 * Push notification devices and notification preferences of the signed-in login. Every route acts on req.user only:
 * nobody can see, add or remove another person's devices or preferences. Endpoints and keys are never returned.
 */
const PushSubscription = require('../models/PushSubscription');
const NotificationPref = require('../models/NotificationPref');
const P = require('../services/push');
const T = require('../services/teamScope');
const S = require('../services/employeeService'); // S.audit(req, area, action, target)

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const MAX_DEVICES = 10;
const B64URL = /^[A-Za-z0-9_-]+$/;

function deviceLabel(ua) {
  const u = String(ua || '');
  const os = /iPhone|iPad/.test(u) ? (/iPad/.test(u) ? 'iPad' : 'iPhone') : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'Windows' : /Mac OS X/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : 'Device';
  const br = /Edg\//.test(u) ? 'Edge' : /OPR\//.test(u) ? 'Opera' : /SamsungBrowser/.test(u) ? 'Samsung Internet' : /Firefox\//.test(u) ? 'Firefox' : /Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : 'Browser';
  return `${br} on ${os}`;
}
// push services (Google, Mozilla, Apple, Microsoft) are always https
function endpointOk(e) {
  try { return new URL(e).protocol === 'https:'; } catch { return false; }
}

/** GET /api/notifications/push/config – whether this server can push, and its public key */
exports.config = async (req, res) => ok(res, { available: P.configured(), publicKey: P.publicKey() });

/** POST /api/notifications/push/subscribe { subscription: { endpoint, keys: { p256dh, auth } }, label? } – this device, for me */
exports.subscribe = async (req, res) => {
  if (!P.configured()) return T.fail(res, 503, 'Push notifications are not set up on this server.');
  const sub = (req.body || {}).subscription || {}, keys = sub.keys || {};
  const errs = [];
  if (typeof sub.endpoint !== 'string' || sub.endpoint.length > 1000 || !endpointOk(sub.endpoint)) errs.push(['subscription', 'Not a valid push subscription']);
  if (typeof keys.p256dh !== 'string' || !B64URL.test(keys.p256dh) || keys.p256dh.length < 80 || keys.p256dh.length > 100) errs.push(['subscription', 'Not a valid push subscription key']);
  if (typeof keys.auth !== 'string' || !B64URL.test(keys.auth) || keys.auth.length < 16 || keys.auth.length > 40) errs.push(['subscription', 'Not a valid push subscription secret']);
  if (errs.length) return T.bad(res, errs);
  const hash = P.hashEndpoint(sub.endpoint), label = deviceLabel(req.headers['user-agent']);
  // one row per browser: signing in as someone else on the same browser moves the device to that login
  const row = await PushSubscription.findOneAndUpdate(
    { endpoint: sub.endpoint },
    { $set: { user: req.user._id, sid: req.session ? req.session._id : undefined, endpointHash: hash, keys: { p256dh: keys.p256dh, auth: keys.auth }, label, failures: 0 }, $setOnInsert: { createdAt: new Date() } },
    { upsert: true, new: true }
  );
  // at most 10 devices per login: the oldest go
  const mine = await PushSubscription.find({ user: req.user._id }, '_id').sort({ createdAt: -1 }).lean();
  if (mine.length > MAX_DEVICES) await PushSubscription.deleteMany({ _id: { $in: mine.slice(MAX_DEVICES).map(m => m._id) } });
  await S.audit(req, 'Notifications', `Turned on notifications on ${label}`, String(row._id));
  ok(res, { message: `Notifications are on for ${label}`, device: { id: String(row._id), label, endpointHash: hash } }, 201);
};

/** GET /api/notifications/push/devices – my devices */
exports.devices = async (req, res) => {
  const rows = await PushSubscription.find({ user: req.user._id }).sort({ createdAt: -1 }).lean();
  ok(res, { items: rows.map(r => ({ id: String(r._id), label: r.label, endpointHash: r.endpointHash, added: r.createdAt, lastDelivered: r.lastOkAt })) });
};

/** DELETE /api/notifications/push/devices/:id – remove one of my devices */
exports.removeDevice = async (req, res) => {
  if (!/^[a-f0-9]{24}$/.test(String(req.params.id))) return T.fail(res, 404, 'No such device.');
  const r = await PushSubscription.findOneAndDelete({ _id: req.params.id, user: req.user._id }).lean();
  if (!r) return T.fail(res, 404, 'No such device.'); // someone else's device looks the same as a missing one
  await S.audit(req, 'Notifications', `Removed notifications from ${r.label}`, String(r._id));
  ok(res, { message: `${r.label} removed. It gets no more notifications.` });
};

/** POST /api/notifications/push/unsubscribe { endpointHash } – this browser, when it turns notifications off or signs out */
exports.unsubscribe = async (req, res) => {
  const h = String((req.body || {}).endpointHash || '');
  if (!B64URL.test(h) || h.length > 40) return T.bad(res, [['endpointHash', 'Missing']]);
  const r = await PushSubscription.deleteMany({ user: req.user._id, endpointHash: h });
  ok(res, { message: r.deletedCount ? 'Notifications are off on this device' : 'This device had no notifications', removed: r.deletedCount });
};

const lastTest = new Map();
/** POST /api/notifications/push/test – a test notification to my own devices (at most one every 15 seconds) */
exports.test = async (req, res) => {
  const k = String(req.user._id), now = Date.now();
  if (now - (lastTest.get(k) || 0) < 15000) return T.fail(res, 429, 'Wait a few seconds before sending another test.');
  lastTest.set(k, now);
  if (!await PushSubscription.exists({ user: req.user._id })) return T.fail(res, 400, 'No device has notifications on yet.');
  const n = await P.sendToUsers([req.user._id], { text: 'Test notification: notifications work on this device.', link: 'hr-me', category: 'general', title: 'Buvvas HRMS · test' }, { force: true });
  ok(res, { message: n ? `Sent to ${n} device${n === 1 ? '' : 's'}` : 'No device accepted it. Check the device list.', delivered: n });
};

function prefsOut(p) {
  const pref = p || {};
  return {
    pushEnabled: pref.pushEnabled !== false,
    categories: P.CATEGORIES.map(([key, label, essential]) => ({ key, label, essential, inApp: essential || !(pref.inAppOff || []).includes(key), push: essential || !(pref.pushOff || []).includes(key) })),
  };
}
/** GET /api/notifications/prefs */
exports.getPrefs = async (req, res) => ok(res, prefsOut(await NotificationPref.findOne({ user: req.user._id }).lean()));

/** PUT /api/notifications/prefs { pushEnabled?, categories?: { key: { inApp?, push? } } } – essential categories cannot be switched off */
exports.setPrefs = async (req, res) => {
  const b = req.body || {}, cur = (await NotificationPref.findOne({ user: req.user._id }).lean()) || {};
  const inAppOff = new Set(cur.inAppOff || []), pushOff = new Set(cur.pushOff || []), errs = [];
  if (b.pushEnabled !== undefined && typeof b.pushEnabled !== 'boolean') errs.push(['pushEnabled', 'On or off']);
  for (const [key, v] of Object.entries(b.categories && typeof b.categories === 'object' ? b.categories : {})) {
    const c = P.CATEGORIES.find(x => x[0] === key);
    if (!c) { errs.push(['categories', `Unknown category: ${key}`]); continue; }
    for (const [ch, set] of [['inApp', inAppOff], ['push', pushOff]]) {
      if (v[ch] === undefined) continue;
      if (typeof v[ch] !== 'boolean') { errs.push(['categories', `${c[1]}: on or off`]); continue; }
      if (c[2] && v[ch] === false) { errs.push(['categories', `${c[1]} cannot be switched off`]); continue; }
      if (v[ch]) set.delete(key); else set.add(key);
    }
  }
  if (errs.length) return T.bad(res, errs);
  const doc = await NotificationPref.findOneAndUpdate({ user: req.user._id }, { $set: { pushEnabled: b.pushEnabled === undefined ? cur.pushEnabled !== false : b.pushEnabled, inAppOff: [...inAppOff], pushOff: [...pushOff], updatedAt: new Date() } }, { upsert: true, new: true }).lean();
  ok(res, { message: 'Notification settings saved', ...prefsOut(doc) });
};
