const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect, authorize } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const { moduleGate } = require('../middleware/moduleGate');
const H = require('../controllers/helpdeskController');

const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: Number(process.env.RATE_LIMIT_HELPDESK_WRITES) || 600, standardHeaders: 'draft-7', legacyHeaders: false,
  skip: req => req.method === 'GET', message: { success: false, message: 'Too many changes in a short time. Please wait a few minutes.' },
});

/* /api/helpdesk – everyone raises and follows their own requests; HR and Admin handle their queues (checked in the controller) */
const helpdesk = express.Router();
helpdesk.use(protect, sanitize, writeLimiter, moduleGate('helpdesk', 'Helpdesk'));
helpdesk.get('/categories', a(H.categories));
helpdesk.get('/assignees', authorize('ADMIN', 'HR'), a(H.assignees));
helpdesk.get('/tickets', a(H.list));
helpdesk.post('/tickets', a(H.create));
helpdesk.get('/tickets/:ticketId', a(H.getOne));
helpdesk.post('/tickets/:ticketId/comments', a(H.comment));
helpdesk.post('/tickets/:ticketId/assign', authorize('ADMIN', 'HR'), a(H.assign));
helpdesk.post('/tickets/:ticketId/status', a(H.setStatus));
helpdesk.post('/tickets/:ticketId/priority', authorize('ADMIN', 'HR'), a(H.setPriority)); // HR-115: the queue's team

module.exports = { helpdesk };
