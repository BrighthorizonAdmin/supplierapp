const { verifySession } = require('./session');
const { error } = require('../utils/response');

const authenticate = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return error(res, 'Access denied. No token provided.', 401);
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = await verifySession(token);
    req.user = {
      id: decoded.id,
      role: decoded.role,
      name: decoded.name,
      email: decoded.email,
      permissions: decoded.permissions || [],
    };
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return error(res, 'Token has expired. Please log in again.', 401);
    }
    if (err.name !== 'JsonWebTokenError' && err.name !== 'NotBeforeError') return next(err);
    return error(res, err.accountInactive ? 'Your account has been deactivated. Contact admin.' : 'Invalid token.', 401);
  }
  next();
};

module.exports = { authenticate };
