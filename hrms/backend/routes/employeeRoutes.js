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
employees.get('/me/record', a(E.myRecord)); // HR-013
employees.get('/export', a(E.exportList)); // HR-018
employees.get('/org-tree', a(E.orgTree)); // HR-029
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
employees.put('/:id/notes/:noteId', HR, a(E.editNote)); // HR-021
employees.delete('/:id/notes/:noteId', HR, a(E.deleteNote));
employees.post('/:id/changes', HR, a(E.changeEmployment));
employees.post('/:id/salary-revisions', HR, a(E.salaryRevision));
employees.put('/:id/salary-structure', HR, a(E.salaryStructure));
employees.delete('/:id/salary-structure', HR, a(E.resetSalaryStructure)); // HR-079
employees.put('/:id/leave-policy', HR, a(E.leavePolicy));
employees.post('/:id/probation', a(E.probation));
employees.get('/:id/documents', a(D.list));
employees.post('/:id/documents', uploadDoc, a(D.upload));
employees.post('/:id/document-requests', HR, a(require('../controllers/docRequestController').create));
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
corrections.get('/:reqId/full', HR, a(C.full)); // HR-022: full values, logged
corrections.post('/:reqId/approve', HR, a(C.approve));
corrections.post('/:reqId/reject', HR, a(C.reject));

/* /api/exits */
const exits = express.Router();
exits.use(protect, sanitize, writeLimiter);
exits.post('/resign', a(X.resign));
exits.get('/:exitId', a(X.getOne));
exits.post('/:exitId/withdraw-mine', a(X.withdrawMine));
exits.get('/:exitId/fnf-estimate', HR, a(X.fnfEstimate));
exits.get('/:exitId/fnf-statement', a(X.fnfStatement));          // HR-087: HR, Admin or the person (once paid)
exits.post('/:exitId/assets/:tag/recover', HR, a(X.recoverAsset)); // HR-087: unreturned asset recovered in the settlement
exits.get('/:exitId/letter/:kind', a(X.letter)); // HR-043: relieving / experience letter PDF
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
policies.get('/:policyId/versions/:v/download', HR, a(P.downloadVersion));     // HR-109: an earlier version
policies.get('/:policyId/acknowledgements', HR, a(P.acknowledgements));          // HR-109: who signed which version (?format=csv)
policies.post('/:policyId/remind', HR, a(P.remind));
policies.delete('/:policyId', HR, a(P.remove));

/* /api/audit-logs – read-only for Admin (HR-133/134); entries are written by S.audit and never edited or removed */
const auditLogs = express.Router();
auditLogs.get('/', protect, authorize('ADMIN'), sanitize, a(E.auditLogs));
auditLogs.get('/export', protect, authorize('ADMIN'), sanitize, a(E.auditExport));
auditLogs.post('/export-event', protect, sanitize, a(E.exportEvent)); // HR-133: exports made in the browser (any role; checked per kind)

/* /api/document-requests (HR-032) – HR, Admin: all; others: their own */
const DR = require('../controllers/docRequestController');
const documentRequests = express.Router();
documentRequests.use(protect, sanitize, writeLimiter);
documentRequests.get('/', a(DR.list));
documentRequests.post('/:requestId/cancel', HR, a(DR.cancel));

/* /api/letter-templates – wording of the experience / relieving letters and the F&F statement (HR, Admin) */
const LTC = require('../controllers/letterTemplateController');
const letterTemplates = express.Router();
letterTemplates.use(protect, HR, sanitize, writeLimiter);
letterTemplates.get('/', a(LTC.list));
letterTemplates.put('/:kind', a(LTC.update));
letterTemplates.post('/:kind/reset', a(LTC.reset));
letterTemplates.post('/:kind/preview', a(LTC.preview));

module.exports = { employees, documents, corrections, exits, policies, auditLogs, documentRequests, letterTemplates };
