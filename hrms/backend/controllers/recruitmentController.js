/**
 * Recruitment: openings, manpower requisitions, candidates, resumes, interviews, feedback, offers and hiring.
 *
 *   ADMIN      everything, and the only role that approves or rejects requisitions
 *   HR         everything except approving requisitions
 *   MANAGER    openings where they are the hiring manager (and requisitions they raised); candidates for those openings and
 *              candidates they interview; raise requisitions; give feedback on their own interviews. Never offer CTC.
 *   EMPLOYEE   no access (blocked in the routes)
 *
 * Hiring (offer accepted) marks the candidate Hired and fills one opening; HR then adds the person under Employees.
 */
const RecruitmentJob = require('../models/RecruitmentJob');
const Candidate = require('../models/Candidate');
const Interview = require('../models/Interview');
const Offer = require('../models/Offer');
const Employee = require('../models/Employee');
const User = require('../models/User');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const inbox = require('../services/inbox');
const { isHR, selfEmployee } = require('../services/employeeAccess');
const { saveUpload, sendStored, detectType } = require('../services/fileStore');
const { withTransaction } = require('../services/txn');
const { STAGES, SOURCES, MODES, CHANNELS, CHECKLIST } = require('../config/recruitment');
const Onboarding = require('../models/Onboarding');
const crypto = require('crypto');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const IN_PROCESS = ['Applied', 'Screening', 'Interview', 'Offer'];
const inr = n => '₹' + Number(n).toLocaleString('en-IN');

async function ctx(req) {
  if (req._rec) return req._rec;
  const me = await selfEmployee(req);
  req._rec = { me, hr: isHR(req), admin: req.role === 'ADMIN' };
  return req._rec;
}
const isMine = (x, id) => !!(x.me && id && x.me._id.equals(id));
const jobVisible = (j, x, req) => x.hr || isMine(x, j.hiringManager) || (j.requisition && j.requisition.raisedBy && j.requisition.raisedBy.equals(req.user._id));

/* ───────────── output ───────────── */

async function jobsOut(jobs) {
  const dir = await T.directory(jobs.map(j => j.hiringManager));
  const counts = await Candidate.aggregate([{ $match: { job: { $in: jobs.map(j => j._id) }, stage: { $in: IN_PROCESS } } }, { $group: { _id: '$job', n: { $sum: 1 } } }]);
  const n = new Map(counts.map(c => [String(c._id), c.n]));
  return jobs.map(j => {
    const m = dir.get(String(j.hiringManager)) || {}, r = j.requisition || {};
    return {
      id: j.jobId, title: j.title, department: j.department, location: j.location, openings: j.openings, band: j.band || '', status: j.status, postedOn: j.postedOn || '',
      hiringManager: m.name || '', hiringManagerId: m.employeeId || '', inProcess: n.get(String(j._id)) || 0,
      description: j.description || '', post: { published: !(j.post && j.post.published === false), channels: (j.post && j.post.channels) || ['Careers page'], publishedAt: j.post && j.post.publishedAt || null, unpublishedAt: j.post && j.post.unpublishedAt || null, by: j.post && j.post.updatedByName || '' },
      onCareersPage: j.status === 'Open' && !(j.post && j.post.published === false),
      requisition: r.raisedByName ? { raisedBy: r.raisedByName, kind: r.kind, justification: r.justification || '', decidedBy: r.decision && r.decision.byName || '', rejectReason: r.decision && r.decision.outcome === 'Rejected' ? r.decision.reason : '', raisedOn: j.createdAt } : null,
    };
  });
}

async function candsOut(cands, x) {
  const jobs = new Map((await RecruitmentJob.find({ _id: { $in: cands.map(c => c.job) } }).lean()).map(j => [String(j._id), j]));
  const ivs = await Interview.find({ candidate: { $in: cands.map(c => c._id) } }).sort({ round: 1 }).lean();
  const offers = x.hr ? await Offer.find({ candidate: { $in: cands.map(c => c._id) } }).sort({ createdAt: -1 }).lean() : [];
  const obs = x.hr ? new Map((await Onboarding.find({ candidate: { $in: cands.map(c => c._id) } }, 'obId candidate').lean()).map(o => [String(o.candidate), o.obId])) : new Map();
  const ivDir = await T.directory(ivs.map(i => i.interviewer));
  return cands.map(c => {
    const j = jobs.get(String(c.job)) || {}, o = offers.find(f => f.candidate.equals(c._id));
    return {
      id: c.candId, jobId: j.jobId, jobTitle: j.title, name: c.name, phone: c.phone, email: c.email || '', source: c.source, experience: c.experience, expectedCtc: c.expectedCtc,
      stage: c.stage, appliedOn: c.appliedOn, resume: c.resume && c.resume.originalName || '', hiredOn: c.hiredOn || '', rejectReason: c.rejectReason || '',
      interviews: ivs.filter(i => i.candidate.equals(c._id)).map(i => ({ id: String(i._id), round: i.round, date: i.date, time: i.time, interviewer: (ivDir.get(String(i.interviewer)) || {}).name || i.interviewerName, interviewerId: (ivDir.get(String(i.interviewer)) || {}).employeeId || '', mode: i.mode, rating: i.rating || 0, recommendation: i.recommendation || '', feedback: i.feedback || '', mine: isMine(x, i.interviewer) })),
      // the offer (CTC) only for HR and Admin
      ...(x.hr ? { offer: o ? { ctc: o.ctc, joiningDate: o.joiningDate, status: o.status, via: o.decidedVia || '', linkExpires: o.link && o.link.expiresAt || null, linkOpened: !!(o.link && o.link.openedAt) } : null, onboardingId: obs.get(String(c._id)) || '' } : {}),
      history: (c.history || []).map(h => ({ at: h.at, by: h.by, action: h.action })),
    };
  });
}

