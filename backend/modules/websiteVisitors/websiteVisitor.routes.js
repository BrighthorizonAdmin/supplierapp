const express = require('express');
const rateLimit = require('express-rate-limit');
const { authenticate } = require('../../middlewares/auth.middleware');
const { authorize } = require('../../middlewares/rbac.middleware');
const c = require('./websiteVisitor.controller');

// Website visitors who accepted "Offers & notifications" cookies on buvvas.com.
//
// publicRouter → /api/website-visitors/public/*   called by the website, no login.
//   Mounted in server.js BEFORE the global /api rate limiter and body parser, so
//   website page views never use up the limit the supplier app's own users share.
// router       → /api/website-visitors/*          the supplier app's "Cookies" section.

// Per real visitor IP (first X-Forwarded-For hop when behind a proxy).
const clientKey = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip;

const publicLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: clientKey,
  validate: { xForwardedForHeader: false },
  message: { success: false, message: 'Too many requests' },
});

const publicRouter = express.Router();
publicRouter.use(publicLimiter, express.json({ limit: '20kb' }));
publicRouter.get('/push-key', c.pushKey);
publicRouter.post('/track', c.track);
publicRouter.post('/push-subscription', c.pushSubscription);
publicRouter.post('/withdraw', c.withdraw);

const router = express.Router();
router.use(authenticate);
router.get('/', authorize('visitors:read'), c.list);
router.post('/notify-all', authorize('visitors:write'), c.notifyAll);
router.post('/:id/notify', authorize('visitors:write'), c.notifyOne);
router.delete('/:id', authorize('visitors:write'), c.remove);

module.exports = { router, publicRouter };
