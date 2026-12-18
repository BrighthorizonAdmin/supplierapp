const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect, authorize } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const { uploadCsv } = require('../services/fileStore');
const B = require('../controllers/biometricController');

const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const HR = authorize('ADMIN', 'HR');

/* /api/biometric – HR-048 biometric devices. Management: HR and Admin. The push address is for devices (own key, no sign-in). */
const biometric = express.Router();
const pushLimit = rateLimit({ windowMs: 60 * 1000, limit: Number(process.env.RATE_LIMIT_DEVICE_PUSH) || 120, standardHeaders: 'draft-7', legacyHeaders: false, message: { success: false, message: 'Too many requests from this device. Wait a minute.' } });
biometric.post('/push', pushLimit, sanitize, a(B.push));

biometric.use(protect, sanitize, HR);
biometric.get('/devices', a(B.list));
biometric.post('/devices', a(B.create));
biometric.put('/devices/:deviceId', a(B.update));
biometric.post('/devices/:deviceId/key', a(B.rotateKey));
biometric.get('/devices/:deviceId/users', a(B.users));
biometric.put('/devices/:deviceId/users', a(B.setUser));
biometric.post('/devices/:deviceId/import', uploadCsv, a(B.importFile));
biometric.get('/punches', a(B.punches));

module.exports = { biometric };
