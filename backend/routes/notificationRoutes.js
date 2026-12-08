const express = require('express');
const { protect, authorize } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const N = require('../controllers/notificationController');
const { remind } = require('../controllers/reminderController');

const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* /api/notifications – your own notifications only */
const notifications = express.Router();
notifications.use(protect, sanitize);
notifications.get('/', a(N.list));
notifications.post('/read', a(N.markRead));
notifications.post('/remind', authorize('ADMIN', 'HR', 'MANAGER'), a(remind)); // the server works out who has to act

module.exports = { notifications };
