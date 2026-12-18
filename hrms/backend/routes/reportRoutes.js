const express = require('express');
const { protect, authorize } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const R = require('../controllers/reportController');

const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* /api/reports – HR and Admin */
const reports = express.Router();
reports.use(protect, sanitize, authorize('ADMIN', 'HR'));
reports.get('/schedules', a(R.list));
reports.post('/schedules', a(R.create));
reports.delete('/schedules/:id', a(R.stop));
reports.post('/schedules/:id/run', a(R.runNow));
reports.get('/attendance-trend', a(R.attendanceTrend));
reports.get('/kpis', a(R.kpis));
reports.get('/:key.json', a(R.rows));   // HR-117: rows for the page
reports.get('/:key.csv', a(R.download));

module.exports = { reports };
