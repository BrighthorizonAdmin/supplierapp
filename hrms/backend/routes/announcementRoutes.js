const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect, authorize } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const { moduleGate } = require('../middleware/moduleGate');
const A = require('../controllers/announcementController');

const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const HR = authorize('ADMIN', 'HR');
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: Number(process.env.RATE_LIMIT_ANNOUNCEMENT_WRITES) || 600, standardHeaders: 'draft-7', legacyHeaders: false,
  skip: req => req.method === 'GET', message: { success: false, message: 'Too many changes in a short time. Please wait a few minutes.' },
});

/* /api/announcements – everyone reads what is meant for them; HR and Admin publish */
const announcements = express.Router();
announcements.use(protect, sanitize, writeLimiter, moduleGate('announcements', 'Announcements'));
announcements.get('/', a(A.list));
announcements.post('/', HR, a(A.create));
announcements.post('/read', a(A.markRead));
announcements.get('/celebrations', a(A.celebrations));   // HR-107: anniversaries (colleagues) and birthdays (own; HR/Admin all)
announcements.get('/:annId', a(A.getOne));
announcements.put('/:annId', HR, a(A.update));
announcements.delete('/:annId', HR, a(A.remove));
announcements.post('/:annId/pin', HR, a(A.pin));
announcements.get('/:annId/reads', HR, a(A.reads));

module.exports = { announcements };