/* ───────────── openings and requisitions ───────────── */

/** GET /api/recruitment/jobs?status=&department=&q=&requisitions=true&page=&limit= */
exports.listJobs = async (req, res) => {
  const x = await ctx(req), q = req.query, and = [];
  if (!x.hr) and.push({ $or: [{ hiringManager: x.me ? x.me._id : null }, { 'requisition.raisedBy': req.user._id }] });
  if (q.status) and.push({ status: T.clean(q.status, 30) });
  if (q.requisitions === 'true') and.push({ 'requisition.raisedByName': { $exists: true } });
  if (q.department) and.push({ department: T.clean(q.department, 60) });
  if (q.q) { const rx = new RegExp(T.esc(T.clean(q.q, 60)), 'i'); and.push({ $or: [{ jobId: rx }, { title: rx }, { department: rx }, { location: rx }] }); }
  const f = and.length ? { $and: and } : {}, pg = T.page(q);
  const [total, rows] = await Promise.all([RecruitmentJob.countDocuments(f), RecruitmentJob.find(f).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean()]);
  ok(res, { items: await jobsOut(rows), pagination: T.pageMeta(pg, total) });
};

async function readJob(req, b, partial, { requisition = false } = {}) {
  const errs = [], v = {}, masters = await S.getMasters();
  if (!partial || b.title !== undefined) { v.title = T.clean(b.title, 120); if (v.title.length < 2) errs.push(['title', 'Give the role']); }
  if (!partial || b.department !== undefined) { v.department = T.clean(b.department, 60); if (!masters.departments.includes(v.department)) errs.push(['department', 'Choose a department']); }
  if (!partial || b.location !== undefined) { v.location = T.clean(b.location, 80); if (!masters.offices.includes(v.location)) errs.push(['location', 'Choose an office']); }
  if (!partial || b.openings !== undefined) { v.openings = Number(b.openings); if (!Number.isInteger(v.openings) || v.openings < (requisition ? 1 : 0) || v.openings > 500) errs.push(['openings', 'Openings must be a whole number from 1']); }
  if (!partial || b.band !== undefined) v.band = T.clean(b.band, 40);
  if (b.description !== undefined) v.description = T.clean(b.description, 4000, true);
  if (!partial || b.hiringManager !== undefined) {
    const id = String(b.hiringManager || '').toUpperCase();
    const m = T.EMP_ID_RX.test(id) ? await Employee.findOne({ employeeId: id, isActive: true, status: { $ne: 'Exited' } }, '_id') : null;
    if (!m) errs.push(['hiringManager', 'Choose the hiring manager']); else v.hiringManager = m._id;
  }
  return { v, errs };
}

/** POST /api/recruitment/jobs (HR, Admin) { title, department, location, openings, band, hiringManager (employee ID), status? } */
exports.createJob = async (req, res) => {
  const b = req.body || {}, { v, errs } = await readJob(req, b, false);
  const status = b.status || 'Open';
  if (!['Open', 'On hold'].includes(status)) errs.push(['status', 'A new opening is Open or On hold']);
  if (v.openings === 0) errs.push(['openings', 'Openings must be at least 1']);
  if (errs.length) return T.bad(res, errs);
  const jobId = 'J' + (await Counter.next('job', 100));
  await RecruitmentJob.create({ jobId, ...v, status, postedOn: T.today(), createdBy: req.user._id, updatedBy: req.user._id });
  await S.audit(req, 'Recruitment', `Published opening ${v.title} (${v.openings})`, jobId);
  ok(res, { message: `${v.title} published`, id: jobId }, 201);
};

async function loadJob(req, res) {
  const j = await RecruitmentJob.findOne({ jobId: String(req.params.jobId || '').toUpperCase() });
  const x = await ctx(req);
  if (!j || !jobVisible(j, x, req)) { T.fail(res, 404, 'Opening not found'); return {}; }
  return { j, x };
}

/** GET /api/recruitment/jobs/:jobId */
exports.getJob = async (req, res) => { const { j } = await loadJob(req, res); if (!j) return; ok(res, { item: (await jobsOut([j]))[0] }); };

/**
 * PUT /api/recruitment/jobs/:jobId/post (HR, Admin) { description?, channels?, published? } – the job post: its text, where it
 * is shared, and whether it is listed on the public careers page (only while the opening is Open).
 */
exports.updatePost = async (req, res) => {
  const { j } = await loadJob(req, res); if (!j) return;
  if (['Pending approval', 'Rejected'].includes(j.status)) return T.fail(res, 409, 'A requisition has no job post until it is approved.');
  const b = req.body || {}, errs = [], changed = [];
  if (b.description !== undefined) { const d = T.clean(b.description, 4000, true); if (d !== (j.description || '')) { j.description = d; changed.push('description'); } }
  if (b.channels !== undefined) {
    if (!Array.isArray(b.channels) || !b.channels.every(c => CHANNELS.includes(c))) errs.push(['channels', `Channels: ${CHANNELS.join(', ')}`]);
    else { const ch = CHANNELS.filter(c => b.channels.includes(c)); if (JSON.stringify(ch) !== JSON.stringify((j.post && j.post.channels) || [])) { j.set('post.channels', ch); changed.push('channels'); } }
  }
  if (b.published !== undefined) {
    if (typeof b.published !== 'boolean') errs.push(['published', 'true or false']);
    else if (b.published !== !(j.post && j.post.published === false)) {
      j.set('post.published', b.published); j.set(b.published ? 'post.publishedAt' : 'post.unpublishedAt', new Date()); changed.push(b.published ? 'published' : 'unpublished');
      // the careers page lists published posts; keep the channel list in step
      const ch = new Set((j.post && j.post.channels) || []); if (b.published) ch.add('Careers page'); else ch.delete('Careers page'); j.set('post.channels', CHANNELS.filter(c => ch.has(c)));
    }
  }
  if (errs.length) return T.bad(res, errs);
  if (!changed.length) return ok(res, { message: 'Nothing changed' });
  j.set('post.updatedByName', await S.actorName(req)); j.updatedBy = req.user._id; await j.save();
  await S.audit(req, 'Recruitment', `Job post ${j.title}: ${changed.join(', ')}`, j.jobId);
  ok(res, { message: `${j.title}: ${changed.join(', ')}`, item: (await jobsOut([j]))[0] });
};

