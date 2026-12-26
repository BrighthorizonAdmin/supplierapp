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
payroll.get('/payslips/:month/:employeeId/pdf', a(P.payslipPdf)); // HRM-011
payroll.get('/loans/mine', a(P.myLoans));
payroll.get('/loans', HR, a(P.listLoans));
payroll.post('/loans', HR, a(P.createLoan));
payroll.put('/loans/:loanId/emi', HR, a(P.changeEmi));        // HR-076
payroll.post('/loans/:loanId/pause', HR, a(P.pauseLoan));
payroll.post('/loans/:loanId/close', HR, a(P.closeLoan));
payroll.get('/settings', HR, a(P.getSettings));
payroll.put('/settings', ADMIN, a(P.updateSettings));
payroll.get('/settings/logo', HR, a(P.getLogo));        // letterhead logo (letters, F&F statement)
payroll.put('/settings/logo', ADMIN, a(P.setLogo));
payroll.delete('/settings/logo', ADMIN, a(P.removeLogo));
payroll.get('/pt-gaps', HR, a(P.getPtGaps));                         // HR-092
payroll.put('/pt-exemptions/:employeeId', HR, a(P.setPtExemption));
payroll.get('/runs', HR, a(P.listRuns));
payroll.post('/runs', HR, a(P.startRun));
payroll.get('/runs/:month', HR, a(P.getRun));
payroll.get('/runs/:month/variance', HR, a(P.variance));    // HR-077: changes against last month
payroll.post('/runs/:month/adjustments', HR, a(P.addAdjustment));
payroll.delete('/runs/:month/adjustments/:adjId', HR, a(P.removeAdjustment));
payroll.get('/runs/:month/tds-suggestions', HR, a(P.tdsSuggestions));        // HR-085: from the tax projection
payroll.post('/runs/:month/tds-suggestions/accept', HR, a(P.acceptTds));
payroll.post('/runs/:month/advance', HR, a(P.advance));        // steps 4 and 5 are checked as Admin-only inside
payroll.get('/runs/:month/register', HR, a(P.register));
// HR-061: loss of pay by employee for a month (approved LOP leave + unauthorised absences), as payroll counts it
payroll.get('/lop', HR, a(async (req, res) => {
  const month = String(req.query.month || '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ success: false, message: 'Month must look like 2027-01' });
  res.json({ success: true, ...(await require('../services/lopReport').build({ month })) });
}));
// HR-077: salary files for any bank (preview, make, history); company details, formats and cancelling are Admin only
const BX = require('../controllers/bankExportController');
payroll.get('/bank-formats', HR, a(BX.formats));
payroll.post('/bank-formats', ADMIN, a(BX.saveCustom));
payroll.put('/bank-formats/:key', ADMIN, a(BX.saveCustom));
payroll.put('/bank-formats/:key/setup', ADMIN, a(BX.saveSetup));
payroll.post('/bank-formats/:key/validation', ADMIN, a(BX.setValidation));
payroll.post('/bank-formats/:key/remove', ADMIN, a(BX.removeCustom));
payroll.get('/runs/:month/salary-file', HR, a(BX.preview));
payroll.post('/runs/:month/salary-file', HR, a(BX.generate));
payroll.get('/runs/:month/salary-files', HR, a(BX.history));
payroll.get('/salary-files/:id/file', HR, a(BX.download));
payroll.post('/salary-files/:id/cancel', ADMIN, a(BX.cancel));
payroll.post('/runs/:month/holds', HR, a(P.hold));
payroll.post('/runs/:month/holds/:employeeId/release', HR, a(P.release));

module.exports = { payroll };
