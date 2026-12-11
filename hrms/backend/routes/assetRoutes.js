const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect, authorize } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const { moduleGate } = require('../middleware/moduleGate');
const A = require('../controllers/assetController');

const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const ADMIN = authorize('ADMIN');
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: Number(process.env.RATE_LIMIT_ASSET_WRITES) || 600, standardHeaders: 'draft-7', legacyHeaders: false,
  skip: req => req.method === 'GET', message: { success: false, message: 'Too many changes in a short time. Please wait a few minutes.' },
});

/* /api/assets – Admin manages the inventory; everyone sees their own assets and can ask for one */
const assets = express.Router();
assets.use(protect, sanitize, writeLimiter, moduleGate('assets', 'Assets'));
assets.get('/mine', a(A.mine));
assets.post('/requests', a(A.request));
assets.get('/assigned', authorize('ADMIN', 'HR'), a(A.assigned)); // read-only, for exit clearance
assets.get('/', ADMIN, a(A.list));
assets.post('/', ADMIN, a(A.create));
assets.get('/:tag', a(A.getOne));
assets.put('/:tag', ADMIN, a(A.update));
assets.get('/:tag/history', ADMIN, a(A.history));
assets.post('/:tag/assign', ADMIN, a(A.assign));
assets.post('/:tag/return', ADMIN, a(A.returnAsset));
assets.post('/:tag/condition', ADMIN, a(A.condition));
assets.post('/:tag/repaired', ADMIN, a(A.repaired));
assets.post('/:tag/retire', ADMIN, a(A.retire));

module.exports = { assets };