/** PUT /api/recruitment/jobs/:jobId (HR, Admin) – details and status (Open, On hold, Filled, Closed) of a live opening */
exports.updateJob = async (req, res) => {
  const { j } = await loadJob(req, res); if (!j) return;
  if (['Pending approval', 'Rejected'].includes(j.status)) return T.fail(res, 409, 'A requisition is approved or rejected, not edited here.');
  const b = req.body || {}, { v, errs } = await readJob(req, b, true);
  if (b.status !== undefined) { if (!['Open', 'On hold', 'Filled', 'Closed'].includes(b.status)) errs.push(['status', 'Status must be Open, On hold, Filled or Closed']); else v.status = b.status; }
  if (errs.length) return T.bad(res, errs);
  const changed = Object.keys(v).filter(k => String(j[k]) !== String(v[k]));
  if (!changed.length) return ok(res, { message: 'Nothing changed' });
  Object.assign(j, v, { updatedBy: req.user._id }); await j.save();
  await S.audit(req, 'Recruitment', `Edited opening ${j.title}`, j.jobId, changed);
  ok(res, { message: `${j.title} updated` });
};

/** POST /api/recruitment/requisitions (HR, Admin, Manager) { title, department, location, openings, kind, band, hiringManager, justification } */
exports.createRequisition = async (req, res) => {
  const b = req.body || {}, { v, errs } = await readJob(req, b, false, { requisition: true });
  const kind = b.kind || 'New position', just = T.clean(b.justification, 1000);
  if (!['New position', 'Replacement'].includes(kind)) errs.push(['kind', 'Type must be New position or Replacement']);
  if (just.length < 5) errs.push(['justification', 'Say why the position is needed']);
  if (errs.length) return T.bad(res, errs);
  const x = await ctx(req), by = await S.actorName(req), jobId = 'J' + (await Counter.next('job', 100));
  await RecruitmentJob.create({ jobId, ...v, status: 'Pending approval', requisition: { raisedBy: req.user._id, raisedByEmployee: x.me ? x.me._id : undefined, raisedByName: by, kind, justification: just }, createdBy: req.user._id });
  await S.audit(req, 'Recruitment', `Raised requisition ${v.title} (${v.openings}, ${kind})`, jobId);
  await inbox.toRoles(['ADMIN'], { icon: 'briefcase', text: `Requisition to approve: ${v.title} (${v.openings}) from ${by}`, link: 'hr-recruit' }, { except: req.user._id });
  ok(res, { message: 'Requisition sent to Admin for approval', id: jobId }, 201);
};

/** POST /api/recruitment/requisitions/:jobId/approve (Admin) */
exports.approveRequisition = async (req, res) => {
  const { j } = await loadJob(req, res); if (!j) return;
  const by = await S.actorName(req);
  const done = await RecruitmentJob.findOneAndUpdate({ _id: j._id, status: 'Pending approval' }, { $set: { status: 'Open', postedOn: T.today(), 'requisition.decision': { by: req.user._id, byName: by, at: new Date(), outcome: 'Approved' } } }, { new: true });
  if (!done) return T.fail(res, 409, `This requisition is already ${j.status.toLowerCase()}.`);
  await S.audit(req, 'Recruitment', `Approved requisition ${j.title} (${j.openings})`, j.jobId);
  await inbox.toUsers([j.requisition && j.requisition.raisedBy], { icon: 'briefcase', text: `Your requisition for ${j.title} was approved and is open for candidates`, link: 'hr-recruit' }, { except: req.user._id });
  ok(res, { message: `${j.title} is now open for candidates` });
};

/** POST /api/recruitment/requisitions/:jobId/reject (Admin) { reason } */
exports.rejectRequisition = async (req, res) => {
  const reason = T.clean((req.body || {}).reason, 500);
  if (reason.length < 3) return T.bad(res, [['reason', 'Give a reason']]);
  const { j } = await loadJob(req, res); if (!j) return;
  const by = await S.actorName(req);
  const done = await RecruitmentJob.findOneAndUpdate({ _id: j._id, status: 'Pending approval' }, { $set: { status: 'Rejected', 'requisition.decision': { by: req.user._id, byName: by, at: new Date(), outcome: 'Rejected', reason } } }, { new: true });
  if (!done) return T.fail(res, 409, `This requisition is already ${j.status.toLowerCase()}.`);
  await S.audit(req, 'Recruitment', `Rejected requisition ${j.title}: ${reason}`, j.jobId);
  await inbox.toUsers([j.requisition && j.requisition.raisedBy], { icon: 'briefcase', text: `Your requisition for ${j.title} was rejected: ${reason}`, link: 'hr-recruit' }, { except: req.user._id });
  ok(res, { message: 'Requisition rejected' });
};

