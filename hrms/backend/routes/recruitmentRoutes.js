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
recruitment.get('/pipeline', a(R.pipeline));                                          // HR-101: counts per stage per opening
recruitment.get('/interviewers', a(R.interviewers));
recruitment.get('/jobs', a(R.listJobs));
recruitment.post('/jobs', HR, a(R.createJob));
recruitment.get('/jobs/:jobId', a(R.getJob));
recruitment.put('/jobs/:jobId', HR, a(R.updateJob));
recruitment.put('/jobs/:jobId/post', HR, a(R.updatePost));
recruitment.post('/jobs/:jobId/post/channels', HR, a(R.recordChannel));                  // HR-096: a posting on LinkedIn, Naukri, …
recruitment.post('/jobs/:jobId/post/channels/:channel/remove', HR, a(R.removeChannel));                 // job post: description, channels, publish/unpublish
recruitment.post('/requisitions', a(R.createRequisition));
recruitment.post('/requisitions/:jobId/approve', authorize('ADMIN'), a(R.approveRequisition));
recruitment.post('/requisitions/:jobId/reject', authorize('ADMIN'), a(R.rejectRequisition));
recruitment.post('/jobs/:jobId/openings/:decision', authorize('ADMIN'), a(R.decideOpenings)); // HR-094: increase in openings
recruitment.get('/candidates', a(R.listCandidates));
recruitment.post('/candidates', HR, uploadDoc, a(R.createCandidate));      // multipart: fields + optional file (resume)
recruitment.get('/candidates/:candId', a(R.getCandidate));
recruitment.put('/candidates/:candId', HR, a(R.updateCandidate));
recruitment.get('/candidates/:candId/resume', a(R.resume));
recruitment.put('/candidates/:candId/resume', HR, uploadDoc, a(R.uploadResume));
recruitment.post('/candidates/:candId/stage', HR, a(R.moveStage));
recruitment.post('/candidates/:candId/notes', HR, a(R.addNote));                     // HR-099: notes (HR, Admin; hiring manager reads)
recruitment.put('/candidates/:candId/notes/:noteId', HR, a(R.editNote));
recruitment.post('/candidates/:candId/notes/:noteId/withdraw', HR, a(R.withdrawNote));
recruitment.post('/candidates/:candId/interviews', HR, a(R.scheduleInterview));
recruitment.post('/candidates/:candId/offer', HR, a(R.makeOffer));
recruitment.post('/candidates/:candId/offer/decline', HR, a(R.declineOffer));
recruitment.post('/candidates/:candId/offer/accept', HR, a(R.acceptOffer));
recruitment.post('/candidates/:candId/offer/link', HR, a(R.offerLink));
recruitment.post('/candidates/:candId/offer/email', HR, a(R.emailOffer));      // email the candidate the offer letter and a fresh link        // new candidate accept link (HR-105)
recruitment.put('/candidates/:candId/offer', HR, a(R.reviseOffer));                 // HR-105: revise an open offer (new link)
recruitment.get('/candidates/:candId/offer/letter.pdf', HR, a(R.offerLetterPdf));   // HR-105: offer letter PDF
recruitment.post('/interviews/:interviewId/feedback', a(R.feedback));
recruitment.put('/interviews/:interviewId', HR, a(R.rescheduleInterview));          // HR-103: reschedule (before feedback)
recruitment.post('/interviews/:interviewId/cancel', HR, a(R.cancelInterview));      // HR-103: cancel with a reason (kept)
recruitment.get('/interviews/:interviewId/invite.ics', a(R.interviewInvite));        // HR-103: calendar invite (HR, Admin, the interviewer)

module.exports = { recruitment };
