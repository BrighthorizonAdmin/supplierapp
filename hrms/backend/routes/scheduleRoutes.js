const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect, authorize } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const { moduleGate } = require('../middleware/moduleGate');
const SH = require('../controllers/shiftController');
const HO = require('../controllers/holidayController');

// Express 4 does not pass rejected promises to the error handler by itself
const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const HR = authorize('ADMIN', 'HR');
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: Number(process.env.RATE_LIMIT_SCHEDULE_WRITES) || 600, standardHeaders: 'draft-7', legacyHeaders: false,
  skip: req => req.method === 'GET', message: { success: false, message: 'Too many changes in a short time. Please wait a few minutes.' },
});
const base = () => { const r = express.Router(); r.use(protect, sanitize, writeLimiter); return r; };

/* /api/shifts – read-only shift definitions (attendance checks late arrival against them). The Shifts module itself was removed. */
const shifts = base();
shifts.get('/', a(SH.list));

/* /api/holidays */
const holidays = base();
holidays.use(moduleGate('holidays', 'Holidays'));
holidays.get('/', a(HO.list));
holidays.post('/', HR, a(HO.create));
holidays.put('/:holidayId', HR, a(HO.update));
holidays.delete('/:holidayId', HR, a(HO.remove));
holidays.post('/:holidayId/notify', HR, a(HO.notify));

/* /api/offices */
const offices = base();
offices.get('/', a(HO.listOffices));
offices.post('/', HR, a(HO.createOffice));
offices.put('/:name', HR, a(HO.updateOffice));

module.exports = { shifts, holidays, offices };