/* ───────────── candidates ───────────── */

/** Candidate filter for this request: HR all; a manager the candidates of their openings and those they interview. */
async function candScope(req) {
  const x = await ctx(req);
  if (x.hr) return {};
  if (!x.me) return { _id: null };
  const jobs = await RecruitmentJob.find({ hiringManager: x.me._id }, '_id').lean();
  const ivs = await Interview.find({ interviewer: x.me._id }, 'candidate').lean();
  return { $or: [{ job: { $in: jobs.map(j => j._id) } }, { _id: { $in: ivs.map(i => i.candidate) } }] };
}

/** GET /api/recruitment/candidates?jobId=&stage=&q=&page=&limit= */
exports.listCandidates = async (req, res) => {
  const q = req.query, and = [await candScope(req)];
  if (q.jobId) { const j = await RecruitmentJob.findOne({ jobId: String(q.jobId).toUpperCase() }, '_id').lean(); and.push({ job: j ? j._id : null }); }
  if (q.stage && STAGES.includes(q.stage)) and.push({ stage: q.stage });
  if (q.q) { const rx = new RegExp(T.esc(T.clean(q.q, 60)), 'i'); and.push({ $or: [{ candId: rx }, { name: rx }, { email: rx }, { phone: rx }] }); }
  const f = { $and: and }, pg = T.page(q);
  const [total, rows] = await Promise.all([Candidate.countDocuments(f), Candidate.find(f).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean()]);
  ok(res, { items: await candsOut(rows, await ctx(req)), pagination: T.pageMeta(pg, total) });
};

async function loadCand(req, res) {
  const c = await Candidate.findOne({ candId: String(req.params.candId || '').toUpperCase() });
  if (!c || !(await Candidate.exists({ $and: [{ _id: c._id }, await candScope(req)] }))) { T.fail(res, 404, 'Candidate not found'); return null; }
  return c;
}

/** GET /api/recruitment/candidates/:candId */
exports.getCandidate = async (req, res) => { const c = await loadCand(req, res); if (!c) return; ok(res, { item: (await candsOut([c.toObject()], await ctx(req)))[0] }); };

/** GET /api/recruitment/candidates/:candId/resume – HR, Admin, the hiring manager or an interviewer */
exports.resume = async (req, res) => {
  const c = await loadCand(req, res); if (!c) return;
  if (!c.resume || !c.resume.storageName) return T.fail(res, 404, 'No resume on file');
  return sendStored(res, c.resume, c.resume.originalName || `${c.candId}-resume`);
};

function readCand(b, partial) {
  const errs = [], v = {};
  if (!partial || b.name !== undefined) { v.name = T.clean(b.name, 100); if (v.name.length < 2) errs.push(['name', 'Give the full name']); }
  if (!partial || b.phone !== undefined) { v.phone = T.clean(b.phone, 20); const d = v.phone.replace(/\D/g, ''); if (d.length < 10) errs.push(['phone', 'Give a 10-digit mobile number']); else v.phoneKey = d.slice(-10); }
  if (!partial || b.email !== undefined) { v.email = T.clean(b.email, 254).toLowerCase(); if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email)) errs.push(['email', 'Email is not valid']); }
  if (!partial || b.source !== undefined) { v.source = b.source; if (!SOURCES.includes(v.source)) errs.push(['source', `Source must be one of: ${SOURCES.join(', ')}`]); }
  if (!partial || b.experience !== undefined) { v.experience = b.experience === undefined || b.experience === '' ? 0 : Number(b.experience); if (!(v.experience >= 0 && v.experience <= 60)) errs.push(['experience', 'Experience in years, 0 to 60']); }
  if (!partial || b.expectedCtc !== undefined) { v.expectedCtc = b.expectedCtc === undefined || b.expectedCtc === '' ? 0 : Math.round(Number(b.expectedCtc)); if (!(v.expectedCtc >= 0)) errs.push(['expectedCtc', 'Expected CTC in rupees a year']); }
  return { v, errs };
}

/** POST /api/recruitment/candidates (HR, Admin; multipart) { jobId, name, phone, email, source, experience, expectedCtc } + optional file (resume) */
exports.createCandidate = async (req, res) => {
  const b = req.body || {}, { v, errs } = readCand(b, false);
  const j = await RecruitmentJob.findOne({ jobId: String(b.jobId || '').toUpperCase() });
  if (!j) errs.push(['jobId', 'Choose an opening']); else if (j.status !== 'Open') errs.push(['jobId', `${j.title} is ${j.status.toLowerCase()}; candidates can be added only to an open position`]);
  if (req.file && !detectType(req.file)) errs.push(['file', 'The resume must be a PDF, JPG or PNG file']);
  if (errs.length) return T.bad(res, errs);
  if (await Candidate.exists({ job: j._id, phoneKey: v.phoneKey, stage: { $in: [...IN_PROCESS, 'Hired'] } })) return T.fail(res, 409, `This person is already a candidate for ${j.title}.`);
  const resume = req.file ? saveUpload(req.file) : undefined;
  const by = await S.actorName(req), candId = 'C' + (await Counter.next('candidate', 100));
  try { await Candidate.create({ candId, job: j._id, ...v, appliedOn: T.today(), resume, history: [{ by, action: `Added for ${j.title}` }], createdBy: req.user._id }); }
  catch (e) { if (e.code === 11000) return T.fail(res, 409, `This person is already a candidate for ${j.title}.`); throw e; }
  await S.audit(req, 'Recruitment', `Added candidate ${v.name} for ${j.title}`, candId);
  ok(res, { message: `${v.name} added to Applied`, id: candId }, 201);
};

