const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect, authorize } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const { moduleGate } = require('../middleware/moduleGate');
const R = require('../controllers/recruitmentController');
const { uploadDoc } = require('../services/fileStore');

const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const HR = authorize('ADMIN', 'HR');
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: Number(process.env.RATE_LIMIT_RECRUITMENT_WRITES) || 600, standardHeaders: 'draft-7', legacyHeaders: false,
  skip: req => req.method === 'GET', message: { success: false, message: 'Too many changes in a short time. Please wait a few minutes.' },
});

/* /api/recruitment – Admin, HR and managers (their own openings and interviews); employees get 403 */
const recruitment = express.Router();
recruitment.use(protect, sanitize, writeLimiter, authorize('ADMIN', 'HR', 'MANAGER'), moduleGate('recruitment', 'Recruitment'));
recruitment.get('/stats', a(R.stats));
recruitment.get('/interviewers', a(R.interviewers));
recruitment.get('/jobs', a(R.listJobs));
recruitment.post('/jobs', HR, a(R.createJob));
recruitment.get('/jobs/:jobId', a(R.getJob));
recruitment.put('/jobs/:jobId', HR, a(R.updateJob));
recruitment.put('/jobs/:jobId/post', HR, a(R.updatePost));                 // job post: description, channels, publish/unpublish
recruitment.post('/requisitions', a(R.createRequisition));
recruitment.post('/requisitions/:jobId/approve', authorize('ADMIN'), a(R.approveRequisition));
recruitment.post('/requisitions/:jobId/reject', authorize('ADMIN'), a(R.rejectRequisition));
recruitment.get('/candidates', a(R.listCandidates));
recruitment.post('/candidates', HR, uploadDoc, a(R.createCandidate));      // multipart: fields + optional file (resume)
recruitment.get('/candidates/:candId', a(R.getCandidate));
recruitment.put('/candidates/:candId', HR, a(R.updateCandidate));
recruitment.get('/candidates/:candId/resume', a(R.resume));
recruitment.put('/candidates/:candId/resume', HR, uploadDoc, a(R.uploadResume));
recruitment.post('/candidates/:candId/stage', HR, a(R.moveStage));
recruitment.post('/candidates/:candId/interviews', HR, a(R.scheduleInterview));
recruitment.post('/candidates/:candId/offer', HR, a(R.makeOffer));
recruitment.post('/candidates/:candId/offer/decline', HR, a(R.declineOffer));
recruitment.post('/candidates/:candId/offer/accept', HR, a(R.acceptOffer));
recruitment.post('/candidates/:candId/offer/link', HR, a(R.offerLink));        // new candidate accept link (HR-105)
recruitment.post('/interviews/:interviewId/feedback', a(R.feedback));

module.exports = { recruitment };
