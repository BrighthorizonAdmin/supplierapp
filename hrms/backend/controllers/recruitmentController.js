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
const { saveUpload, sendStored, detectType, storedExists } = require('../services/fileStore');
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
  req._rec = { me, hr: isHR(req), admin: req.role === 'ADMIN', uid: String(req.user._id) };
  return req._rec;
}
const isMine = (x, id) => !!(x.me && id && x.me._id.equals(id));
const jobVisible = (j, x, req) => x.hr || isMine(x, j.hiringManager) || (j.requisition && j.requisition.raisedBy && j.requisition.raisedBy.equals(req.user._id));

/* ───────────── output ───────────── */

/** HR-101: { per opening: { Applied, Screening, Interview, Offer, Hired, Rejected } } for the candidates matching `match` */
async function stageCounts(match) {
  const rows = await Candidate.aggregate([{ $match: match }, { $group: { _id: { job: '$job', stage: '$stage' }, n: { $sum: 1 } } }]);
  const m = new Map();
  for (const r of rows) { const k = String(r._id.job); if (!m.has(k)) m.set(k, {}); m.get(k)[r._id.stage] = r.n; }
  return id => Object.fromEntries(STAGES.map(s => [s, (m.get(String(id)) || {})[s] || 0]));
}

async function jobsOut(jobs) {
  const dir = await T.directory(jobs.map(j => j.hiringManager));
  // HR-101: candidates per stage for each opening (in process = Applied … Offer)
  const by = await stageCounts({ job: { $in: jobs.map(j => j._id) } });
  return jobs.map(j => {
    const m = dir.get(String(j.hiringManager)) || {}, r = j.requisition || {};
    return {
      id: j.jobId, title: j.title, department: j.department, location: j.location, openings: j.openings, band: j.band || '', employmentType: j.employmentType || 'Full-time', status: j.status, postedOn: j.postedOn || '',
      hiringManager: m.name || '', hiringManagerId: m.employeeId || '', stages: by(j._id), inProcess: IN_PROCESS.reduce((a, s) => a + by(j._id)[s], 0),
      description: j.description || '', post: { published: !(j.post && j.post.published === false), channels: (j.post && j.post.channels) || ['Careers page'], publishedAt: j.post && j.post.publishedAt || null, unpublishedAt: j.post && j.post.unpublishedAt || null, by: j.post && j.post.updatedByName || '', channelLog: (j.post && j.post.channelLog) || [] },
      onCareersPage: j.status === 'Open' && !(j.post && j.post.published === false),
      requisition: r.raisedByName ? { raisedBy: r.raisedByName, kind: r.kind, justification: r.justification || '', replaces: r.replaces && r.replaces.employeeId ? { employeeId: r.replaces.employeeId, name: r.replaces.name } : null, decidedBy: r.decision && r.decision.byName || '', selfApproved: !!(r.decision && r.decision.selfApproved), rejectReason: r.decision && r.decision.outcome === 'Rejected' ? r.decision.reason : '', raisedOn: j.createdAt } : null,
      openingsChange: j.openingsChange && j.openingsChange.to ? { from: j.openingsChange.from, to: j.openingsChange.to, reason: j.openingsChange.reason, by: j.openingsChange.requestedByName, at: j.openingsChange.at } : null,
      openingsHistory: j.openingsHistory || [],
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
      interviews: ivs.filter(i => i.candidate.equals(c._id)).map(i => ({ id: String(i._id), round: i.round, date: i.date, time: i.time, interviewer: (ivDir.get(String(i.interviewer)) || {}).name || i.interviewerName, interviewerId: (ivDir.get(String(i.interviewer)) || {}).employeeId || '', mode: i.mode, rating: i.rating || 0, recommendation: i.recommendation || '', feedback: i.feedback || '', mine: isMine(x, i.interviewer), status: i.status || 'Scheduled', cancelReason: i.cancelReason || '', changes: (i.changes || []).length })),
      readyForOffer: !!c.readyForOffer, readyBy: c.readyBy || '',
      // the offer (CTC) only for HR and Admin
      ...(x.hr ? { offer: o ? { ctc: o.ctc, joiningDate: o.joiningDate, status: o.status, ...termsOut(o), revisions: (o.revisions || []).map(v => ({ at: v.at, by: v.by, ctc: v.ctc, joiningDate: v.joiningDate, reason: v.reason, terms: v.terms || '' })), via: o.decidedVia || '', linkExpires: o.link && o.link.expiresAt || null, linkOpened: !!(o.link && o.link.openedAt) } : null, onboardingId: obs.get(String(c._id)) || '' } : {}),
      history: (c.history || []).map(h => ({ at: h.at, by: h.by, action: h.action, ...(h.to ? { from: h.from || '', to: h.to } : {}) })),
      // HR-099: every change of stage (applied first; older records written before 17 Dec 2026 may lack some)
      stages: [{ at: c.createdAt || null, on: c.appliedOn, by: (c.history && c.history[0] && c.history[0].by) || '', from: '', to: 'Applied' }, ...(c.history || []).filter(h => h.to).map(h => ({ at: h.at, by: h.by, from: h.from || '', to: h.to, note: h.action }))],
      // HR-099 (decided): notes for HR / Admin and the opening's hiring manager only (not interviewers)
      ...(x.hr || isMine(x, j.hiringManager) ? { notes: (c.notes || []).map(n => ({ id: n.noteId, text: n.text, by: n.byName, at: n.at, editedAt: n.editedAt || null, versions: (n.versions || []).map(v => ({ text: v.text, at: v.at })), withdrawn: !!n.withdrawnAt, withdrawnAt: n.withdrawnAt || null, withdrawReason: n.withdrawReason || '', mine: !!(x.uid && n.by && String(n.by) === x.uid) })) } : {}),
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
  if (!partial || b.band !== undefined) { v.band = T.clean(b.band, 40); if (requisition && v.band.length < 2) errs.push(['band', 'Give the salary band (e.g. ₹3–5 L)']); } // HR-094: required on a requisition
  if (b.description !== undefined) v.description = T.clean(b.description, 4000, true);
  if (!partial || b.employmentType !== undefined) { v.employmentType = b.employmentType || 'Full-time'; if (!['Full-time', 'Part-time', 'Intern'].includes(v.employmentType)) errs.push(['employmentType', 'Employment type: Full-time, Part-time or Intern']); }
  if (!partial || b.hiringManager !== undefined) {
    const id = String(b.hiringManager || '').toUpperCase();
    const m = T.EMP_ID_RX.test(id) ? await Employee.findOne({ employeeId: id, isActive: true, status: { $ne: 'Exited' } }, '_id') : null;
    if (!m) errs.push(['hiringManager', 'Choose the hiring manager']); else v.hiringManager = m._id;
  }
  return { v, errs };
}

/** POST /api/recruitment/jobs – HR-094 (decided 17 Dec 2026): every new opening starts as a manpower requisition that Admin approves */
exports.createJob = async (req, res) => T.fail(res, 409, 'A new opening starts as a manpower requisition (Raise requisition); it goes live once Admin approves it.');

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
    // HR-096 (decided 17 Dec 2026): a channel other than the careers page is added / taken down with its record (date, link)
    const now = (j.post && j.post.channels) || [], ext = c => c !== 'Careers page';
    if (Array.isArray(b.channels) && b.channels.every(c => CHANNELS.includes(c)) && (b.channels.some(c => ext(c) && !now.includes(c)) || now.some(c => ext(c) && !b.channels.includes(c)))) return T.fail(res, 409, 'Record a posting on LinkedIn, Naukri and the other channels with its date and link (Record posting), and take it down the same way.');
    if (!Array.isArray(b.channels) || !b.channels.every(c => CHANNELS.includes(c))) errs.push(['channels', `Channels: ${CHANNELS.join(', ')}`]);
    else { const ch = CHANNELS.filter(c => b.channels.includes(c)); if (JSON.stringify(ch) !== JSON.stringify((j.post && j.post.channels) || [])) { j.set('post.channels', ch); changed.push('channels'); } }
  }
  if (b.published !== undefined) {
    if (typeof b.published !== 'boolean') errs.push(['published', 'true or false']);
    else if (b.published && !(j.description || '').trim()) errs.push(['description', 'Add the job description before publishing the post']); // HR-096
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

/**
 * POST /api/recruitment/jobs/:jobId/post/channels (HR, Admin) { channel, postedOn, link } – HR-096 (decided 17 Dec 2026): records that
 * the job was posted on another channel (LinkedIn, Naukri, …): when, where (link or reference) and who. No automatic posting.
 */
exports.recordChannel = async (req, res) => {
  const { j } = await loadJob(req, res); if (!j) return;
  if (['Pending approval', 'Rejected'].includes(j.status)) return T.fail(res, 409, 'A requisition has no job post until it is approved.');
  if (!['Open', 'On hold'].includes(j.status)) return T.fail(res, 409, `${j.title} is ${j.status.toLowerCase()}; it is not posted anywhere new.`);
  const b = req.body || {}, link = T.clean(b.link, 300), errs = [];
  if (!CHANNELS.includes(b.channel) || b.channel === 'Careers page') errs.push(['channel', `Channel: ${CHANNELS.filter(c => c !== 'Careers page').join(', ')} (the careers page is published, not recorded)`]);
  if (!T.isoOk(b.postedOn) || b.postedOn > T.today()) errs.push(['postedOn', 'Posted on: a date, today or earlier']);
  else if (j.postedOn && b.postedOn < j.postedOn) errs.push(['postedOn', `Posted on cannot be before the opening went live (${j.postedOn})`]);
  if (link.length < 3) errs.push(['link', 'The link to the post, or a reference (e.g. Naukri job code)']);
  else if (/^https?:/i.test(link) && !/^https:\/\/[^\s]+$/i.test(link)) errs.push(['link', 'A link must start with https://']);
  if (errs.length) return T.bad(res, errs);
  if (((j.post && j.post.channelLog) || []).some(x => x.channel === b.channel && !x.removedOn)) return T.fail(res, 409, `${j.title} is already recorded as posted on ${b.channel}. Record it as taken down first.`);
  const by = await S.actorName(req);
  const done = await RecruitmentJob.findOneAndUpdate({ _id: j._id, status: { $in: ['Open', 'On hold'] } }, { $push: { 'post.channelLog': { channel: b.channel, postedOn: b.postedOn, link, by, at: new Date() } }, $addToSet: { 'post.channels': b.channel } }, { new: true });
  if (!done) return T.fail(res, 409, 'This opening changed just now.');
  await S.audit(req, 'Recruitment', `Job post ${j.title}: posted on ${b.channel} on ${b.postedOn} (${link})`, j.jobId);
  ok(res, { message: `${j.title}: recorded as posted on ${b.channel}`, item: (await jobsOut([done]))[0] }, 201);
};

/** POST /api/recruitment/jobs/:jobId/post/channels/:channel/remove (HR, Admin) { removedOn, note } – the posting was taken down */
exports.removeChannel = async (req, res) => {
  const { j } = await loadJob(req, res); if (!j) return;
  const ch = String(req.params.channel || ''), b = req.body || {}, note = T.clean(b.note, 200);
  const log = (j.post && j.post.channelLog) || [], i = log.findIndex(x => x.channel === ch && !x.removedOn);
  if (i < 0) return T.fail(res, 404, `${j.title} is not recorded as posted on ${ch}.`);
  if (!T.isoOk(b.removedOn) || b.removedOn > T.today() || b.removedOn < log[i].postedOn) return T.bad(res, [['removedOn', `Taken down on: a date from ${log[i].postedOn} to today`]]);
  const by = await S.actorName(req);
  const done = await RecruitmentJob.findOneAndUpdate({ _id: j._id, [`post.channelLog.${i}.removedOn`]: null }, { $set: { [`post.channelLog.${i}.removedOn`]: b.removedOn, [`post.channelLog.${i}.removedBy`]: by, [`post.channelLog.${i}.removedAt`]: new Date(), ...(note ? { [`post.channelLog.${i}.note`]: note } : {}) }, $pull: { 'post.channels': ch } }, { new: true });
  if (!done) return T.fail(res, 409, 'This posting changed just now.');
  await S.audit(req, 'Recruitment', `Job post ${j.title}: taken down from ${ch} on ${b.removedOn}${note ? ` (${note})` : ''}`, j.jobId);
  ok(res, { message: `${j.title}: taken down from ${ch}`, item: (await jobsOut([done]))[0] });
};

/** PUT /api/recruitment/jobs/:jobId (HR, Admin) – details and status (Open, On hold, Filled, Closed) of a live opening */
exports.updateJob = async (req, res) => {
  const { j } = await loadJob(req, res); if (!j) return;
  if (['Pending approval', 'Rejected'].includes(j.status)) return T.fail(res, 409, 'A requisition is approved or rejected, not edited here.');
  const b = req.body || {}, { v, errs } = await readJob(req, b, true);
  if (b.status !== undefined) { if (!['Open', 'On hold', 'Filled', 'Closed'].includes(b.status)) errs.push(['status', 'Status must be Open, On hold, Filled or Closed']); else v.status = b.status; }
  if (errs.length) return T.bad(res, errs);
  // HR-094 (decided 17 Dec 2026): more openings than approved wait for Admin (with the reason); fewer is HR's call
  let more = null;
  if (v.openings !== undefined && v.openings > j.openings) {
    const reason = T.clean(b.openingsReason, 500);
    if (reason.length < 5) return T.bad(res, [['openingsReason', `Say why ${v.openings} openings are needed instead of ${j.openings}: Admin approves the increase`]]);
    if (j.openingsChange && j.openingsChange.to) return T.fail(res, 409, `An increase to ${j.openingsChange.to} is already waiting for Admin.`);
    more = { to: v.openings, from: j.openings, reason }; delete v.openings;
  } else if (v.openings !== undefined && j.openingsChange && j.openingsChange.to && v.openings !== j.openings) return T.fail(res, 409, `An increase to ${j.openingsChange.to} is waiting for Admin; decide it first.`);
  const changed = Object.keys(v).filter(k => String(j[k]) !== String(v[k]));
  if (!changed.length && !more) return ok(res, { message: 'Nothing changed' });
  const by = await S.actorName(req);
  if (more) j.openingsChange = { ...more, requestedBy: req.user._id, requestedByName: by, at: new Date() };
  if (changed.includes('openings')) j.openingsHistory.push({ from: j.openings, to: v.openings, outcome: 'Reduced', byName: by, at: new Date() });
  Object.assign(j, v, { updatedBy: req.user._id }); await j.save();
  if (changed.length) await S.audit(req, 'Recruitment', `Edited opening ${j.title}`, j.jobId, changed);
  if (more) {
    await S.audit(req, 'Recruitment', `Asked to raise ${j.title} from ${more.from} to ${more.to} openings: ${more.reason}`, j.jobId);
    await inbox.toRoles(['ADMIN'], { email: 'requisition_request', icon: 'briefcase', text: `${by} asks to raise ${j.title} from ${more.from} to ${more.to} openings`, link: 'hr-recruit' }, { except: req.user._id });
  }
  ok(res, { message: more ? `${j.title}: the increase to ${more.to} openings is waiting for Admin${changed.length ? '; other changes saved' : ''}` : `${j.title} updated` });
};

/** POST /api/recruitment/jobs/:jobId/openings/:decision (Admin) approve | reject { note } – the waiting increase in openings */
exports.decideOpenings = async (req, res) => {
  const { j } = await loadJob(req, res); if (!j) return;
  const decision = req.params.decision, note = T.clean((req.body || {}).note, 500);
  if (!['approve', 'reject'].includes(decision)) return T.fail(res, 404, 'approve or reject');
  const ch = j.openingsChange; if (!ch || !ch.to) return T.fail(res, 409, 'No increase is waiting for approval.');
  if (decision === 'reject' && note.length < 3) return T.bad(res, [['note', 'Give a reason']]);
  const by = await S.actorName(req), self = !!(ch.requestedBy && ch.requestedBy.equals(req.user._id));
  const entry = { from: ch.from, to: ch.to, reason: ch.reason, requestedByName: ch.requestedByName, outcome: decision === 'approve' ? 'Approved' : 'Rejected', byName: by, at: new Date(), selfApproved: decision === 'approve' && self, note };
  const done = await RecruitmentJob.findOneAndUpdate({ _id: j._id, 'openingsChange.to': ch.to }, { ...(decision === 'approve' ? { $set: { openings: ch.to } } : {}), $unset: { openingsChange: 1 }, $push: { openingsHistory: entry } }, { new: true });
  if (!done) return T.fail(res, 409, 'This was decided just now.');
  await S.audit(req, 'Recruitment', `${entry.outcome} raising ${j.title} from ${ch.from} to ${ch.to} openings${entry.selfApproved ? ' – self-approved' : ''}${note ? `: ${note}` : ''}`, j.jobId);
  if (ch.requestedBy) await inbox.toUsers([ch.requestedBy], { email: 'requisition_decided', icon: 'briefcase', text: `Raising ${j.title} to ${ch.to} openings was ${entry.outcome.toLowerCase()}${note ? `: ${note}` : ''}`, link: 'hr-recruit' }, { except: req.user._id });
  ok(res, { message: `${j.title}: ${decision === 'approve' ? `${ch.to} openings` : `stays at ${ch.from} openings`}` });
};

/** POST /api/recruitment/requisitions (HR, Admin, Manager) { title, department, location, openings, kind, band, hiringManager, justification } */
exports.createRequisition = async (req, res) => {
  const b = req.body || {}, { v, errs } = await readJob(req, b, false, { requisition: true });
  const kind = b.kind || 'New position', just = T.clean(b.justification, 1000);
  if (!['New position', 'Replacement'].includes(kind)) errs.push(['kind', 'Type must be New position or Replacement']);
  if (just.length < 5) errs.push(['justification', 'Say why the position is needed']);
  // HR-094 (decided 17 Dec 2026): a replacement names the employee who is leaving or has left
  let replaces;
  if (kind === 'Replacement') {
    const rid = String(b.replaces || '').toUpperCase(), re = T.EMP_ID_RX.test(rid) ? await Employee.findOne({ employeeId: rid }, 'employeeId name status') : null;
    const leaving = re && (re.status === 'Exited' || await require('../models/EmployeeExit').exists({ employee: re._id, status: { $in: ['Pending approval', 'Serving notice', 'Completed'] } }));
    if (!re) errs.push(['replaces', 'Choose the employee being replaced']); else if (!leaving) errs.push(['replaces', `${re.name} is not leaving: a replacement is for someone who has left or is leaving`]); else replaces = { employee: re._id, employeeId: re.employeeId, name: re.name };
  }
  if (errs.length) return T.bad(res, errs);
  const x = await ctx(req), by = await S.actorName(req), jobId = 'J' + (await Counter.next('job', 100));
  await RecruitmentJob.create({ jobId, ...v, status: 'Pending approval', requisition: { raisedBy: req.user._id, raisedByEmployee: x.me ? x.me._id : undefined, raisedByName: by, kind, justification: just, ...(replaces ? { replaces } : {}) }, createdBy: req.user._id });
  await S.audit(req, 'Recruitment', `Raised requisition ${v.title} (${v.employmentType}, ${v.openings}, ${kind}${replaces ? ` for ${replaces.name}` : ''}, band ${v.band})`, jobId);
  await inbox.toRoles(['ADMIN'], { email: 'requisition_request', icon: 'briefcase', text: `Requisition to approve: ${v.title} (${v.openings}) from ${by}`, link: 'hr-recruit' }, { except: req.user._id });
  ok(res, { message: 'Requisition sent to Admin for approval', id: jobId }, 201);
};

/** POST /api/recruitment/requisitions/:jobId/approve (Admin) */
exports.approveRequisition = async (req, res) => {
  const { j } = await loadJob(req, res); if (!j) return;
  const by = await S.actorName(req);
  // HR-094 (decided 17 Dec 2026): an Admin may approve their own requisition; it is marked self-approved
  const self = !!(j.requisition && j.requisition.raisedBy && j.requisition.raisedBy.equals(req.user._id));
  const done = await RecruitmentJob.findOneAndUpdate({ _id: j._id, status: 'Pending approval' }, { $set: { status: 'Open', postedOn: T.today(), 'post.published': false, 'post.channels': [], 'requisition.decision': { by: req.user._id, byName: by, at: new Date(), outcome: 'Approved', selfApproved: self } } }, { new: true });
  if (!done) return T.fail(res, 409, `This requisition is already ${j.status.toLowerCase()}.`);
  await S.audit(req, 'Recruitment', `Approved requisition ${j.title} (${j.openings})${self ? ' – self-approved (raised by the same Admin)' : ''}`, j.jobId);
  await inbox.toUsers([j.requisition && j.requisition.raisedBy], { email: 'requisition_decided', icon: 'briefcase', text: `Your requisition for ${j.title} was approved and is open for candidates`, link: 'hr-recruit' }, { except: req.user._id });
  ok(res, { message: `${j.title} is now open for candidates. HR publishes the job post (with its description) when it is ready.` }); // HR-096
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
  await inbox.toUsers([j.requisition && j.requisition.raisedBy], { email: 'requisition_decided', icon: 'briefcase', text: `Your requisition for ${j.title} was rejected: ${reason}`, link: 'hr-recruit' }, { except: req.user._id });
  ok(res, { message: 'Requisition rejected' });
};

/* ───────────── candidates ───────────── */

/** Candidate filter for this request: HR all; a manager the candidates of their openings and those they interview. */
async function candScope(req) {
  const x = await ctx(req);
  if (x.hr) return {};
  if (!x.me) return { _id: null };
  const jobs = await RecruitmentJob.find({ hiringManager: x.me._id }, '_id').lean();
  const ivs = await Interview.find({ interviewer: x.me._id, status: { $ne: 'Cancelled' } }, 'candidate').lean(); // HR-103: not after their round is cancelled or moved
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
  if (storedExists(c.resume)) await S.audit(req, 'Recruitment', `Opened the CV of ${c.name}`, c.candId); // HR-133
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

/**
 * HR-097 (decided 17 Dec 2026): someone already in process (or hired) for an opening, matched by mobile number OR email,
 * cannot be added again for it. Returns 'phone', 'email' or ''. exceptId leaves one candidate out (editing).
 */
async function duplicateOf(jobId, v, exceptId) {
  const or = [...(v.phoneKey ? [{ phoneKey: v.phoneKey }] : []), ...(v.email ? [{ email: v.email }] : [])];
  if (!or.length) return '';
  const hit = await Candidate.findOne({ job: jobId, stage: { $in: [...IN_PROCESS, 'Hired'] }, $or: or, ...(exceptId ? { _id: { $ne: exceptId } } : {}) }, 'phoneKey email').lean();
  return !hit ? '' : v.phoneKey && hit.phoneKey === v.phoneKey ? 'phone' : 'email';
}
exports.duplicateOf = duplicateOf;
// the check and the insert run one at a time per opening, so two applications sent together cannot both pass
exports.oneAtATime = (jobId, fn) => require('../services/dayLock').withDayLock('cand|' + jobId, fn);

/** POST /api/recruitment/candidates (HR, Admin; multipart) { jobId, name, phone, email, source, experience, expectedCtc } + optional file (resume) */
exports.createCandidate = async (req, res) => {
  const b = req.body || {}, { v, errs } = readCand(b, false);
  const j = await RecruitmentJob.findOne({ jobId: String(b.jobId || '').toUpperCase() });
  if (!j) errs.push(['jobId', 'Choose an opening']); else if (j.status !== 'Open') errs.push(['jobId', `${j.title} is ${j.status.toLowerCase()}; candidates can be added only to an open position`]);
  if (req.file && !detectType(req.file)) errs.push(['file', 'The resume must be a PDF, JPG or PNG file']);
  if (errs.length) return T.bad(res, errs);
  const by = await S.actorName(req);
  const candId = await exports.oneAtATime(j._id, async () => {
    const dup = await duplicateOf(j._id, v);
    if (dup) { T.fail(res, 409, `This person is already a candidate for ${j.title} (same ${dup === 'phone' ? 'mobile number' : 'email'}).`); return null; }
    const resume = req.file ? saveUpload(req.file) : undefined, id = 'C' + (await Counter.next('candidate', 100));
    try { await Candidate.create({ candId: id, job: j._id, ...v, appliedOn: T.today(), resume, history: [{ by, action: `Added for ${j.title}` }], createdBy: req.user._id }); }
    catch (e) { if (e.code === 11000) { T.fail(res, 409, `This person is already a candidate for ${j.title}.`); return null; } throw e; }
    return id;
  });
  if (!candId) return;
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
  if ([...IN_PROCESS, 'Hired'].includes(c.stage) && (changed.includes('phone') || changed.includes('email'))) { // HR-097
    const dup = await duplicateOf(c.job, { phoneKey: changed.includes('phone') ? v.phoneKey : '', email: changed.includes('email') ? v.email : '' }, c._id);
    if (dup) return T.fail(res, 409, `Another candidate for this opening has that ${dup === 'phone' ? 'phone number' : 'email'}.`);
  }
  Object.assign(c, v); c.history.push({ by: await S.actorName(req), action: `Edited ${changed.join(', ')}` });
  try { await c.save(); } catch (e) { if (e.code === 11000) return T.fail(res, 409, 'Another candidate for this opening has that phone number.'); throw e; }
  await S.audit(req, 'Recruitment', `Edited candidate ${c.name}`, c.candId, changed);
  ok(res, { message: `${c.name} updated` });
};

/* ───────────── notes (HR-099, decided 17 Dec 2026) ───────────── */

const NOTE_MAX = 2000;
/** POST /api/recruitment/candidates/:candId/notes (HR, Admin) { text } */
exports.addNote = async (req, res) => {
  const c = await loadCand(req, res); if (!c) return;
  const text = T.clean((req.body || {}).text, NOTE_MAX + 1);
  if (text.length < 3) return T.bad(res, [['text', 'Write the note (at least 3 characters)']]);
  if (text.length > NOTE_MAX) return T.bad(res, [['text', `A note can be at most ${NOTE_MAX} characters`]]);
  if ((c.notes || []).length >= 500) return T.fail(res, 409, 'This candidate has too many notes.');
  const by = await S.actorName(req), noteId = 'N' + (await Counter.next('candnote', 100));
  await Candidate.updateOne({ _id: c._id }, { $push: { notes: { noteId, text, by: req.user._id, byName: by, at: new Date() } } });
  await S.audit(req, 'Recruitment', `Added a note on ${c.name} (${noteId})`, c.candId);
  ok(res, { message: 'Note saved', id: noteId }, 201);
};
async function ownNote(req, res) {
  const c = await loadCand(req, res); if (!c) return {};
  const n = (c.notes || []).find(x => x.noteId === String(req.params.noteId || '').toUpperCase());
  if (!n) { T.fail(res, 404, 'Note not found'); return {}; }
  if (!n.by || !n.by.equals(req.user._id)) { T.fail(res, 403, 'Only the person who wrote a note can change or withdraw it.'); return {}; }
  if (n.withdrawnAt) { T.fail(res, 409, 'This note was withdrawn.'); return {}; }
  return { c, n };
}
/** PUT /api/recruitment/candidates/:candId/notes/:noteId (the author) { text } – the earlier wording is kept */
exports.editNote = async (req, res) => {
  const { c, n } = await ownNote(req, res); if (!c) return;
  const text = T.clean((req.body || {}).text, NOTE_MAX + 1);
  if (text.length < 3) return T.bad(res, [['text', 'Write the note (at least 3 characters)']]);
  if (text.length > NOTE_MAX) return T.bad(res, [['text', `A note can be at most ${NOTE_MAX} characters`]]);
  if (text === n.text) return ok(res, { message: 'Nothing changed' });
  const done = await Candidate.updateOne({ _id: c._id, notes: { $elemMatch: { noteId: n.noteId, text: n.text, withdrawnAt: null } } },
    { $set: { 'notes.$.text': text, 'notes.$.editedAt': new Date() }, $push: { 'notes.$.versions': { text: n.text, at: n.editedAt || n.at } } });
  if (!done.modifiedCount) return T.fail(res, 409, 'The note was changed just now. Reload and try again.');
  await S.audit(req, 'Recruitment', `Corrected note ${n.noteId} on ${c.name}`, c.candId);
  ok(res, { message: 'Note corrected; the earlier wording is kept' });
};
/** POST /api/recruitment/candidates/:candId/notes/:noteId/withdraw (the author) { reason? } – kept, marked withdrawn */
exports.withdrawNote = async (req, res) => {
  const { c, n } = await ownNote(req, res); if (!c) return;
  const reason = T.clean((req.body || {}).reason, 300);
  const done = await Candidate.updateOne({ _id: c._id, notes: { $elemMatch: { noteId: n.noteId, withdrawnAt: null } } }, { $set: { 'notes.$.withdrawnAt': new Date(), 'notes.$.withdrawReason': reason } });
  if (!done.modifiedCount) return T.fail(res, 409, 'This note was withdrawn.');
  await S.audit(req, 'Recruitment', `Withdrew note ${n.noteId} on ${c.name}${reason ? ': ' + reason : ''}`, c.candId);
  ok(res, { message: 'Note withdrawn (it stays on record)' });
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
  const set = { stage: to, readyForOffer: false, ...(to === 'Rejected' ? { rejectReason: reason } : { rejectReason: '' }) };
  // moving a rejected candidate back is refused if the same person is in process for this opening again
  try {
    const done = await Candidate.findOneAndUpdate({ _id: c._id, stage: c.stage }, { $set: set, $push: { history: { by, action: `${c.stage} → ${to}${reason ? ': ' + reason : ''}`, from: c.stage, to } } }, { new: true });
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
/* HR-103 (decided 17 Dec 2026): rounds can be rescheduled or cancelled before feedback; one interviewer cannot have two
   rounds starting within an hour; feedback only from the start time; invites (.ics) to the interviewer and the candidate. */
const CLASH_MIN = 60;
const nowLocal = () => { const d = new Date(); return `${T.today()}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const mins = (date, time) => Date.parse(`${date}T${time}:00Z`) / 60000;
async function readSlot(b) {
  const errs = [];
  if (!T.isoOk(b.date) || b.date < T.today()) errs.push(['date', 'Pick today or a later date']);
  if (!T.HM_RX.test(String(b.time || ''))) errs.push(['time', 'Time must look like 11:00']);
  else if (T.isoOk(b.date) && `${b.date}T${b.time}` <= nowLocal()) errs.push(['time', 'That time has already passed']);
  if (!MODES.includes(b.mode)) errs.push(['mode', `Mode must be one of: ${MODES.join(', ')}`]);
  const iv = T.EMP_ID_RX.test(String(b.interviewer || '').toUpperCase()) ? await Employee.findOne({ employeeId: String(b.interviewer).toUpperCase(), isActive: true }, 'name user') : null;
  const u = iv && iv.user ? await User.findOne({ _id: iv.user, isActive: true, role: { $in: ['MANAGER', 'HR', 'ADMIN'] } }, '_id email') : null;
  if (!u) errs.push(['interviewer', 'Choose an interviewer who is a manager, HR or Admin']);
  return { errs, iv, email: u && u.email };
}
async function clashOf(interviewer, date, time, exceptId) {
  const same = await Interview.find({ interviewer, date, status: { $ne: 'Cancelled' }, rating: { $exists: false }, ...(exceptId ? { _id: { $ne: exceptId } } : {}) }, 'time candidate').lean();
  return same.find(o => Math.abs(mins(date, o.time) - mins(date, time)) < CLASH_MIN);
}
const invitePeople = async (ivDoc, cand, job, method, extra = {}) => {
  const e = await Employee.findById(ivDoc.interviewer, 'user name').lean(), u = e && e.user ? await User.findById(e.user, 'email').lean() : null;
  return require('../services/interviewInvite').send([u && u.email, cand.email], ivDoc, cand, job || { title: '' }, method, { interviewerName: ivDoc.interviewerName, ...extra });
};

exports.scheduleInterview = async (req, res) => {
  const c = await loadCand(req, res); if (!c) return;
  const b = req.body || {}, { errs, iv } = await readSlot(b);
  if (errs.length) return T.bad(res, errs);
  if (!['Applied', 'Screening', 'Interview'].includes(c.stage)) return T.fail(res, 409, `A candidate in ${c.stage} cannot be interviewed.`);
  const by = await S.actorName(req);
  // one at a time per interviewer (clash check) and per candidate (round number)
  const out = await require('../services/dayLock').withDayLock('ivr|' + iv._id, () => require('../services/dayLock').withDayLock('ivc|' + c._id, async () => {
    const clash = await clashOf(iv._id, b.date, b.time);
    if (clash) return { status: 409, message: `${iv.name} already has an interview at ${clash.time} that day. Pick a time at least an hour apart.` };
    const round = (await Interview.countDocuments({ candidate: c._id })) + 1;
    let doc;
    try { doc = await Interview.create({ candidate: c._id, round, date: b.date, time: b.time, interviewer: iv._id, interviewerName: iv.name, mode: b.mode, scheduledBy: req.user._id, uid: `${c.candId}-r${round}-${Date.now().toString(36)}@hrms`, seq: 0 }); }
    catch (e) { if (e.code === 11000) return { status: 409, message: 'Another round was booked for this candidate just now. Reload and try again.' }; throw e; }
    // HR-099: only if the stage is still what was read; the first round moves the stage. HR-103: a new round clears "ready for offer"
    const moved = await Candidate.updateOne({ _id: c._id, stage: c.stage }, { $set: { stage: 'Interview', readyForOffer: false }, $push: { history: { by, action: `Round ${round} scheduled with ${iv.name} on ${b.date} at ${b.time} (${b.mode})`, ...(c.stage !== 'Interview' ? { from: c.stage, to: 'Interview' } : {}) } } });
    if (!moved.modifiedCount) { await Interview.deleteOne({ _id: doc._id }); return { status: 409, message: 'Someone else changed this candidate just now. Reload and try again.' }; }
    return { doc, round };
  }));
  if (out.status) return T.fail(res, out.status, out.message);
  await S.audit(req, 'Recruitment', `Scheduled interview round ${out.round} for ${c.name} with ${iv.name} on ${b.date} ${b.time}`, c.candId);
  await inbox.toEmployees([iv._id], { email: 'interview_assigned', icon: 'calendar-plus', text: `Interview with ${c.name} on ${b.date} at ${b.time} (${b.mode}). Add it to your calendar from the candidate page.`, link: 'hr-recruit' });
  const job = await RecruitmentJob.findById(c.job, 'title').lean(), mail = await invitePeople(out.doc, c, job, 'REQUEST');
  ok(res, { message: `Interview set for ${b.date}, ${b.time} with ${iv.name}${mail.sent ? '; calendar invites emailed' : ''}`, id: String(out.doc._id), invitesEmailed: mail.sent, inviteNote: mail.reason }, 201);
};

async function loadRound(req, res) {
  const id = String(req.params.interviewId || '');
  const iv = S.isObjectId(id) ? await Interview.findById(id) : null;
  const c = iv && await Candidate.findById(iv.candidate);
  if (!iv || !c || !(await Candidate.exists({ $and: [{ _id: c._id }, await candScope(req)] }))) { T.fail(res, 404, 'Interview not found'); return {}; }
  return { iv, c };
}

/** PUT /api/recruitment/interviews/:interviewId (HR, Admin) { date, time, interviewer, mode, reason } – reschedule, before feedback */
exports.rescheduleInterview = async (req, res) => {
  const { iv, c } = await loadRound(req, res); if (!iv) return;
  if (iv.status === 'Cancelled') return T.fail(res, 409, 'This round was cancelled. Schedule a new one instead.');
  if (iv.rating) return T.fail(res, 409, 'Feedback for this round is already in.');
  if (['Hired', 'Rejected'].includes(c.stage)) return T.fail(res, 409, `${c.name} is already ${c.stage.toLowerCase()}.`);
  const b = { date: iv.date, time: iv.time, mode: iv.mode, ...(req.body || {}) };
  if (!b.interviewer) b.interviewer = ((await Employee.findById(iv.interviewer, 'employeeId').lean()) || {}).employeeId;
  const reason = T.clean(b.reason, 300), { errs, iv: who } = await readSlot(b);
  if (reason.length < 3) errs.push(['reason', 'Say why it is moved']);
  if (errs.length) return T.bad(res, errs);
  if (b.date === iv.date && b.time === iv.time && b.mode === iv.mode && who._id.equals(iv.interviewer)) return ok(res, { message: 'Nothing changed' });
  const by = await S.actorName(req), before = { date: iv.date, time: iv.time, interviewerName: iv.interviewerName, mode: iv.mode }, oldIv = iv.interviewer;
  const out = await require('../services/dayLock').withDayLock('ivr|' + who._id, async () => {
    const clash = await clashOf(who._id, b.date, b.time, iv._id);
    if (clash) return { status: 409, message: `${who.name} already has an interview at ${clash.time} that day. Pick a time at least an hour apart.` };
    const done = await Interview.findOneAndUpdate({ _id: iv._id, status: 'Scheduled', rating: { $exists: false }, seq: iv.seq || 0 },
      { $set: { date: b.date, time: b.time, mode: b.mode, interviewer: who._id, interviewerName: who.name }, $inc: { seq: 1 }, $push: { changes: { at: new Date(), by, from: before, reason } } }, { new: true });
    return done ? { done } : { status: 409, message: 'This round was changed just now. Reload and try again.' };
  });
  if (out.status) return T.fail(res, out.status, out.message);
  await Candidate.updateOne({ _id: c._id }, { $push: { history: { by, action: `Round ${iv.round} moved from ${before.date} ${before.time} (${before.interviewerName}, ${before.mode}) to ${b.date} ${b.time} (${who.name}, ${b.mode}): ${reason}` } } });
  await S.audit(req, 'Recruitment', `Rescheduled interview round ${iv.round} for ${c.name} to ${b.date} ${b.time} with ${who.name}: ${reason}`, c.candId);
  const job = await RecruitmentJob.findById(c.job, 'title').lean();
  if (!oldIv.equals(who._id)) {
    await inbox.toEmployees([oldIv], { email: 'interview_changed', icon: 'calendar-x', text: `Interview with ${c.name} on ${before.date} at ${before.time} no longer needs you (moved to ${who.name})`, link: 'hr-recruit' });
    await invitePeople({ ...iv.toObject(), ...before, interviewer: oldIv, seq: out.done.seq }, c, job, 'CANCEL', { note: `Moved to another interviewer: ${reason}` }).catch(() => {});
  }
  await inbox.toEmployees([who._id], { email: 'interview_changed', icon: 'calendar-plus', text: `Interview with ${c.name} ${oldIv.equals(who._id) ? 'moved to' : 'on'} ${b.date} at ${b.time} (${b.mode})`, link: 'hr-recruit' });
  const mail = await invitePeople(out.done, c, job, 'REQUEST', { note: `Changed: ${reason}` });
  ok(res, { message: `Round ${iv.round} moved to ${b.date}, ${b.time} with ${who.name}${mail.sent ? '; updated invites emailed' : ''}`, invitesEmailed: mail.sent });
};

/** POST /api/recruitment/interviews/:interviewId/cancel (HR, Admin) { reason } – before feedback; kept, marked cancelled */
exports.cancelInterview = async (req, res) => {
  const { iv, c } = await loadRound(req, res); if (!iv) return;
  const reason = T.clean((req.body || {}).reason, 300);
  if (reason.length < 3) return T.bad(res, [['reason', 'Say why it is cancelled']]);
  if (iv.rating) return T.fail(res, 409, 'Feedback for this round is already in.');
  const by = await S.actorName(req);
  const done = await Interview.findOneAndUpdate({ _id: iv._id, status: 'Scheduled', rating: { $exists: false } }, { $set: { status: 'Cancelled', cancelledAt: new Date(), cancelledBy: by, cancelReason: reason }, $inc: { seq: 1 } }, { new: true });
  if (!done) return T.fail(res, 409, 'This round is already cancelled or has its feedback.');
  await Candidate.updateOne({ _id: c._id }, { $push: { history: { by, action: `Round ${iv.round} (${iv.date} ${iv.time}, ${iv.interviewerName}) cancelled: ${reason}` } } });
  await S.audit(req, 'Recruitment', `Cancelled interview round ${iv.round} for ${c.name}: ${reason}`, c.candId);
  await inbox.toEmployees([iv.interviewer], { email: 'interview_changed', icon: 'calendar-x', text: `Interview with ${c.name} on ${iv.date} at ${iv.time} is cancelled: ${reason}`, link: 'hr-recruit' });
  const mail = await invitePeople(done, c, await RecruitmentJob.findById(c.job, 'title').lean(), 'CANCEL', { note: reason });
  ok(res, { message: `Round ${iv.round} cancelled${mail.sent ? '; cancellations emailed' : ''}` });
};

/** GET /api/recruitment/interviews/:interviewId/invite.ics – HR, Admin or the interviewer: add the round to a calendar */
exports.interviewInvite = async (req, res) => {
  const { iv, c } = await loadRound(req, res); if (!iv) return;
  const x = await ctx(req);
  if (!(x.hr || isMine(x, iv.interviewer))) return T.fail(res, 404, 'Interview not found');
  const job = await RecruitmentJob.findById(c.job, 'title').lean();
  const ics = require('../services/interviewInvite').build(iv, c, job || { title: '' }, iv.status === 'Cancelled' ? 'CANCEL' : 'REQUEST', { interviewerName: iv.interviewerName });
  res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="interview-${c.candId}-round-${iv.round}.ics"` }).send(ics);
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
  if (iv.status === 'Cancelled') return T.fail(res, 409, 'This round was cancelled.'); // HR-103
  if (`${iv.date}T${iv.time}` > nowLocal()) return T.fail(res, 409, `Feedback can be given once the interview has started (${iv.date} ${iv.time}).`);
  const by = await S.actorName(req);
  const done = await Interview.findOneAndUpdate({ _id: iv._id, rating: { $exists: false }, status: { $ne: 'Cancelled' } }, { $set: { rating, recommendation: rec, feedback: text, feedbackBy: by, feedbackAt: new Date() } }, { new: true });
  if (!done) return T.fail(res, 409, 'Feedback for this round is already in.');
  // HR-103 (decided): 'move forward' marks the candidate ready for an offer and tells HR; 'hold' clears it; 'reject' rejects
  const set = rec === 'reject' ? { stage: 'Rejected', rejectReason: 'Not selected after interview', readyForOffer: false } : rec === 'next' && c.stage === 'Interview' ? { readyForOffer: true, readyAt: new Date(), readyBy: by } : { readyForOffer: false };
  await Candidate.updateOne({ _id: c._id, stage: c.stage }, { $set: set, $push: { history: { by, action: `Round ${iv.round} feedback: ${rating}/5, ${rec === 'next' ? 'move forward' : rec}`, ...(rec === 'reject' ? { from: c.stage, to: 'Rejected' } : {}) } } });
  await S.audit(req, 'Recruitment', `Feedback for ${c.name} round ${iv.round}: ${rating}/5 (${rec})`, c.candId);
  if (rec === 'next' && c.stage === 'Interview') await inbox.toRoles(['HR'], { icon: 'user-check', text: `${c.name} is ready for an offer (round ${iv.round}, ${rating}/5 from ${by})`, link: 'hr-recruit?tab=offers' });
  ok(res, { message: rec === 'reject' ? `${c.name} rejected` : rec === 'next' ? 'Feedback saved; HR can now make an offer or set another round' : 'Feedback saved' });
};

/* ───────────── offers and hiring ───────────── */

/** POST /api/recruitment/candidates/:candId/offer (HR, Admin) { ctc, joiningDate } */
/**
 * The terms of an offer by type (decided 26 Dec 2026). b: { type, ctc | monthlyPay + hoursPerWeek | months + stipend + confirmedPay,
 * joiningDate }; cur: the open offer when revising (missing fields keep its values). → { v, errs } with v.ctc the annual figure.
 */
function offerTerms(b, cur = {}) {
  const pick = k => (b[k] === undefined || b[k] === '' ? cur[k] : b[k]), num = k => (pick(k) === undefined || pick(k) === null || pick(k) === '' ? undefined : Math.round(Number(pick(k))));
  const type = pick('type') || 'Full-time', doj = pick('joiningDate'), errs = [], v = { type, joiningDate: doj };
  if (!['Full-time', 'Part-time', 'Intern'].includes(type)) errs.push(['type', 'Type: Full-time, Part-time or Intern']);
  if (!T.isoOk(doj) || doj < T.today()) errs.push(['joiningDate', 'Joining date must be today or later']);
  if (type === 'Intern') {
    v.months = num('months'); v.stipend = num('stipend'); v.confirmedPay = num('confirmedPay') || 0;
    if (![3, 6].includes(v.months)) errs.push(['months', 'Internship of 3 or 6 months']);
    if (!(v.stipend >= 1)) errs.push(['stipend', 'Monthly stipend in rupees']);
    if (!(v.confirmedPay >= 0)) errs.push(['confirmedPay', 'Monthly pay after confirmation in rupees (or leave it empty)']);
    if (T.isoOk(doj) && v.months) { const d = new Date(doj + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + v.months); v.endDate = T.addDays(d.toISOString().slice(0, 10), -1); }
    v.ctc = (v.stipend || 0) * 12;
  } else if (type === 'Part-time') {
    v.monthlyPay = num('monthlyPay'); v.hoursPerWeek = num('hoursPerWeek');
    if (!(v.monthlyPay >= 1)) errs.push(['monthlyPay', 'Monthly salary in rupees']);
    if (!(v.hoursPerWeek >= 1 && v.hoursPerWeek <= 40)) errs.push(['hoursPerWeek', 'Hours per week: 1 to 40']);
    v.ctc = (v.monthlyPay || 0) * 12;
  } else { v.ctc = num('ctc'); if (!(v.ctc >= 1)) errs.push(['ctc', 'Annual CTC in rupees']); }
  return { v, errs };
}
/** One line for screens and history: the pay and terms of an offer. */
const termsText = o => (o.type === 'Intern' ? `Intern, ${o.months} months to ${o.endDate}: stipend ${inr(o.stipend)}/month${o.confirmedPay ? `, then ${inr(o.confirmedPay)}/month if confirmed` : ''}`
  : o.type === 'Part-time' ? `Part-time, ${o.hoursPerWeek} h/week: ${inr(o.monthlyPay)}/month` : `Full-time: CTC ${inr(o.ctc)}`);
const TERM_FIELDS = ['type', 'monthlyPay', 'hoursPerWeek', 'months', 'endDate', 'stipend', 'confirmedPay'];
const termsOut = o => Object.fromEntries(TERM_FIELDS.map(k => [k, o[k] ?? (k === 'type' ? 'Full-time' : null)]).concat([['terms', termsText({ ...o, type: o.type || 'Full-time' })]]));

/**
 * Decided 26 Dec 2026: making an offer cancels the candidate's interview rounds still booked for later (not yet rated), as
 * cancelling them by hand would: the interviewer is told and invites are withdrawn. Rounds already past are left for feedback.
 * → the cancelled rounds' numbers
 */
async function cancelBookedRounds(req, c, by) {
  const today = T.today(), now = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  const rounds = (await Interview.find({ candidate: c._id, status: 'Scheduled', rating: { $exists: false } })).filter(iv => iv.date > today || (iv.date === today && String(iv.time || '') > now));
  const reason = 'Offer made', job = rounds.length ? await RecruitmentJob.findById(c.job, 'title').lean() : null, done = [];
  for (const iv of rounds) {
    const upd = await Interview.findOneAndUpdate({ _id: iv._id, status: 'Scheduled', rating: { $exists: false } }, { $set: { status: 'Cancelled', cancelledAt: new Date(), cancelledBy: by, cancelReason: reason }, $inc: { seq: 1 } }, { new: true });
    if (!upd) continue;
    done.push(iv.round);
    await Candidate.updateOne({ _id: c._id }, { $push: { history: { by, action: `Round ${iv.round} (${iv.date} ${iv.time}, ${iv.interviewerName}) cancelled: ${reason}` } } });
    await S.audit(req, 'Recruitment', `Cancelled interview round ${iv.round} for ${c.name}: ${reason}`, c.candId);
    await inbox.toEmployees([iv.interviewer], { email: 'interview_changed', icon: 'calendar-x', text: `Interview with ${c.name} on ${iv.date} at ${iv.time} is cancelled: an offer was made`, link: 'hr-recruit' });
    try { await invitePeople(upd, c, job, 'CANCEL', { note: reason }); } catch (e) { console.error('[recruitment] cancel invite', e.message); }
  }
  return done;
}

exports.makeOffer = async (req, res) => {
  const c = await loadCand(req, res); if (!c) return;
  // the type comes from the opening (decided 26 Dec 2026), not from the form
  const job = await RecruitmentJob.findById(c.job, 'employmentType').lean() || {};
  const b = { ...(req.body || {}), type: job.employmentType || 'Full-time' }, { v, errs } = offerTerms(b), ctc = v.ctc;
  if (errs.length) return T.bad(res, errs);
  if (c.stage !== 'Interview') return T.fail(res, 409, c.stage === 'Offer' ? 'An offer is already out.' : `Interview ${c.name} before making an offer.`);
  { const bad = await openingProblem(c.job); if (bad) return T.fail(res, 409, bad); } // HR-105 (decided): no over-hiring
  const by = await S.actorName(req);
  try { await Offer.create({ candidate: c._id, ...v, by: req.user._id, byName: by }); }
  catch (e) { if (e.code === 11000) return T.fail(res, 409, 'An offer is already out.'); throw e; }
  await Candidate.updateOne({ _id: c._id, stage: 'Interview' }, { $set: { stage: 'Offer', readyForOffer: false }, $push: { history: { by, action: `Offer sent (${termsText(v)}), joining ${v.joiningDate}`, from: 'Interview', to: 'Offer' } } });
  await S.audit(req, 'Recruitment', `Offer sent to ${c.name}: ${termsText(v)}, joining ${v.joiningDate}`, c.candId);
  const l = await newOfferLink(await Offer.findOne({ candidate: c._id, status: 'Sent' }));
  const cancelled = await cancelBookedRounds(req, c, by);
  ok(res, { message: `Offer sent to ${c.name}. Share the accept link with them (valid until ${l.expires}).${cancelled.length ? ` Booked interview round${cancelled.length > 1 ? 's' : ''} ${cancelled.join(', ')} cancelled.` : ''}`, token: l.token, expires: l.expires, cancelledRounds: cancelled }, 201);
};

/** POST /api/recruitment/candidates/:candId/offer/decline (HR, Admin) */
exports.declineOffer = async (req, res) => {
  const c = await loadCand(req, res); if (!c) return;
  const o = await Offer.findOneAndUpdate({ candidate: c._id, status: 'Sent' }, { $set: { status: 'Declined', decidedAt: new Date() } }, { new: true });
  if (!o) return T.fail(res, 409, 'There is no open offer.');
  const by = await S.actorName(req);
  await Candidate.updateOne({ _id: c._id, stage: 'Offer' }, { $set: { stage: 'Rejected', rejectReason: 'Declined the offer' }, $push: { history: { by, action: 'Declined the offer', from: 'Offer', to: 'Rejected' } } });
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
  if (!resume) { // HR-105 (decided 17 Dec 2026)
    const bad = await openingProblem(c.job); if (bad) return { ok: false, status: 409, message: bad };
    if (o.joiningDate < today) return { ok: false, status: 409, message: `The joining date (${o.joiningDate}) has passed. HR revises the offer with a new date first.` };
  }
  let obId = null;
  const done = await withTransaction(async session => {
    const opt = session ? { session } : {};
    // HR-105: the position is taken first, so two acceptances cannot both fill the last one
    let took = false;
    if (!resume && j) {
      const upd = await RecruitmentJob.findOneAndUpdate({ _id: j._id, status: 'Open', openings: { $gt: 0 } }, { $inc: { openings: -1 } }, { new: true, ...opt });
      if (!upd) { const e = new Error(`${j.title} has no position left. Raise the openings or reopen it first.`); e.status = 409; throw e; }
      took = true;
      if (upd.openings === 0) await RecruitmentJob.updateOne({ _id: j._id }, { $set: { status: 'Filled' } }, opt);
    }
    if (!resume) {
      o = await Offer.findOneAndUpdate({ _id: o._id, status: 'Sent' }, { $set: { status: 'Accepted', decidedAt: new Date(), decidedVia: via } }, { new: true, ...opt });
      if (!o) { if (took && !session) await RecruitmentJob.updateOne({ _id: j._id }, { $inc: { openings: 1 }, $set: { status: 'Open' } }); const e = new Error('This offer was decided just now.'); e.status = 409; throw e; }
    }
    const hired = await Candidate.findOneAndUpdate({ _id: c._id, stage: 'Offer' }, { $set: { stage: 'Hired', hiredOn: today }, $push: { history: { by, action: `Offer accepted${via === 'Candidate link' ? ' through the offer link' : ''}; hired`, from: 'Offer', to: 'Hired' } } }, { new: true, ...opt });
    if (!hired && !resume && c.stage !== 'Hired') { // the candidate was moved meanwhile: give the position back
      if (took && !session) await RecruitmentJob.updateOne({ _id: j._id }, { $inc: { openings: 1 }, $set: { status: 'Open' } });
      const e = new Error(`${c.name} is no longer at the offer stage.`); e.status = 409; throw e;
    }
    // the joiner's onboarding (HR-035): one per candidate
    const existing = await Onboarding.findOne({ candidate: c._id }, 'obId', opt);
    obId = existing ? existing.obId : 'OB' + (await Counter.next('onboarding', 100));
    if (!existing) {
      await Onboarding.updateOne({ candidate: c._id }, { $setOnInsert: {
        obId, candidate: c._id, name: c.name, designation: j ? j.title.slice(0, 80) : 'New joiner', department: j ? j.department : '', reportsTo: j ? j.hiringManager : undefined,
        location: j ? j.location : '', joiningDate: o.joiningDate, ctc: o.ctc, phone: c.phone, email: '',
        employmentType: o.type || 'Full-time', ...(o.type === 'Intern' && o.endDate ? { contractEnd: o.endDate } : {}),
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

/** HR-105 (decided 17 Dec 2026): an offer is made / accepted only for an opening that is Open with a position left. */
async function openingProblem(jobId) {
  const j = await RecruitmentJob.findById(jobId, 'title status openings').lean();
  if (!j) return 'The opening no longer exists.';
  if (j.status !== 'Open') return `${j.title} is ${String(j.status).toLowerCase()}. Reopen it before making or accepting an offer.`;
  if (!(j.openings > 0)) return `${j.title} has no position left. Raise the openings (Admin approves) before making or accepting an offer.`;
  return '';
}

/** PUT /api/recruitment/candidates/:candId/offer (HR, Admin) { ctc?, joiningDate?, reason } – revise an open offer */
exports.reviseOffer = async (req, res) => {
  const c = await loadCand(req, res); if (!c) return;
  const o = await Offer.findOne({ candidate: c._id, status: 'Sent' });
  if (!o) return T.fail(res, 409, 'There is no open offer to revise.');
  // an offer keeps its type when revised
  const cur = { ...o.toObject(), type: o.type || 'Full-time' }, b = { ...(req.body || {}), type: cur.type }, { v, errs } = offerTerms(b, cur), ctc = v.ctc, doj = v.joiningDate, reason = T.clean(b.reason, 300);
  if (reason.length < 3) errs.push(['reason', 'Say why the offer changes']);
  if (errs.length) return T.bad(res, errs);
  const before = termsText(cur), after = termsText(v);
  if (before === after && doj === o.joiningDate) return T.fail(res, 400, 'Nothing changed: give new terms or a new joining date.');
  const by = await S.actorName(req);
  const done = await Offer.findOneAndUpdate({ _id: o._id, status: 'Sent', ctc: o.ctc, joiningDate: o.joiningDate }, { $set: { ...Object.fromEntries(TERM_FIELDS.map(k => [k, v[k] ?? null])), ctc, joiningDate: doj }, $push: { revisions: { at: new Date(), by, ctc: o.ctc, joiningDate: o.joiningDate, reason, terms: before } } }, { new: true });
  if (!done) return T.fail(res, 409, 'The offer was changed or decided just now. Reload and try again.');
  const l = await newOfferLink(done); // the old link stops working
  const bothFull = cur.type === 'Full-time' && v.type === 'Full-time';
  const what = [before !== after ? (bothFull ? `CTC ${inr(o.ctc)} → ${inr(ctc)}` : `${before} → ${after}`) : '', doj !== o.joiningDate ? `joining ${o.joiningDate} → ${doj}` : ''].filter(Boolean).join('; ');
  await Candidate.updateOne({ _id: c._id }, { $push: { history: { by, action: `Offer revised: ${what}: ${reason}` } } });
  await S.audit(req, 'Recruitment', `Revised the offer to ${c.name}: ${what}: ${reason}`, c.candId);
  ok(res, { message: `Offer revised (${what}). Share the new accept link (valid until ${l.expires}); the old one no longer works.`, token: l.token, expires: l.expires });
};

async function letterFor(o, c) {
  const company = (await require('../services/payrollCalc').getSettings()).company || {};
  if (!company.name) return { err: 'Add the company name in Settings › Payroll before issuing letters.' };
  const j = await RecruitmentJob.findById(c.job, 'title department location hiringManager').lean() || {}, m = j.hiringManager ? await Employee.findById(j.hiringManager, 'name').lean() : null;
  const pdf = await require('../services/offerPdf').offerPdf({ company: { name: company.name, address: company.address, city: company.city }, ref: `OFR-${c.candId}`, issued: T.today(),
    name: c.name, role: j.title || '', department: j.department || '', location: j.location || '', manager: m ? m.name : '', ctc: o.ctc, joiningDate: o.joiningDate,
    type: o.type || 'Full-time', monthlyPay: o.monthlyPay, hoursPerWeek: o.hoursPerWeek, months: o.months, endDate: o.endDate, stipend: o.stipend, confirmedPay: o.confirmedPay,
    acceptBy: o.status === 'Sent' && o.link && o.link.expiresAt ? new Date(o.link.expiresAt).toLocaleDateString('en-CA') : '', probationMonths: 6, noticeDays: 30, noticeProbationDays: 15, revised: (o.revisions || []).length });
  return { pdf, name: `${o.type === 'Intern' ? 'Internship-offer-letter' : 'Offer-letter'}-${c.name.replace(/\W+/g, '-')}.pdf` };
}
/** GET /api/recruitment/candidates/:candId/offer/letter.pdf (HR, Admin) – HR-105 */
exports.offerLetterPdf = async (req, res) => {
  const c = await loadCand(req, res); if (!c) return;
  const o = await Offer.findOne({ candidate: c._id, status: { $in: ['Sent', 'Accepted'] } }).sort({ createdAt: -1 });
  if (!o) return T.fail(res, 404, 'There is no offer for this candidate.');
  const r = await letterFor(o, c); if (r.err) return T.fail(res, 409, r.err);
  await S.audit(req, 'Recruitment', `Downloaded the offer letter for ${c.name}`, c.candId);
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${r.name}"` }).send(r.pdf);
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

/**
 * POST /api/recruitment/candidates/:candId/offer/email (HR, Admin) { base } – emails the candidate their offer: a fresh accept
 * link (earlier links stop working) and the offer letter PDF. Uses the same switch as other emails (NOTIFY_EMAIL_ENABLED and
 * SMTP), so a test server never emails real people; that is checked before the link is replaced, so a refusal changes nothing.
 * base: the app's address the link opens (PUBLIC_APP_URL on the server wins when set).
 */
exports.emailOffer = async (req, res) => {
  const c = await loadCand(req, res); if (!c) return;
  const N = require('../services/notify');
  const o = await Offer.findOne({ candidate: c._id, status: 'Sent' });
  if (!o || c.stage !== 'Offer') return T.fail(res, 409, 'There is no open offer to email.');
  if (!c.email) return T.fail(res, 409, `${c.name} has no email address. Add it to the candidate first.`);
  if (!N.noticesEnabled()) return T.fail(res, 409, `Email is switched off on this server (${N.emailConfigured() ? 'NOTIFY_EMAIL_ENABLED is not true' : 'email (SMTP) is not configured'}). Nothing was sent; copy the accept link and share it instead.`);
  const base = String(process.env.PUBLIC_APP_URL || (req.body || {}).base || '').trim().replace(/#.*$/, '');
  if (!/^https?:\/\/[^\s"'<>]{3,200}$/.test(base)) return T.bad(res, [['base', 'The app address the link opens is missing']]);
  const company = ((await require('../services/payrollCalc').getSettings()).company || {}).name || '';
  if (!company) return T.fail(res, 409, 'Add the company name in Settings › Payroll before issuing letters.');
  const j = await RecruitmentJob.findById(c.job, 'title').lean() || {};
  const l = await newOfferLink(o), url = `${base}#/offer/${l.token}`;
  const letter = await letterFor(await Offer.findById(o._id), c); // with the new link's accept-by date
  if (letter.err) return T.fail(res, 409, letter.err);
  const text = [`Dear ${c.name.trim().split(/\s+/)[0]},`, '', `We are pleased to offer you the position of ${j.title || 'the role'} at ${company}. Your offer letter is attached.`, '',
    'Please read it and accept or decline the offer here:', url, '', `This link is valid until ${l.expires}.`, '', 'Regards,', `HR Team, ${company}`].join('\n');
  const r = await N.sendNotice([c.email], `Your offer from ${company}${j.title ? ': ' + j.title : ''}`, text, [{ filename: letter.name, content: letter.pdf, contentType: 'application/pdf' }], { event: 'offer_letter' });
  const by = await S.actorName(req);
  if (!r.sent) { await S.audit(req, 'Recruitment', `Offer email to ${c.name} failed (${r.reason}); a new accept link was made`, c.candId); return T.fail(res, 502, `The offer email could not be sent (${r.reason}). A new accept link was made: copy it with New link and share it instead.`); }
  await Candidate.updateOne({ _id: c._id }, { $push: { history: { by, action: `Offer emailed to ${c.email} (link valid until ${l.expires})` } } });
  await S.audit(req, 'Recruitment', `Emailed the offer to ${c.name} (${c.email}) with the offer letter; link valid until ${l.expires}`, c.candId);
  ok(res, { message: `Offer emailed to ${c.email} with the offer letter. Earlier links no longer work; this one is valid until ${l.expires}.`, expires: l.expires });
};

/* ── public offer page (token from the link; no sign-in) ── */
async function byToken(token) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(String(token || ''))) return {};
  const o = await Offer.findOne({ 'link.hash': crypto.createHash('sha256').update(String(token)).digest('hex') });
  if (!o) return {};
  const c = await Candidate.findById(o.candidate), j = c && await RecruitmentJob.findById(c.job, 'title department location').lean();
  return { o, c, j };
}
// co: the company name from Settings › Payroll › Company (coNameOf)
const offerPublic = (o, c, j, co) => ({ name: c.name, role: j ? j.title : '', department: j ? j.department : '', location: j ? j.location : '', ctc: o.ctc, joiningDate: o.joiningDate, status: o.status, expires: o.link && o.link.expiresAt, company: co || process.env.COMPANY_NAME || '', offeredOn: o.createdAt, ...termsOut(o) });
const coNameOf = async () => ((await require('../services/payrollCalc').getSettings()).company || {}).name || '';

/** GET /api/public/offers/:token */
exports.publicOffer = async (req, res) => {
  const { o, c, j } = await byToken(req.params.token);
  if (!o || !c) return T.fail(res, 404, 'This offer link is not valid. Ask HR for a new one.');
  if (o.status === 'Sent' && o.link.expiresAt < new Date()) return T.fail(res, 410, 'This offer link has expired. Ask HR for a new one.');
  if (!o.link.openedAt) await Offer.updateOne({ _id: o._id }, { $set: { 'link.openedAt': new Date() } });
  ok(res, { item: offerPublic(o, c, j, await coNameOf()) });
};

/** GET /api/public/offers/:token/letter.pdf – HR-105 (decided): the candidate downloads their letter while the link is valid */
exports.publicOfferLetter = async (req, res) => {
  const { o, c } = await byToken(req.params.token);
  if (!o || !c || o.status === 'Declined') return T.fail(res, 404, 'This offer link is not valid. Ask HR for a new one.');
  if (o.status === 'Sent' && o.link.expiresAt < new Date()) return T.fail(res, 410, 'This offer link has expired. Ask HR for a new one.');
  const r = await letterFor(o, c); if (r.err) return T.fail(res, 409, 'The offer letter is not ready yet. Please contact HR.');
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${r.name}"`, 'Cache-Control': 'no-store' }).send(r.pdf);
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
    await inbox.toRoles(['HR'], { email: 'offer_response', icon: 'user-plus', text: `${c.name} accepted the offer (${j ? j.title : ''}), joining ${o.joiningDate}. Onboarding ${r.obId} started.`, link: 'hr-onboard' });
    return ok(res, { message: `Thank you, ${c.name.split(' ')[0]}. Your acceptance is recorded. HR will contact you before ${o.joiningDate}.`, item: offerPublic({ ...o.toObject(), status: 'Accepted' }, c, j, await coNameOf()) });
  }
  const reason = T.clean((req.body || {}).reason, 300);
  const done = await Offer.findOneAndUpdate({ _id: o._id, status: 'Sent' }, { $set: { status: 'Declined', decidedAt: new Date(), decidedVia: 'Candidate link' } }, { new: true });
  if (!done) return T.fail(res, 409, 'This offer was decided just now.');
  await Candidate.updateOne({ _id: c._id, stage: 'Offer' }, { $set: { stage: 'Rejected', rejectReason: 'Declined the offer' + (reason ? ': ' + reason : '') }, $push: { history: { by: who, action: 'Declined the offer through the link' + (reason ? ': ' + reason : ''), from: 'Offer', to: 'Rejected' } } });
  await AuditLog.create({ actorName: who, actorRole: 'PUBLIC', area: 'Recruitment', action: `${c.name} declined the offer through the link`, target: c.candId, ip: req.ip }).catch(() => {});
  await inbox.toRoles(['HR'], { email: 'offer_response', icon: 'user-x', text: `${c.name} declined the offer (${j ? j.title : ''})${reason ? ': ' + reason : ''}`, link: 'hr-recruit' });
  ok(res, { message: 'Thank you for letting us know. Your answer is recorded.', item: offerPublic(done, c, j, await coNameOf()) });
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
    Interview.find({ rating: { $exists: false }, status: { $ne: 'Cancelled' }, candidate: { $in: (await Candidate.find({ $and: [cs, { stage: { $in: IN_PROCESS } }] }, '_id').lean()).map(c => c._id) } }, 'date').lean(),
    x.hr ? Offer.countDocuments({ status: 'Sent' }) : null,
    x.admin ? RecruitmentJob.countDocuments({ status: 'Pending approval' }) : null,
  ]);
  ok(res, {
    openPositions: jobs.reduce((a, j) => a + j.openings, 0), openings: jobs.length, inProcess, newCandidates: applied,
    interviewsScheduled: ivs.filter(i => i.date >= today).length, awaitingFeedback: ivs.filter(i => i.date < today).length,
    ...(x.hr ? { offersOut: offers } : {}), hiredThisMonth: hired, ...(x.admin ? { requisitionsToApprove: pendingReqs } : {}),
  });
};

/**
 * GET /api/recruitment/pipeline?jobId=&status= – HR-101: candidates per stage, in total and for each opening, with the
 * openings summary. HR / Admin: every opening; a manager: the openings they hire for (and candidates they interview,
 * counted in the totals the same way as the board shows them). Default: openings that are Open or On hold.
 */
exports.pipeline = async (req, res) => {
  const x = await ctx(req), q = req.query, and = [];
  if (!x.hr) and.push({ hiringManager: x.me ? x.me._id : null });
  if (q.jobId) and.push({ jobId: String(q.jobId).toUpperCase() });
  else if (q.status === 'all') and.push({ status: { $nin: ['Pending approval', 'Rejected'] } });
  else and.push({ status: { $in: q.status && ['Open', 'On hold', 'Filled', 'Closed'].includes(q.status) ? [q.status] : ['Open', 'On hold'] } });
  const jobs = await RecruitmentJob.find({ $and: and }, 'jobId title department location openings status postedOn hiringManager').sort({ createdAt: -1 }).limit(500).lean();
  if (q.jobId && !jobs.length) return T.fail(res, 404, 'Opening not found');
  const by = await stageCounts({ job: { $in: jobs.map(j => j._id) } }), dir = await T.directory(jobs.map(j => j.hiringManager));
  const scope = await candScope(req), totalsRows = await Candidate.aggregate([{ $match: { $and: [scope, q.jobId ? { job: jobs[0]._id } : {}] } }, { $group: { _id: '$stage', n: { $sum: 1 } } }]);
  const totals = Object.fromEntries(STAGES.map(s => [s, (totalsRows.find(r => r._id === s) || {}).n || 0]));
  const openings = jobs.map(j => { const st = by(j._id); return { id: j.jobId, title: j.title, department: j.department, location: j.location, status: j.status, postedOn: j.postedOn || '',
    hiringManager: (dir.get(String(j.hiringManager)) || {}).name || '', openingsLeft: j.openings, stages: st, inProcess: IN_PROCESS.reduce((a, s) => a + st[s], 0), total: STAGES.reduce((a, s) => a + st[s], 0) }; });
  ok(res, { stages: STAGES, totals: { ...totals, inProcess: IN_PROCESS.reduce((a, s) => a + totals[s], 0) }, openings, summary: { openings: openings.length, positionsLeft: openings.reduce((a, o) => a + o.openingsLeft, 0), inProcess: openings.reduce((a, o) => a + o.inProcess, 0), hired: openings.reduce((a, o) => a + o.stages.Hired, 0) } });
};

exports.readCand = readCand;
exports.IN_PROCESS = IN_PROCESS;