/** PUT /api/recruitment/candidates/:candId (HR, Admin) – contact and profile details */
exports.updateCandidate = async (req, res) => {
  const c = await loadCand(req, res); if (!c) return;
  const { v, errs } = readCand(req.body || {}, true);
  if (errs.length) return T.bad(res, errs);
  const changed = Object.keys(v).filter(k => k !== 'phoneKey' && String(c[k]) !== String(v[k]));
  if (!changed.length) return ok(res, { message: 'Nothing changed' });
  Object.assign(c, v); c.history.push({ by: await S.actorName(req), action: `Edited ${changed.join(', ')}` });
  try { await c.save(); } catch (e) { if (e.code === 11000) return T.fail(res, 409, 'Another candidate for this opening has that phone number.'); throw e; }
  await S.audit(req, 'Recruitment', `Edited candidate ${c.name}`, c.candId, changed);
  ok(res, { message: `${c.name} updated` });
};

/** PUT /api/recruitment/candidates/:candId/resume (HR, Admin; multipart file) */
exports.uploadResume = async (req, res) => {
  const c = await loadCand(req, res); if (!c) return;
  if (!req.file) return T.bad(res, [['file', 'Attach the resume']]);
  if (!detectType(req.file)) return T.bad(res, [['file', 'The resume must be a PDF, JPG or PNG file']]);
  c.resume = saveUpload(req.file); c.history.push({ by: await S.actorName(req), action: 'Resume uploaded' }); await c.save();
  await S.audit(req, 'Recruitment', `Uploaded resume for ${c.name}`, c.candId);
  ok(res, { message: 'Resume saved' });
};

/** POST /api/recruitment/candidates/:candId/stage (HR, Admin) { stage: Screening|Rejected, reason? } */
exports.moveStage = async (req, res) => {
  const c = await loadCand(req, res); if (!c) return;
  const b = req.body || {}, to = b.stage, reason = T.clean(b.reason, 500);
  const allowed = to === 'Screening' ? ['Applied', 'Rejected'] : to === 'Rejected' ? IN_PROCESS : [];
  if (!allowed.length) return T.bad(res, [['stage', 'Move to Screening or Rejected here; interviews, offers and hiring have their own steps']]);
  if (!allowed.includes(c.stage)) return T.fail(res, 409, `A candidate in ${c.stage} cannot move to ${to}.`);
  const by = await S.actorName(req);
  const set = { stage: to, ...(to === 'Rejected' ? { rejectReason: reason } : { rejectReason: '' }) };
  // moving a rejected candidate back is refused if the same person is in process for this opening again
  try {
    const done = await Candidate.findOneAndUpdate({ _id: c._id, stage: c.stage }, { $set: set, $push: { history: { by, action: `${c.stage} → ${to}${reason ? ': ' + reason : ''}` } } }, { new: true });
    if (!done) return T.fail(res, 409, 'Someone else changed this candidate just now.');
  } catch (e) { if (e.code === 11000) return T.fail(res, 409, 'This person is already in process for the opening again.'); throw e; }
  if (to === 'Rejected' && c.stage === 'Offer') await Offer.updateMany({ candidate: c._id, status: 'Sent' }, { $set: { status: 'Declined', decidedAt: new Date() } });
  await S.audit(req, 'Recruitment', `Moved ${c.name} to ${to}`, c.candId);
  ok(res, { message: `${c.name} moved to ${to}` });
};

/* ───────────── interviews ───────────── */

/** GET /api/recruitment/interviewers – people who can interview: active employees whose login is a manager, HR or Admin */
exports.interviewers = async (req, res) => {
  const users = await User.find({ isActive: true, role: { $in: ['MANAGER', 'HR', 'ADMIN'] } }, '_id').lean();
  const emps = await Employee.find({ user: { $in: users.map(u => u._id) }, isActive: true, status: { $ne: 'Exited' } }, 'employeeId name designation').sort({ name: 1 }).lean();
  ok(res, { items: emps.map(e => ({ employeeId: e.employeeId, name: e.name, designation: e.designation })) });
};

/** POST /api/recruitment/candidates/:candId/interviews (HR, Admin) { date, time, interviewer (employee ID), mode } */
exports.scheduleInterview = async (req, res) => {
  const c = await loadCand(req, res); if (!c) return;
  const b = req.body || {}, errs = [];
  if (!T.isoOk(b.date) || b.date < T.today()) errs.push(['date', 'Pick today or a later date']);
  if (!T.HM_RX.test(String(b.time || ''))) errs.push(['time', 'Time must look like 11:00']);
  if (!MODES.includes(b.mode)) errs.push(['mode', `Mode must be one of: ${MODES.join(', ')}`]);
  const iv = T.EMP_ID_RX.test(String(b.interviewer || '').toUpperCase()) ? await Employee.findOne({ employeeId: String(b.interviewer).toUpperCase(), isActive: true }, 'name user') : null;
  const u = iv && iv.user ? await User.findOne({ _id: iv.user, isActive: true, role: { $in: ['MANAGER', 'HR', 'ADMIN'] } }, '_id') : null;
  if (!u) errs.push(['interviewer', 'Choose an interviewer who is a manager, HR or Admin']);
  if (errs.length) return T.bad(res, errs);
  if (!['Applied', 'Screening', 'Interview'].includes(c.stage)) return T.fail(res, 409, `A candidate in ${c.stage} cannot be interviewed.`);
  const by = await S.actorName(req), round = (await Interview.countDocuments({ candidate: c._id })) + 1;
  await Interview.create({ candidate: c._id, round, date: b.date, time: b.time, interviewer: iv._id, interviewerName: iv.name, mode: b.mode, scheduledBy: req.user._id });
  await Candidate.updateOne({ _id: c._id }, { $set: { stage: 'Interview' }, $push: { history: { by, action: `Round ${round} scheduled with ${iv.name} on ${b.date}` } } });
  await S.audit(req, 'Recruitment', `Scheduled interview for ${c.name} with ${iv.name} on ${b.date}`, c.candId);
  await inbox.toEmployees([iv._id], { icon: 'calendar-plus', text: `Interview with ${c.name} on ${b.date} at ${b.time} (${b.mode})`, link: 'hr-recruit' });
  ok(res, { message: `Interview set for ${b.date}, ${b.time} with ${iv.name}` }, 201);
};

