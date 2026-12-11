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

/* /api/shifts – every signed-in role; what each sees and may change is checked in the controller */
const shifts = base();
shifts.use(moduleGate('shifts', 'Shifts'));
shifts.get('/', a(SH.list));
shifts.post('/', HR, a(SH.create));
shifts.get('/roster', a(SH.roster));
shifts.post('/assign', HR, a(SH.assign));
shifts.post('/assign-team', HR, a(SH.assignTeam));
shifts.get('/history/:employeeId', a(SH.history));
shifts.get('/change-requests', a(SH.listRequests));
shifts.post('/change-requests', a(SH.requestChange));
shifts.post('/change-requests/:requestId/approve', HR, a(SH.approveRequest));
shifts.post('/change-requests/:requestId/reject', HR, a(SH.rejectRequest));
shifts.post('/change-requests/:requestId/cancel', a(SH.cancelRequest));
shifts.put('/:shiftId', HR, a(SH.update));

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
