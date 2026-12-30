const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../config/env');
const { error } = require('../utils/response');

/* A user made inactive (Masters → Salesperson switch, or User Management) is logged out on their next request:
 * their token is refused with 401, and the app then clears the session and opens the login page.
 * The active flag is read from the database at most once every 30 seconds per user (cached), so requests stay fast;
 * forgetActive(id) clears the cache right after a user is switched off or on. */
const ACTIVE_TTL = 30 * 1000;
const activeCache = new Map(); // userId -> { active, at }
const forgetActive = (id) => { if (id) activeCache.delete(String(id)); };

const isActiveUser = async (id) => {
  const key = String(id || '');
  const hit = activeCache.get(key);
  if (hit && Date.now() - hit.at < ACTIVE_TTL) return hit.active;
  const User = require('../modules/auth/model/User.model');
  const u = await User.findById(key).select('isActive').lean();
  const active = !!u && u.isActive !== false; // a deleted user is refused too
  activeCache.set(key, { active, at: Date.now() });
  if (activeCache.size > 5000) activeCache.clear();
  return active;
};

const authenticate = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return error(res, 'Access denied. No token provided.', 401);
  }

  const token = authHeader.split(' ')[1];

  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return error(res, 'Token has expired. Please log in again.', 401);
    }
    return error(res, 'Invalid token.', 401);
  }

  try {
    if (!(await isActiveUser(decoded.id))) {
      return error(res, 'Your account has been deactivated. Contact admin.', 401);
    }
  } catch (err) {
    // database not reachable: do not lock everyone out, carry on as before
  }

  req.user = {
    id: decoded.id,
    role: decoded.role,
    name: decoded.name,
    email: decoded.email,
    permissions: decoded.permissions || [],
  };

  next();
};

module.exports = { authenticate, forgetActive };