/** POST /api/recruitment/interviews/:interviewId/feedback { rating 1–5, recommendation next|hold|reject, feedback } – the interviewer, HR or Admin; once */
exports.feedback = async (req, res) => {
  const id = String(req.params.interviewId || '');
  const iv = S.isObjectId(id) ? await Interview.findById(id) : null;
  const x = await ctx(req);
  if (!iv || !(x.hr || isMine(x, iv.interviewer))) return T.fail(res, 404, 'Interview not found');
  const b = req.body || {}, rating = Number(b.rating), rec = b.recommendation, text = T.clean(b.feedback, 2000), errs = [];
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) errs.push(['rating', 'Rating 1 to 5']);
  if (!['next', 'hold', 'reject'].includes(rec)) errs.push(['recommendation', 'Recommendation: next, hold or reject']);
  if (text.length < 3) errs.push(['feedback', 'Write a few words of feedback']);
  if (errs.length) return T.bad(res, errs);
  const c = await Candidate.findById(iv.candidate);
  if (['Hired', 'Rejected'].includes(c.stage)) return T.fail(res, 409, `${c.name} is already ${c.stage.toLowerCase()}.`);
  const by = await S.actorName(req);
  const done = await Interview.findOneAndUpdate({ _id: iv._id, rating: { $exists: false } }, { $set: { rating, recommendation: rec, feedback: text, feedbackBy: by, feedbackAt: new Date() } }, { new: true });
  if (!done) return T.fail(res, 409, 'Feedback for this round is already in.');
  const set = rec === 'reject' ? { stage: 'Rejected', rejectReason: 'Not selected after interview' } : {};
  await Candidate.updateOne({ _id: c._id }, { $set: set, $push: { history: { by, action: `Round ${iv.round} feedback: ${rating}/5, ${rec === 'next' ? 'move forward' : rec}` } } });
  await S.audit(req, 'Recruitment', `Feedback for ${c.name} round ${iv.round}: ${rating}/5 (${rec})`, c.candId);
  ok(res, { message: rec === 'reject' ? `${c.name} rejected` : rec === 'next' ? 'Feedback saved; HR can now make an offer or set another round' : 'Feedback saved' });
};

/* ───────────── offers and hiring ───────────── */

/** POST /api/recruitment/candidates/:candId/offer (HR, Admin) { ctc, joiningDate } */
exports.makeOffer = async (req, res) => {
  const c = await loadCand(req, res); if (!c) return;
  const b = req.body || {}, ctc = Math.round(Number(b.ctc)), errs = [];
  if (!(ctc >= 1)) errs.push(['ctc', 'Annual CTC in rupees']);
  if (!T.isoOk(b.joiningDate) || b.joiningDate < T.today()) errs.push(['joiningDate', 'Joining date must be today or later']);
  if (errs.length) return T.bad(res, errs);
  if (c.stage !== 'Interview') return T.fail(res, 409, c.stage === 'Offer' ? 'An offer is already out.' : `Interview ${c.name} before making an offer.`);
  const by = await S.actorName(req);
  try { await Offer.create({ candidate: c._id, ctc, joiningDate: b.joiningDate, by: req.user._id, byName: by }); }
  catch (e) { if (e.code === 11000) return T.fail(res, 409, 'An offer is already out.'); throw e; }
  await Candidate.updateOne({ _id: c._id }, { $set: { stage: 'Offer' }, $push: { history: { by, action: `Offer sent, joining ${b.joiningDate}` } } });
  await S.audit(req, 'Recruitment', `Offer sent to ${c.name}: ${inr(ctc)}, joining ${b.joiningDate}`, c.candId);
  const l = await newOfferLink(await Offer.findOne({ candidate: c._id, status: 'Sent' }));
  ok(res, { message: `Offer sent to ${c.name}. Share the accept link with them (valid until ${l.expires}).`, token: l.token, expires: l.expires }, 201);
};

/** POST /api/recruitment/candidates/:candId/offer/decline (HR, Admin) */
exports.declineOffer = async (req, res) => {
  const c = await loadCand(req, res); if (!c) return;
  const o = await Offer.findOneAndUpdate({ candidate: c._id, status: 'Sent' }, { $set: { status: 'Declined', decidedAt: new Date() } }, { new: true });
  if (!o) return T.fail(res, 409, 'There is no open offer.');
  const by = await S.actorName(req);
  await Candidate.updateOne({ _id: c._id }, { $set: { stage: 'Rejected', rejectReason: 'Declined the offer' }, $push: { history: { by, action: 'Declined the offer' } } });
  await S.audit(req, 'Recruitment', `${c.name} declined the offer`, c.candId);
  ok(res, { message: 'Offer marked as declined' });
};

