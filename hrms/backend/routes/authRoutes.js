const express = require('express');
const rateLimit = require('express-rate-limit');
const auth = require('../controllers/authController');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

const limiter = (limit, message, extra = {}) => rateLimit({
  windowMs: 15 * 60 * 1000,
  limit,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message },
  ...extra,
});
const n = (name, def) => Number(process.env[name]) || def; // optional overrides in .env

// per IP, per 15 minutes
const loginLimiter = limiter(n('RATE_LIMIT_LOGIN', 10), 'Too many login attempts. Try again in 15 minutes.', { skipSuccessfulRequests: true });
const sendLimiter = limiter(n('RATE_LIMIT_OTP_SEND', 10), 'Too many codes requested. Try again in 15 minutes.');
const verifyLimiter = limiter(n('RATE_LIMIT_OTP_VERIFY', 30), 'Too many verification attempts. Try again in 15 minutes.');
const resetLimiter = limiter(n('RATE_LIMIT_RESET', 10), 'Too many password reset attempts. Try again in 15 minutes.');

// sign-in (email + password)
router.post('/login', loginLimiter, auth.login);
// second step when two-step verification is on (email code)
router.post('/login/verify', verifyLimiter, auth.verifyLogin);
router.post('/login/resend', sendLimiter, auth.resendLoginCode);

// forgot password: code by email or SMS, then a new password
router.post('/password/forgot', sendLimiter, auth.forgotPassword);
router.post('/password/resend', sendLimiter, auth.resendResetCode);
router.post('/password/verify', verifyLimiter, auth.verifyResetOtp);
router.post('/password/reset', resetLimiter, auth.resetPassword);

// session
router.post('/logout', auth.logout);
router.get('/me', protect, auth.me);
router.post('/switch-role', protect, auth.switchRole); // only for accounts with several roles (tester)

module.exports = router;
