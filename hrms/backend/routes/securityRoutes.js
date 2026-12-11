const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { protect, authorize } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const { moduleGate } = require('../middleware/moduleGate');
const X = require('../controllers/securityController');

const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const ADMIN = authorize('ADMIN');
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: Number(process.env.RATE_LIMIT_SECURITY_WRITES) || 300, standardHeaders: 'draft-7', legacyHeaders: false,
  skip: req => req.method === 'GET', message: { success: false, message: 'Too many changes in a short time. Please wait a few minutes.' },
});
// a backup file for restore: JSON only, up to BACKUP_MAX_MB (default 50)
const backupUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: (Number(process.env.BACKUP_MAX_MB) || 50) * 1048576, files: 1 } }).single('file');
const upload = (req, res, next) => backupUpload(req, res, err => (err ? res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ success: false, message: err.code === 'LIMIT_FILE_SIZE' ? 'The backup file is too large.' : 'Send the backup in the field named "file".' }) : next()));

/* /api/security – Data & security. Admin; HR only the overtime threshold (CSV import lives at /api/employees/import/*) */
const security = express.Router();
security.use(protect, sanitize, writeLimiter, authorize('ADMIN', 'HR'), moduleGate('data', 'Data & security'));
security.get('/settings', a(X.getSettings));
security.put('/settings', a(X.updateSettings));            // HR: overtime only (checked inside)
security.post('/mfa/test', ADMIN, a(X.mfaTest));
security.post('/mfa/test/verify', ADMIN, a(X.mfaTestVerify));
security.get('/backup', ADMIN, a(X.backup));
security.post('/restore/preview', ADMIN, upload, a(X.restorePreview));
security.post('/restore/:restoreId/commit', ADMIN, a(X.restoreCommit));
security.get('/access-review', ADMIN, a(X.accessReview));
security.post('/access-review/:userId/confirm', ADMIN, a(X.confirmAccess));
security.post('/users/:userId/deactivate', ADMIN, a(X.setActive(false)));
security.post('/users/:userId/activate', ADMIN, a(X.setActive(true)));
security.get('/retention', ADMIN, a(X.retention));
security.post('/anonymise/:employeeId', ADMIN, a(X.anonymise));
security.get('/exports', ADMIN, a(X.exports));
const JC = require('../controllers/jobsController');
security.get('/jobs', ADMIN, a(JC.list));                    // scheduled jobs and their recent runs
security.put('/jobs/:name', ADMIN, a(JC.update));
security.post('/jobs/:name/run', ADMIN, a(JC.runNow));

module.exports = { security };
