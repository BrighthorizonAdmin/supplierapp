const crypto = require('crypto');

/**
 * Checks the shared secret on server-to-server calls. Fails closed: when the
 * expected secret is not configured, or the header is missing, nothing gets in.
 * Hashing first gives equal lengths, so the comparison takes constant time.
 */
const secretMatches = (given, expected) => {
  if (typeof given !== 'string' || !given || !expected) return false;
  const digest = (v) => crypto.createHash('sha256').update(v).digest();
  return crypto.timingSafeEqual(digest(given), digest(expected));
};

/** Route guard: requireWebhookSecret('x-webhook-secret'). Never logs the secret. */
const requireWebhookSecret = (headerName) => (req, res, next) => {
  if (secretMatches(req.headers[headerName], process.env.DEALER_WEBHOOK_SECRET)) return next();
  console.warn('[Webhook] Unauthorized attempt from:', req.ip, req.originalUrl);
  return res.status(401).json({ success: false, message: 'Unauthorized' });
};

module.exports = { secretMatches, requireWebhookSecret };
