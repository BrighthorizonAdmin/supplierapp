/**
 * Per-person sign-in rules (User.restrictions): login hours and trusted devices. Admin accounts are never limited.
 * A device is identified by a random id in a long-lived HttpOnly cookie (website) or the X-Device-Id header (API clients).
 * Every refusal is audit-logged; a refused new device is listed for Admin to allow.
 */
const crypto = require('crypto');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const inbox = require('./inbox');

const DEVICE_COOKIE = 'hrms_device';
const ID_RX = /^[A-Za-z0-9_-]{16,64}$/;
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MAX_DEVICES = 20;

/** The device id of this request; a new one is created (and set as a cookie) when the browser has none. */
function deviceId(req, res) {
  const h = String(req.headers['x-device-id'] || ''), c = req.cookies && req.cookies[DEVICE_COOKIE];
  if (ID_RX.test(h)) return (req._deviceId = h);
  if (ID_RX.test(String(c || ''))) return (req._deviceId = c);
  const id = req._deviceId = crypto.randomBytes(18).toString('base64url');
  res.cookie(DEVICE_COOKIE, id, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 2 * 365 * 86400000 });
  return id;
}

const label = req => {
  const ua = String(req.headers['user-agent'] || '');
  const os = /windows/i.test(ua) ? 'Windows' : /android/i.test(ua) ? 'Android' : /iphone|ipad/i.test(ua) ? 'iPhone' : /mac os/i.test(ua) ? 'Mac' : /linux/i.test(ua) ? 'Linux' : '';
  const br = /edg\//i.test(ua) ? 'Edge' : /chrome\//i.test(ua) ? 'Chrome' : /firefox\//i.test(ua) ? 'Firefox' : /safari\//i.test(ua) ? 'Safari' : /postman/i.test(ua) ? 'Postman' : ua ? ua.slice(0, 40) : 'Unknown';
  return [br, os].filter(Boolean).join(' on ');
};

async function refuse(req, user, why) {
  try { await AuditLog.create({ actor: user._id, actorName: user.name, actorRole: user.role, area: 'Security', action: `Sign-in refused: ${why}`, target: user.email, ip: req.ip }); } catch (e) { /* never block on the log */ }
}

/**
 * Checks the rules before a session is started. Returns null when sign-in may go ahead, otherwise the message to show.
 * A successful check also remembers the device (so "trusted devices" can be switched on later).
 */
async function checkSignIn(req, res, user) {
  if (user.role === 'ADMIN') return null;
  const r = user.restrictions || {}, now = new Date();
  const h = r.loginHours;
  if (h && h.days && h.days.length) {
    const day = DOW[now.getDay()], hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (!h.days.includes(day) || hm < h.from || hm >= h.to) {
      await refuse(req, user, `outside login hours (${day} ${hm})`);
      return `Sign-in is allowed ${h.days.join(', ')} ${h.from}–${h.to}`;
    }
  }
  const id = deviceId(req, res), known = ((r.devices && r.devices.known) || []).find(d => d.id === id);
  if (r.devices && r.devices.trustedOnly && !(known && known.allowed)) {
    if (!known) {
      await User.updateOne({ _id: user._id }, { $push: { 'restrictions.devices.known': { $each: [{ id, label: label(req), firstSeen: now, lastSeen: now, allowed: false }], $slice: -MAX_DEVICES } } });
      await inbox.toRoles(['ADMIN'], { email: 'new_device_alert', icon: 'shield-alert', text: `${user.name} tried to sign in from a new device (${label(req)}). Allow it in Users & access.`, link: 'admin-access' }).catch(() => {});
    } else await User.updateOne({ _id: user._id, 'restrictions.devices.known.id': id }, { $set: { 'restrictions.devices.known.$.lastSeen': now } });
    await refuse(req, user, `device not approved (${label(req)})`);
    return 'This account can sign in only from approved devices. Your Admin has been asked to allow this one.';
  }
  if (known) await User.updateOne({ _id: user._id, 'restrictions.devices.known.id': id }, { $set: { 'restrictions.devices.known.$.lastSeen': now } });
  else await User.updateOne({ _id: user._id }, { $push: { 'restrictions.devices.known': { $each: [{ id, label: label(req), firstSeen: now, lastSeen: now, allowed: true }], $slice: -MAX_DEVICES } } });
  return null;
}

module.exports = { checkSignIn, deviceId, DEVICE_COOKIE, DOW };
