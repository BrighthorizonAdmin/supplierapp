const express = require('express');
const rateLimit = require('express-rate-limit');
const sanitize = require('../middleware/sanitize');
const { uploadDoc } = require('../services/fileStore');
const P = require('../controllers/publicController');

// Express 4 does not pass rejected promises to the error handler by itself
const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const limit = (n, minutes, message) => rateLimit({ windowMs: minutes * 60 * 1000, limit: n, standardHeaders: 'draft-7', legacyHeaders: false, message: { success: false, message } });

/* /api/public – no sign-in. Rate limited per IP address. */
const pub = express.Router();
pub.get('/jobs', limit(Number(process.env.RATE_LIMIT_PUBLIC_READS) || 120, 15, 'Too many requests. Please wait a few minutes.'), a(P.jobs));
pub.post('/jobs/:jobId/apply', limit(Number(process.env.RATE_LIMIT_PUBLIC_APPLY) || 5, 60, 'Too many applications from this connection. Please try again in an hour.'), uploadDoc, sanitize, a(P.apply));

// offer accept link (HR-105): the token in the link is the only key
const R = require('../controllers/recruitmentController');
const offerLimit = limit(Number(process.env.RATE_LIMIT_PUBLIC_OFFER) || 60, 15, 'Too many requests. Please wait a few minutes.');
pub.get('/offers/:token', offerLimit, a(R.publicOffer));
pub.get('/offers/:token/letter.pdf', offerLimit, a(R.publicOfferLetter)); // HR-105: the candidate's offer letter
pub.post('/offers/:token/accept', offerLimit, express.json({ limit: '10kb' }), sanitize, a(R.publicDecide(true)));
pub.post('/offers/:token/decline', offerLimit, express.json({ limit: '10kb' }), sanitize, a(R.publicDecide(false)));

module.exports = { pub };
