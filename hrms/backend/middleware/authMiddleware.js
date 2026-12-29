const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Session = require('../models/Session');
const { COOKIE_NAME } = require('../services/session');
const SecuritySettings = require('../models/SecuritySettings');
const { blockedScreen } = require('../config/screens');

let idleCache = { at: 0, v: 30 };
async function idleMinutes() {
  if (Date.now() - idleCache.at < 10000) return idleCache.v;
  const s = await SecuritySettings.findById('security', 'sessionIdleMinutes').lean();
  idleCache = { at: Date.now(), v: (s && s.sessionIdleMinutes) || 30 };
  return idleCache.v;
}

/**
 * Verifies the JWT, checks its server-side session and attaches the logged-in user to req.user.
 * The token is read from the HttpOnly cookie (website) or from an
 * "Authorization: Bearer <token>" header (Postman and API clients).
 * A token whose session was revoked (logout, password reset) is rejected even before it expires.
 */
async function protect(req, res, next) {
  let token = null;
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) token = header.slice(7).trim();
  else if (req.cookies && req.cookies[COOKIE_NAME]) token = req.cookies[COOKIE_NAME];

  if (!token) return res.status(401).json({ success: false, message: 'Not authenticated. Please log in.' });

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    const expired = err.name === 'TokenExpiredError';
    return res.status(401).json({ success: false, message: expired ? 'Your session has expired. Please log in again.' : 'Invalid token. Please log in again.' });
  }

  try {
    const session = payload.sid ? await Session.findById(payload.sid) : null;
    if (!session || session.revokedAt || session.expiresAt <= new Date() || String(session.user) !== String(payload.sub)) {
      return res.status(401).json({ success: false, message: 'Your session has ended. Please log in again.' });
    }
    // sign out after inactivity (Users & access › session policy); last activity is recorded at most once a minute
    const idleMin = await idleMinutes(), now = Date.now(), seen = session.lastSeenAt ? session.lastSeenAt.getTime() : session.createdAt.getTime();
    if (now - seen > idleMin * 60000) {
      await Session.updateOne({ _id: session._id, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: 'inactive' } });
      await require('../services/push').forgetSession(session._id); // signed out: this device's push notifications stop (they come back after signing in)
      return res.status(401).json({ success: false, message: `You were signed out after ${idleMin} minutes of inactivity. Please log in again.` });
    }
    if (now - seen > 60000) await Session.updateOne({ _id: session._id }, { $set: { lastSeenAt: new Date(now) } });
    // Role and status always come from the database, never from the token or the request
    const user = await User.findById(payload.sub);
    if (!user) return res.status(401).json({ success: false, message: 'User no longer exists.' });
    if (!user.isActive) return res.status(403).json({ success: false, message: 'Your account is deactivated.' });
    // never continue without a role: checks further on would not know what this account may do
    if (!user.hasValidRole()) return res.status(403).json({ success: false, code: 'INVALID_ROLE', message: 'Your account has no valid role. Contact your HR administrator.' });
    req.user = user;
    req.session = session;
    // The role for this request: the session's chosen role if this user is allowed it in MongoDB, otherwise their main role
    req.role = session.activeRole && user.availableRoles().includes(session.activeRole) ? session.activeRole : user.role;
    // screens switched off for this one person (Users & access): their APIs answer 403
    const off = user.restrictions && user.restrictions.screensOff;
    if (off && off.length && req.role !== 'ADMIN') {
      const hit = blockedScreen(off, req.method, (req.originalUrl || '').split('?')[0]);
      if (hit) return res.status(403).json({ success: false, code: 'SCREEN_OFF', message: `${hit.label} is switched off for you. Ask your Admin.` });
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Role-based access control.
 * Usage: router.get('/payroll', protect, authorize('ADMIN', 'HR'), handler)
 */
function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ success: false, message: 'Not authenticated.' });
    if (allowedRoles.length && !allowedRoles.includes(req.role)) {
      return res.status(403).json({ success: false, message: 'You do not have permission to access this resource.' });
    }
    return next();
  };
}

module.exports = { protect, authorize };
