const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../config/env');
const User = require('../modules/auth/model/User.model');

/**
 * Verifies a login token and that its account may still use it. A token stops
 * working at once when the user is deactivated or deleted, or when their password
 * changes, instead of staying valid until it expires.
 * Throws a jsonwebtoken error for a bad token; database errors pass through.
 */
const verifySession = async (token) => {
  const decoded = jwt.verify(token, JWT_SECRET);
  const user = await User.findById(decoded.id).select('isActive passwordChangedAt').lean();
  const passwordChangedAt = user?.passwordChangedAt
    ? Math.floor(new Date(user.passwordChangedAt).getTime() / 1000) // iat is in whole seconds
    : 0;
  if (!user || user.isActive === false || decoded.iat < passwordChangedAt) {
    const err = new jwt.JsonWebTokenError('Session revoked');
    err.accountInactive = !user || user.isActive === false;
    throw err;
  }
  return decoded;
};

module.exports = { verifySession };
