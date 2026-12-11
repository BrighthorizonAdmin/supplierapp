const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect, authorize } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const E = require('../controllers/employeeController');
const D = require('../controllers/documentController');
const C = require('../controllers/correctionController');
const I = require('../controllers/importController');
const X = require('../controllers/exitController');
const P = require('../controllers/policyController');
const { uploadDoc, uploadProof, uploadCsv } = require('../services/fileStore');

// Express 4 does not pass rejected promises to the error handler by itself
const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const HR = authorize('ADMIN', 'HR');

// Changes (not reads) per IP per 15 minutes
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: Number(process.env.RATE_LIMIT_EMPLOYEE_WRITES) || 600, standardHeaders: 'draft-7', legacyHeaders: false,
  skip: req => req.method === 'GET', message: { success: false, message: 'Too many changes in a short time. Please wait a few minutes.' },
});

/* /api/employees */
const employees = express.Router();
employees.use(protect, sanitize, writeLimiter);
employees.get('/', a(E.list));
employees.get('/sync', a(E.sync));
employees.get('/me', a(E.me));
employees.get('/meta', a(E.meta));
employees.put('/meta', HR, a(E.updateMeta));
employees.post('/bulk', HR, a(E.bulkUpdate));
employees.post('/import/preview', HR, uploadCsv, a(I.preview));
employees.post('/import/:importId/commit', HR, a(I.commit));
employees.post('/', HR, a(E.create));
employees.get('/:id', a(E.getOne));
employees.put('/:id', HR, a(E.update));
employees.patch('/:id/self', a(E.selfUpdate));
employees.put('/:id/photo', a(E.setPhoto));
employees.post('/:id/deactivate', HR, a(E.deactivate));
employees.post('/:id/reactivate', HR, a(E.reactivate));
employees.get('/:id/history', a(E.history));
employees.post('/:id/notes', HR, a(E.addNote));
employees.delete('/:id/notes/:noteId', HR, a(E.deleteNote));
employees.post('/:id/changes', HR, a(E.changeEmployment));
employees.post('/:id/salary-revisions', HR, a(E.salaryRevision));
employees.put('/:id/salary-structure', HR, a(E.salaryStructure));
employees.put('/:id/leave-policy', HR, a(E.leavePolicy));
employees.post('/:id/probation', a(E.probation));
employees.get('/:id/documents', a(D.list));
employees.post('/:id/documents', uploadDoc, a(D.upload));
employees.post('/:id/corrections', uploadProof, a(C.create));
employees.post('/:id/exit', HR, a(X.create));

/* /api/documents */
const documents = express.Router();
documents.use(protect, sanitize, writeLimiter);
documents.get('/:docId/download', a(D.download));
documents.get('/:docId/versions/:v/download', a(D.download));
documents.put('/:docId/file', uploadDoc, a(D.replace));
documents.delete('/:docId', HR, a(D.remove));
documents.post('/:docId/remind', HR, a(P.remindExpiry));

/* /api/corrections */
const corrections = express.Router();
corrections.use(protect, sanitize, writeLimiter);
corrections.get('/', a(C.list));
corrections.get('/:reqId/proof', a(C.proof));
corrections.post('/:reqId/approve', HR, a(C.approve));
corrections.post('/:reqId/reject', HR, a(C.reject));

/* /api/exits */
const exits = express.Router();
exits.use(protect, sanitize, writeLimiter);
exits.post('/resign', a(X.resign));
exits.get('/:exitId', a(X.getOne));
exits.post('/:exitId/withdraw-mine', a(X.withdrawMine));
exits.get('/:exitId/fnf-estimate', HR, a(X.fnfEstimate));
exits.put('/:exitId/fnf', HR, a(X.fnf));
exits.put('/:exitId/lwd', HR, a(X.changeLwd));              // extend or shorten the notice
exits.patch('/:exitId/checklist/:index', HR, a(X.checklist));
exits.post('/:exitId/:action', HR, a(X.action));

/* /api/policies – company policy documents */
const policies = express.Router();
policies.use(protect, sanitize, writeLimiter);
policies.get('/', a(P.list));
policies.post('/', HR, uploadDoc, a(P.create));
policies.get('/:policyId/download', a(P.download));
policies.post('/:policyId/versions', HR, uploadDoc, a(P.newVersion));
policies.post('/:policyId/acknowledge', a(P.acknowledge));
policies.post('/:policyId/remind', HR, a(P.remind));
policies.delete('/:policyId', HR, a(P.remove));

/* /api/audit-logs – read-only for Admin (HR-133/134); entries are written by S.audit and never edited or removed */
const auditLogs = express.Router();
auditLogs.get('/', protect, authorize('ADMIN'), sanitize, a(E.auditLogs));

module.exports = { employees, documents, corrections, exits, policies, auditLogs };