/**
 * POST /api/recruitment/candidates/:candId/offer/accept (HR, Admin) – the candidate is hired and one opening is filled.
 * All of it in one transaction when MongoDB supports it; otherwise each step is safe to repeat (a retry finishes the job
 * without a second opening counted). HR then adds the person under Employees.
 */
/**
 * Accepting an offer (HR on the candidate's word, or the candidate through the accept link): the offer is Accepted, the
 * candidate Hired, one opening fewer, and the joiner's onboarding record is created (once per candidate). Safe to repeat:
 * a retry finishes the job without a second onboarding record or a second opening counted.
 * Returns { ok, status, message, obId }.
 */
async function acceptCore(c, o, by, via) {
  const resume = o.status === 'Accepted';
  if (resume && c.stage === 'Hired' && await Onboarding.exists({ candidate: c._id })) return { ok: false, status: 409, message: `${c.name} is already hired.` };
  const today = T.today(), j = await RecruitmentJob.findById(c.job);
  let obId = null;
  const done = await withTransaction(async session => {
    const opt = session ? { session } : {};
    if (!resume) {
      o = await Offer.findOneAndUpdate({ _id: o._id, status: 'Sent' }, { $set: { status: 'Accepted', decidedAt: new Date(), decidedVia: via } }, { new: true, ...opt });
      if (!o) { const e = new Error('This offer was decided just now.'); e.status = 409; throw e; }
    }
    const hired = await Candidate.findOneAndUpdate({ _id: c._id, stage: 'Offer' }, { $set: { stage: 'Hired', hiredOn: today }, $push: { history: { by, action: `Offer accepted${via === 'Candidate link' ? ' through the offer link' : ''}; hired` } } }, { new: true, ...opt });
    if (hired && j) {
      const upd = await RecruitmentJob.findOneAndUpdate({ _id: j._id, openings: { $gt: 0 } }, { $inc: { openings: -1 } }, { new: true, ...opt });
      if (upd && upd.openings === 0) await RecruitmentJob.updateOne({ _id: j._id }, { $set: { status: 'Filled' } }, opt);
    }
    // the joiner's onboarding (HR-035): one per candidate
    const existing = await Onboarding.findOne({ candidate: c._id }, 'obId', opt);
    obId = existing ? existing.obId : 'OB' + (await Counter.next('onboarding', 100));
    if (!existing) {
      await Onboarding.updateOne({ candidate: c._id }, { $setOnInsert: {
        obId, candidate: c._id, name: c.name, designation: j ? j.title.slice(0, 80) : 'New joiner', department: j ? j.department : '', reportsTo: j ? j.hiringManager : undefined,
        location: j ? j.location : '', joiningDate: o.joiningDate, ctc: o.ctc, phone: c.phone, email: '',
        tasks: CHECKLIST.map(([title, owner]) => ({ title, owner, done: false })), history: [{ by, action: `Started from the accepted offer (${c.candId})` }],
      } }, { upsert: true, ...opt });
    }
    return true;
  }).catch(e => { if (e.status === 409) return { conflict: e.message }; throw e; });
  if (done && done.conflict) return { ok: false, status: 409, message: done.conflict };
  return { ok: true, obId, message: `${c.name} hired. Onboarding has started (${obId}).` };
}

exports.acceptOffer = async (req, res) => {
  const c = await loadCand(req, res); if (!c) return;
  const o = await Offer.findOne({ candidate: c._id, status: { $in: ['Sent', 'Accepted'] } });
  if (!o) return T.fail(res, 409, 'There is no open offer.');
  const r = await acceptCore(c, o, await S.actorName(req), 'HR');
  if (!r.ok) return T.fail(res, r.status, r.message);
  await S.audit(req, 'Recruitment', `${c.name} accepted the offer; onboarding ${r.obId} started`, c.candId);
  await inbox.toRoles(['HR'], { icon: 'user-plus', text: `${c.name} joins on ${o.joiningDate}: onboarding ${r.obId} started`, link: 'hr-onboard' }, { except: req.user._id });
  ok(res, { message: r.message, onboardingId: r.obId });
};

/** A fresh accept link for an open offer (the old one stops working). Valid until the joining date, at most 30 days. */
async function newOfferLink(o) {
  const token = crypto.randomBytes(24).toString('base64url'), today = T.today();
  const until = T.addDays(today, 30) < o.joiningDate ? T.addDays(today, 30) : o.joiningDate;
  await Offer.updateOne({ _id: o._id }, { $set: { link: { hash: crypto.createHash('sha256').update(token).digest('hex'), expiresAt: new Date(until + 'T23:59:59'), createdAt: new Date() } } });
  return { token, expires: until };
}

/** POST /api/recruitment/candidates/:candId/offer/link (HR, Admin) – a new accept link for the open offer */
exports.offerLink = async (req, res) => {
  const c = await loadCand(req, res); if (!c) return;
  const o = await Offer.findOne({ candidate: c._id, status: 'Sent' });
  if (!o) return T.fail(res, 409, 'There is no open offer to send a link for.');
  const l = await newOfferLink(o);
  await S.audit(req, 'Recruitment', `Created an offer accept link for ${c.name} (valid until ${l.expires})`, c.candId);
  ok(res, { message: `Accept link for ${c.name}, valid until ${l.expires}. Earlier links stop working.`, token: l.token, expires: l.expires });
};

