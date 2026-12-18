const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect, authorize } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const A = require('../controllers/accessController');

const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: Number(process.env.RATE_LIMIT_ACCESS_WRITES) || 300, standardHeaders: 'draft-7', legacyHeaders: false,
  skip: req => req.method === 'GET', message: { success: false, message: 'Too many changes in a short time. Please wait a few minutes.' },
});

/* /api/access – Users & access: Admin only */
const access = express.Router();
access.use(protect, sanitize, writeLimiter, authorize('ADMIN'));
access.get('/users', a(A.listUsers));
access.post('/users/invite', a(A.invite));
access.put('/users/:userId', a(A.updateUser));
access.put('/users/:userId/role', a(A.setRole));
access.put('/users/:userId/employee', a(A.setEmployee));
access.post('/users/:userId/deactivate', a(A.setActive(false)));
access.post('/users/:userId/activate', a(A.setActive(true)));
access.delete('/users/:userId', a(A.removeUser));
access.get('/users/:userId/activity', a(A.activity));
access.get('/users/:userId/restrictions', a(A.getRestrictions));      // screens off, login hours, devices for one person
access.put('/users/:userId/restrictions', a(A.setRestrictions));
access.post('/users/:userId/devices/:deviceId/allow', a(A.allowDevice));
access.delete('/users/:userId/devices/:deviceId', a(A.removeDevice));
access.get('/sessions', a(A.listSessions));
access.post('/sessions/revoke-others', a(A.revokeOthers));
access.post('/sessions/:sessionId/revoke', a(A.revoke));
access.get('/permissions', a(A.getPermissions));
access.put('/permissions', a(A.setPermission));
access.get('/session-policy', a(A.getPolicy));
access.put('/session-policy', a(A.setPolicy));

module.exports = { access };
