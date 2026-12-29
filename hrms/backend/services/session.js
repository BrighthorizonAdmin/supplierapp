const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const Session = require('../models/Session');
const User = require('../models/User');

const COOKIE_NAME = 'bv_token';

// Parses JWT_EXPIRES_IN values such as "8h", "30m", "7d" or a number of seconds into milliseconds.
function expiresInMs(value) {
  const m = /^(\d+)\s*([smhd]?)$/.exec(String(value).trim());
  if (!m) return 8 * 60 * 60 * 1000;
  const unit = { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[m[2]];
  return Number(m[1]) * unit * 1000;
}
const ttlMs = () => expiresInMs(process.env.JWT_EXPIRES_IN || '8h');

function cookieOptions(remember) {
  const opts = {
    httpOnly: true, // not readable from page JavaScript, so XSS cannot steal the token
    secure: process.env.NODE_ENV === 'production', // HTTPS only in production
    sameSite: 'lax', // not sent on cross-site POSTs, which blocks basic CSRF
    path: '/',
  };
  // "Keep me signed in": a persistent cookie. Otherwise a session cookie that the browser drops on close.
  if (remember) opts.maxAge = ttlMs();
  return opts;
}

/** Creates a server-side session, sets the HttpOnly cookie and returns the JWT. */
async function startSession(req, res, user, { remember, method = 'password' }) {
  const sid = crypto.randomBytes(18).toString('base64url');
  await Session.create({
    _id: sid, user: user._id, method,
    ip: req.ip, userAgent: String(req.headers['user-agent'] || '').slice(0, 300), deviceId: req._deviceId,
    expiresAt: new Date(Date.now() + ttlMs()),
  });
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
  const token = jwt.sign({ sub: user._id.toString(), sid }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '8h' });
  res.cookie(COOKIE_NAME, token, cookieOptions(Boolean(remember)));
  return token;
}

function clearAuthCookie(res) {
  const { maxAge, ...opts } = cookieOptions(false);
  res.clearCookie(COOKIE_NAME, opts);
}

/** Reads the session id from a token without failing on expiry (used by logout). */
function sidFromToken(token) {
  try { return jwt.verify(token, process.env.JWT_SECRET, { ignoreExpiration: true }).sid || null; } catch (e) { return null; }
}

// an ended session also stops push notifications to the device it turned them on for (services/push.js)
const revokeSession = async (sid, reason) => { const r = await Session.updateOne({ _id: sid, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: reason } }); await require('./push').forgetSession(sid); return r; };
const revokeAllForUser = async (userId, reason) => { const r = await Session.updateMany({ user: userId, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: reason } }); await require('./push').forgetUser(userId); return r; };

module.exports = { COOKIE_NAME, cookieOptions, startSession, clearAuthCookie, sidFromToken, revokeSession, revokeAllForUser };