/* ── public offer page (token from the link; no sign-in) ── */
async function byToken(token) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(String(token || ''))) return {};
  const o = await Offer.findOne({ 'link.hash': crypto.createHash('sha256').update(String(token)).digest('hex') });
  if (!o) return {};
  const c = await Candidate.findById(o.candidate), j = c && await RecruitmentJob.findById(c.job, 'title department location').lean();
  return { o, c, j };
}
const offerPublic = (o, c, j) => ({ name: c.name, role: j ? j.title : '', department: j ? j.department : '', location: j ? j.location : '', ctc: o.ctc, joiningDate: o.joiningDate, status: o.status, expires: o.link && o.link.expiresAt, company: process.env.COMPANY_NAME || 'Bhave Technologies', offeredOn: o.createdAt });

/** GET /api/public/offers/:token */
exports.publicOffer = async (req, res) => {
  const { o, c, j } = await byToken(req.params.token);
  if (!o || !c) return T.fail(res, 404, 'This offer link is not valid. Ask HR for a new one.');
  if (o.status === 'Sent' && o.link.expiresAt < new Date()) return T.fail(res, 410, 'This offer link has expired. Ask HR for a new one.');
  if (!o.link.openedAt) await Offer.updateOne({ _id: o._id }, { $set: { 'link.openedAt': new Date() } });
  ok(res, { item: offerPublic(o, c, j) });
};

/** POST /api/public/offers/:token/accept | /decline { reason? } – the candidate decides */
exports.publicDecide = accept => async (req, res) => {
  const { o, c, j } = await byToken(req.params.token);
  if (!o || !c) return T.fail(res, 404, 'This offer link is not valid. Ask HR for a new one.');
  if (o.status !== 'Sent') return T.fail(res, 409, `This offer is already ${o.status.toLowerCase()}.`);
  if (o.link.expiresAt < new Date()) return T.fail(res, 410, 'This offer link has expired. Ask HR for a new one.');
  const who = `${c.name} (offer link)`;
  const AuditLog = require('../models/AuditLog');
  if (accept) {
    const r = await acceptCore(c, o, who, 'Candidate link');
    if (!r.ok) return T.fail(res, r.status, r.message);
    await AuditLog.create({ actorName: who, actorRole: 'PUBLIC', area: 'Recruitment', action: `${c.name} accepted the offer through the link; onboarding ${r.obId} started`, target: c.candId, ip: req.ip }).catch(() => {});
    await inbox.toRoles(['HR'], { icon: 'user-plus', text: `${c.name} accepted the offer (${j ? j.title : ''}), joining ${o.joiningDate}. Onboarding ${r.obId} started.`, link: 'hr-onboard' });
    return ok(res, { message: `Thank you, ${c.name.split(' ')[0]}. Your acceptance is recorded. HR will contact you before ${o.joiningDate}.`, item: offerPublic({ ...o.toObject(), status: 'Accepted' }, c, j) });
  }
  const reason = T.clean((req.body || {}).reason, 300);
  const done = await Offer.findOneAndUpdate({ _id: o._id, status: 'Sent' }, { $set: { status: 'Declined', decidedAt: new Date(), decidedVia: 'Candidate link' } }, { new: true });
  if (!done) return T.fail(res, 409, 'This offer was decided just now.');
  await Candidate.updateOne({ _id: c._id, stage: 'Offer' }, { $set: { stage: 'Rejected', rejectReason: 'Declined the offer' + (reason ? ': ' + reason : '') }, $push: { history: { by: who, action: 'Declined the offer through the link' + (reason ? ': ' + reason : '') } } });
  await AuditLog.create({ actorName: who, actorRole: 'PUBLIC', area: 'Recruitment', action: `${c.name} declined the offer through the link`, target: c.candId, ip: req.ip }).catch(() => {});
  await inbox.toRoles(['HR'], { icon: 'user-x', text: `${c.name} declined the offer (${j ? j.title : ''})${reason ? ': ' + reason : ''}`, link: 'hr-recruit' });
  ok(res, { message: 'Thank you for letting us know. Your answer is recorded.', item: offerPublic(done, c, j) });
};


/* ───────────── statistics ───────────── */

/** GET /api/recruitment/stats – the numbers at the top of the screen, within what this person may see */
exports.stats = async (req, res) => {
  const x = await ctx(req);
  const jobF = x.hr ? { status: 'Open' } : { status: 'Open', hiringManager: x.me ? x.me._id : null };
  const jobs = await RecruitmentJob.find(jobF, 'openings').lean();
  const cs = await candScope(req), today = T.today(), month = today.slice(0, 7);
  const [inProcess, applied, hired, ivs, offers, pendingReqs] = await Promise.all([
    Candidate.countDocuments({ $and: [cs, { stage: { $in: IN_PROCESS } }] }), Candidate.countDocuments({ $and: [cs, { stage: 'Applied' }] }),
    Candidate.countDocuments({ $and: [cs, { stage: 'Hired', hiredOn: { $regex: '^' + month } }] }),
    Interview.find({ rating: { $exists: false }, candidate: { $in: (await Candidate.find({ $and: [cs, { stage: { $in: IN_PROCESS } }] }, '_id').lean()).map(c => c._id) } }, 'date').lean(),
    x.hr ? Offer.countDocuments({ status: 'Sent' }) : null,
    x.admin ? RecruitmentJob.countDocuments({ status: 'Pending approval' }) : null,
  ]);
  ok(res, {
    openPositions: jobs.reduce((a, j) => a + j.openings, 0), openings: jobs.length, inProcess, newCandidates: applied,
    interviewsScheduled: ivs.filter(i => i.date >= today).length, awaitingFeedback: ivs.filter(i => i.date < today).length,
    ...(x.hr ? { offersOut: offers } : {}), hiredThisMonth: hired, ...(x.admin ? { requisitionsToApprove: pendingReqs } : {}),
  });
};

exports.readCand = readCand;
exports.IN_PROCESS = IN_PROCESS;
