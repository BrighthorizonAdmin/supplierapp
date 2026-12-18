const express = require('express');
const { protect, authorize } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const X = require('../controllers/taxController');
const { uploadDoc } = require('../services/fileStore');

const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const HR = authorize('ADMIN', 'HR');
const ADMIN = authorize('ADMIN');

/* /api/tax – HR-084 income tax: own declarations for everyone; review and window for HR / Admin; tax rules for Admin */
const tax = express.Router();
tax.use(protect, sanitize);
tax.get('/mine', a(X.mine));
tax.put('/mine', a(X.saveMine));
tax.post('/mine/proofs/:section', uploadDoc, a(X.uploadProof));
tax.get('/mine/proofs/:section/file', a(X.myProofFile));
tax.get('/mine/form16/:fy', a(X.form16)); // HR-085
tax.get('/form16/:fy', HR, a(X.form16List));                              // HR-085: who is due / issued
tax.post('/form16/:fy/issue', HR, a(X.issueForm16));                       // makes Part B / Form 130 from the frozen payslips
tax.post('/employees/:employeeId/form16/:fy/part-a', HR, uploadDoc, a(X.uploadPartA)); // Part A from TRACES
tax.get('/employees/:employeeId/form16/:fy', HR, a(X.employeeForm16));    // logged
tax.get('/projection', HR, a(X.projection));                               // HR-085: monthly TDS working
tax.put('/payroll-tds/:fy', ADMIN, a(X.setPayrollTds));                    // HR-085: payroll suggests TDS (needs Verified rules)
tax.get('/employees', HR, a(X.employees));
tax.get('/employees/:employeeId/proofs/:section/file', HR, a(X.proofFile));
tax.post('/employees/:employeeId/proofs/:section', HR, a(X.reviewProof));
tax.put('/employees/:employeeId/employer-nps', HR, a(X.setEmployerNps)); // 80CCD(2)
tax.put('/window', HR, a(X.setWindow));
tax.get('/rules', HR, a(X.listRules));
tax.put('/rules/:fy', ADMIN, a(X.saveRules));
tax.post('/rules/:fy/verify', ADMIN, a(X.verifyRules));
tax.post('/rules/:fy/withdraw', ADMIN, a(X.withdrawRules));
tax.get('/rules/:fy/preview', HR, a(X.preview));

module.exports = { tax };
