/**
 * Public careers page (no sign-in): open, published job posts and applying with a resume.
 * Applications pass Google reCAPTCHA (services/captcha.js) and the same checks as HR adding a candidate.
 */
const RecruitmentJob = require('../models/RecruitmentJob');
const Candidate = require('../models/Candidate');
const Counter = require('../models/Counter');
const AuditLog = require('../models/AuditLog');
const T = require('../services/teamScope');
const inbox = require('../services/inbox');
const { saveUpload, detectType } = require('../services/fileStore');
const { verifyCaptcha, siteKey, configured } = require('../services/captcha');
const { readCand, IN_PROCESS } = require('./recruitmentController');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const COMPANY = () => process.env.COMPANY_NAME || 'Bhave Technologies';
const LISTED = { status: 'Open', 'post.published': { $ne: false } };

/** GET /api/public/jobs – only what a visitor may see: no hiring manager, notes or candidate counts */
exports.jobs = async (req, res) => {
  const jobs = await RecruitmentJob.find(LISTED, 'jobId title department location openings band description').sort({ postedOn: -1, createdAt: -1 }).limit(200).lean();
  ok(res, {
    company: COMPANY(),
    items: jobs.map(j => ({ id: j.jobId, title: j.title, department: j.department, location: j.location, openings: j.openings, band: j.band || '', description: j.description || '' })),
    captcha: { provider: 'recaptcha-v2', siteKey: siteKey() || null }, applicationsOpen: configured(),
  });
};

/** POST /api/public/jobs/:jobId/apply (multipart) name, phone, email, experience, expectedCtc, source, captcha + file (resume, required) */
exports.apply = async (req, res) => {
  const b = req.body || {};
  // the robot check comes first, before anything is looked up or stored
  const cap = await verifyCaptcha(b.captcha || b['g-recaptcha-response'], req.ip);
  if (!cap.ok) return res.status(cap.status).json({ success: false, code: cap.code, message: cap.message, errors: cap.status === 400 ? [{ field: 'captcha', message: cap.message }] : undefined });
  const j = await RecruitmentJob.findOne({ jobId: String(req.params.jobId || '').toUpperCase(), ...LISTED });
  if (!j) return T.fail(res, 404, 'This role is no longer open.');
  const { v, errs } = readCand({ ...b, source: b.source || 'Website' }, false);
  if (!v.email) errs.push(['email', 'Give your email']);
  if (!req.file) errs.push(['file', 'Attach your resume']);
  else if (!detectType(req.file)) errs.push(['file', 'The resume must be a PDF, JPG or PNG file']);
  if (errs.length) return T.bad(res, errs);
  if (await Candidate.exists({ job: j._id, phoneKey: v.phoneKey, stage: { $in: [...IN_PROCESS, 'Hired'] } })) return T.fail(res, 409, `You have already applied for ${j.title}. Our HR team will contact you.`);
  const resume = saveUpload(req.file), candId = 'C' + (await Counter.next('candidate', 100));
  try { await Candidate.create({ candId, job: j._id, ...v, appliedOn: T.today(), resume, history: [{ by: 'Careers page', action: `Applied online for ${j.title}` }] }); }
  catch (e) { if (e.code === 11000) return T.fail(res, 409, `You have already applied for ${j.title}. Our HR team will contact you.`); throw e; }
  try { await AuditLog.create({ actorName: 'Careers page (public)', actorRole: 'PUBLIC', area: 'Recruitment', action: `Online application from ${v.name} for ${j.title}`, target: candId, ip: req.ip }); } catch (e) { /* never lose an application over the log */ }
  await inbox.toRoles(['HR'], { icon: 'briefcase', text: `New application from ${v.name} for ${j.title} (careers page)`, link: 'hr-recruit' }).catch(() => {});
  ok(res, { message: 'Thank you. Your application has been sent.' }, 201);
};
