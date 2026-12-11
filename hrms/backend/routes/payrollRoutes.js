const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect, authorize } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const { moduleGate } = require('../middleware/moduleGate');
const P = require('../controllers/payrollController');

const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const HR = authorize('ADMIN', 'HR');
const ADMIN = authorize('ADMIN');
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: Number(process.env.RATE_LIMIT_PAYROLL_WRITES) || 600, standardHeaders: 'draft-7', legacyHeaders: false,
  skip: req => req.method === 'GET', message: { success: false, message: 'Too many changes in a short time. Please wait a few minutes.' },
});

/* /api/payroll – HR and Admin run payroll (Finance approval, payment, bank file and settings: Admin); everyone their own payslips */
const payroll = express.Router();
// own payslips and loans stay open even when Payroll is switched off for a role
payroll.use(protect, sanitize, writeLimiter, moduleGate('payroll', 'Payroll', { except: ['/payslips', '/loans/mine'] }));
payroll.get('/payslips/mine', a(P.myPayslips));
payroll.get('/payslips/:month/:employeeId', a(P.payslip));
payroll.get('/loans/mine', a(P.myLoans));
payroll.get('/loans', HR, a(P.listLoans));
payroll.post('/loans', HR, a(P.createLoan));
payroll.get('/settings', HR, a(P.getSettings));
payroll.put('/settings', ADMIN, a(P.updateSettings));
payroll.get('/runs', HR, a(P.listRuns));
payroll.post('/runs', HR, a(P.startRun));
payroll.get('/runs/:month', HR, a(P.getRun));
payroll.post('/runs/:month/adjustments', HR, a(P.addAdjustment));
payroll.delete('/runs/:month/adjustments/:adjId', HR, a(P.removeAdjustment));
payroll.post('/runs/:month/advance', HR, a(P.advance));        // steps 4 and 5 are checked as Admin-only inside
payroll.get('/runs/:month/register', HR, a(P.register));
payroll.get('/runs/:month/bank-file', ADMIN, a(P.bankFile));      // ?released=1: salaries released after payment
payroll.post('/runs/:month/holds', HR, a(P.hold));
payroll.post('/runs/:month/holds/:employeeId/release', HR, a(P.release));

module.exports = { payroll };
