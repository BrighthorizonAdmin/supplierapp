const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect, authorize } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const { moduleGate } = require('../middleware/moduleGate');
const C = require('../controllers/claimController');
const { uploadDoc } = require('../services/fileStore');

const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: Number(process.env.RATE_LIMIT_CLAIM_WRITES) || 600, standardHeaders: 'draft-7', legacyHeaders: false,
  skip: req => req.method === 'GET', message: { success: false, message: 'Too many changes in a short time. Please wait a few minutes.' },
});

/* /api/claims – every signed-in role; who may see or decide which claim is checked in the controller */
const claims = express.Router();
claims.use(protect, sanitize, writeLimiter, moduleGate('claims', 'Reimbursements'));
claims.get('/policy', a(C.policy));
claims.get('/pay-months', authorize('ADMIN', 'HR'), a(C.payMonths)); // HR-089
claims.get('/', a(C.list));
claims.post('/', uploadDoc, a(C.create));            // multipart: category, date, amount, description + file
claims.get('/:claimId', a(C.getOne));
claims.get('/:claimId/receipt', a(C.receipt));
claims.post('/:claimId/withdraw', a(C.withdraw));
claims.post('/:claimId/approve', a(C.approve));
claims.post('/:claimId/reject', a(C.reject));
claims.post('/:claimId/pay', authorize('ADMIN', 'HR'), a(C.pay));

module.exports = { claims };
