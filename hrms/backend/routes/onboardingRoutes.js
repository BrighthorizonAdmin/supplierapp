const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect, authorize } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const { moduleGate } = require('../middleware/moduleGate');
const O = require('../controllers/onboardingController');

const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const HR = authorize('ADMIN', 'HR');
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: Number(process.env.RATE_LIMIT_ONBOARDING_WRITES) || 600, standardHeaders: 'draft-7', legacyHeaders: false,
  skip: req => req.method === 'GET', message: { success: false, message: 'Too many changes in a short time. Please wait a few minutes.' },
});

/* /api/onboarding – Admin and HR manage; a manager sees their joiners and ticks the items they own; employees get 403 */
const onboarding = express.Router();
onboarding.use(protect, sanitize, writeLimiter, authorize('ADMIN', 'HR', 'MANAGER'), moduleGate('onboarding', 'Onboarding'));
onboarding.get('/', a(O.list));
onboarding.post('/', HR, a(O.create));
onboarding.get('/:obId', a(O.getOne));
onboarding.put('/:obId', HR, a(O.update));
onboarding.patch('/:obId/tasks/:index', a(O.tick));
onboarding.post('/:obId/complete', HR, a(O.complete));

module.exports = { onboarding };
