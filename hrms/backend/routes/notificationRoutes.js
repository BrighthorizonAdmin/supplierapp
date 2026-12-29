const express = require('express');
const { protect, authorize } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const N = require('../controllers/notificationController');
const PC = require('../controllers/pushController');
const { remind, preview } = require('../controllers/reminderController');

const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* /api/notifications – your own notifications only */
const notifications = express.Router();
notifications.use(protect, sanitize);
notifications.get('/', a(N.list));
notifications.post('/read', a(N.markRead));
notifications.post('/remind/preview', authorize('ADMIN', 'HR', 'MANAGER'), a(preview)); // sends nothing: who else would get each reminder
notifications.post('/remind', authorize('ADMIN', 'HR', 'MANAGER'), a(remind)); // the server works out who has to act
// push devices and preferences: always the signed-in login's own (controllers/pushController.js)
notifications.get('/push/config', a(PC.config));
notifications.post('/push/subscribe', a(PC.subscribe));
notifications.get('/push/devices', a(PC.devices));
notifications.delete('/push/devices/:id', a(PC.removeDevice));
notifications.post('/push/unsubscribe', a(PC.unsubscribe));
notifications.post('/push/test', a(PC.test));
notifications.get('/prefs', a(PC.getPrefs));
notifications.put('/prefs', a(PC.setPrefs));

module.exports = { notifications };
