/**
 * Employee self-service for the records managers act on (leave, attendance corrections, timesheet, tasks, performance),
 * plus the HR/Admin final steps (final leave approval, applying an approved attendance correction).
 * Every route works on the signed-in user's own record; an employee ID in the body or URL is never trusted for "mine" routes.
 */
const Attendance = require('../models/Attendance');
const AttendanceCorrection = require('../models/AttendanceCorrection');
const LeaveRequest = require('../models/LeaveRequest');
const WorkLog = require('../models/WorkLog');
const Task = require('../models/Task');
const Goal = require('../models/Goal');
const PerformanceReview = require('../models/PerformanceReview');
const Employee = require('../models/Employee');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const inbox = require('../services/inbox');
const { balanceFor } = require('./managerTimeController');
const { UNLIMITED } = require('../config/leavePolicy');
const SC = require('../services/schedule');
const Holiday = require('../models/Holiday');
const { lockReason } = require('../services/attLock');
const { getPolicy } = require('../services/leavePolicy');
const { saveUpload, detectType } = require('../services/fileStore');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const mins = hm => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };

/* ───────────── Leave ───────────── */

/** POST /api/leaves { type, from, to, reason, halfDay } */
exports.applyLeave = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const b = req.body, errs = [], type = b.type, from = b.from, to = b.to || b.from, reason = T.clean(b.reason, 1000);
  if (!LeaveRequest.TYPES.includes(type)) errs.push(['type', 'Choose a leave type']);
  if (!T.isoOk(from)) errs.push(['from', 'Start date must look like 2026-12-04']);
  if (!T.isoOk(to)) errs.push(['to', 'End date must look like 2026-12-04']);
  if (reason.length < 3) errs.push(['reason', 'Give a reason']);
  if (!errs.length && to < from) errs.push(['to', 'End date cannot be before the start date']);
  if (!errs.length && T.daysBetween(from, to) > 90) errs.push(['to', 'A request can cover at most 90 days']);
  if (!errs.length && from.slice(0, 4) !== to.slice(0, 4)) errs.push(['to', 'Split a request that crosses into the next year']);
  const half = b.halfDay === true || b.halfDay === 'true';
  if (!errs.length && half && from !== to) errs.push(['halfDay', 'A half day must be a single date']);
  if (errs.length) return T.bad(res, errs);
  if (!errs.length && type === 'Optional holiday') {
    // only a day that is an optional holiday in the employee's own state list (and for their department)
    if (from !== to || half) return T.bad(res, [['to', 'An optional holiday is a single full day']]);
    const st = SC.stateOf(await SC.officeStates(), m.office);
    const h = st && await Holiday.findOne({ active: true, type: 'Optional', state: st, date: from, department: { $in: ['All departments', m.department] } }).lean();
    if (!h) return T.bad(res, [['from', `${from} is not an optional holiday for your office${st ? ' (' + st + ' list)' : ''}`]]);
  }
  const days = half ? 0.5 : T.daysBetween(from, to) + 1;
  if (await LeaveRequest.exists({ employee: m._id, status: { $in: ['Pending', 'Manager approved', 'Approved'] }, from: { $lte: to }, to: { $gte: from } })) return T.fail(res, 409, 'You already have a leave request on those dates.');
  if (!UNLIMITED.includes(type)) {
    const bal = (await balanceFor(await Employee.findById(m._id).select('leaveOverrides'), +from.slice(0, 4))).find(x => x.type === type);
    const pending = (await LeaveRequest.aggregate([{ $match: { employee: m._id, type, status: { $in: ['Pending', 'Manager approved'] }, from: { $gte: from.slice(0, 4) + '-01-01', $lte: from.slice(0, 4) + '-12-31' } } }, { $group: { _id: null, d: { $sum: '$days' } } }]))[0];
    if (bal && days + (pending ? pending.d : 0) > bal.remaining) return T.fail(res, 400, `You have ${bal.remaining} day(s) of ${type} left. Apply for Loss of pay for the rest.`);
  }
  const pol = (await getPolicy()).find(p => p.type === type);
  if (req.file && !detectType(req.file)) return T.bad(res, [['file', 'The document must be a PDF, JPG or PNG file']]);
  if (pol && pol.docAfter && days > pol.docAfter && !req.file) return T.bad(res, [['file', `${type} over ${pol.docAfter} day(s) needs a supporting document`]]);
  const attachment = req.file ? saveUpload(req.file) : undefined;
  const by = await S.actorName(req), requestId = 'LV' + (await Counter.next('leave', 100));
  await LeaveRequest.create({ requestId, employee: m._id, type, from, to, days, halfDay: half, reason, attachment, history: [{ by, action: attachment ? 'Applied with a document' : 'Applied' }] });
  await S.audit(req, 'Leave', `Applied for ${days} day(s) of ${type}, ${from} to ${to}`, requestId);
  await inbox.toApprover(m, { icon: 'plane', text: `${by} applied for ${days} day(s) of ${type.toLowerCase()} from ${from}`, link: 'hr-leave' });
  ok(res, { message: m.reportingManager ? 'Leave applied. It goes to your reporting manager first.' : 'Leave applied. You have no reporting manager, so it goes to HR.', id: requestId }, 201);
};

/** GET /api/leaves/mine */
exports.myLeaves = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const items = await LeaveRequest.find({ employee: m._id }).sort({ from: -1 }).limit(200).lean();
  const emp = await Employee.findById(m._id).select('leaveOverrides');
  ok(res, { balance: await balanceFor(emp, +T.today().slice(0, 4)), items: items.map(l => ({ id: l.requestId, type: l.type, from: l.from, to: l.to, days: l.days, reason: l.reason, status: l.status, managerComment: l.managerDecision && l.managerDecision.comment || '', hrComment: l.hrDecision && l.hrDecision.comment || '', halfDay: l.halfDay, attachment: !!(l.attachment && l.attachment.storageName), cancelReason: l.cancelReason || '' })) });
};

/** POST /api/leaves/:requestId/cancel – the employee, for their own request */
exports.cancelLeave = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const l = await LeaveRequest.findOne({ requestId: String(req.params.requestId || '').toUpperCase() });
  if (!l) return T.fail(res, 404, 'Leave request not found');
  if (!l.employee.equals(m._id)) return T.fail(res, 403, 'You can only cancel your own leave.');
  if (!['Pending', 'Manager approved'].includes(l.status)) return T.fail(res, 409, `A ${l.status.toLowerCase()} request cannot be cancelled here. Ask HR.`);
  l.status = 'Cancelled'; l.history.push({ by: await S.actorName(req), action: 'Cancelled by employee' });
  await l.save();
  await S.audit(req, 'Leave', `Cancelled ${l.type}, ${l.from} to ${l.to}`, l.requestId);
  ok(res, { message: 'Leave cancelled.' });
};

/** GET /api/leaves?status= – HR/Admin: every request */
exports.allLeaves = async (req, res) => {
  const pg = T.page(req.query), f = {};
  if (req.query.status) f.status = T.clean(req.query.status, 20);
  const [total, items] = await Promise.all([LeaveRequest.countDocuments(f), LeaveRequest.find(f).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean()]);
  const dir = await T.directory(items.map(i => i.employee));
  ok(res, { items: items.map(l => ({ id: l.requestId, ...T.person(dir.get(String(l.employee))), type: l.type, from: l.from, to: l.to, days: l.days, reason: l.reason, status: l.status, managerStatus: l.managerDecision && l.managerDecision.outcome || 'Pending' })), pagination: T.pageMeta(pg, total) });
};

async function hrDecide(req, res, approve) {
  const m = await T.me(req, res); if (!m) return;
  const l = await LeaveRequest.findOne({ requestId: String(req.params.requestId || '').toUpperCase() });
  if (!l) return T.fail(res, 404, 'Leave request not found');
  if (l.employee.equals(m._id)) return T.fail(res, 403, 'You cannot approve or reject your own leave.');
  const emp = await Employee.findById(l.employee, 'name reportingManager').lean();
  // The manager's step must come first. Someone with no reporting manager goes straight to HR.
  const allowed = l.status === 'Manager approved' || (l.status === 'Pending' && !emp.reportingManager);
  if (!allowed) return T.fail(res, 409, l.status === 'Pending' ? 'The reporting manager has not approved this yet.' : `This request is already ${l.status.toLowerCase()}.`);
  const comment = T.clean(req.body.comment, 1000);
  if (!approve && comment.length < 3) return T.bad(res, [['comment', 'Give a reason for rejecting']]);
  const by = await S.actorName(req);
  const done = await LeaveRequest.findOneAndUpdate({ _id: l._id, status: l.status }, {
    $set: { status: approve ? 'Approved' : 'Rejected', hrDecision: { by: req.user._id, byName: by, at: new Date(), comment, outcome: approve ? 'Approved' : 'Rejected' } },
    $push: { history: { by, action: approve ? 'Final approval by HR' : 'Rejected by HR' } },
  }, { new: true });
  if (!done) return T.fail(res, 409, 'This request was just changed by someone else. Reload and try again.');
  await S.audit(req, 'Leave', `${approve ? 'Gave final approval to' : 'Rejected'} ${emp.name}'s ${l.type}, ${l.from} to ${l.to}`, l.requestId);
  await inbox.toEmployees([emp._id], { icon: 'plane', text: `Your ${l.type.toLowerCase()} (${l.from}${l.to !== l.from ? ' to ' + l.to : ''}) was ${approve ? 'approved' : 'rejected'}`, link: 'hr-leave' });
  ok(res, { message: approve ? 'Leave approved.' : 'Leave rejected.', status: done.status });
}
exports.hrApproveLeave = (req, res) => hrDecide(req, res, true);
exports.hrRejectLeave = (req, res) => hrDecide(req, res, false);

/* ───────────── Attendance ───────────── */

/** GET /api/attendance/mine?month=YYYY-MM */
exports.myAttendance = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const month = req.query.month || T.today().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return T.bad(res, [['month', 'Month must look like 2026-11']]);
  const items = await Attendance.find({ employee: m._id, date: { $gte: month + '-01', $lte: month + '-31' } }).sort({ date: 1 }).lean();
  ok(res, { month, items: items.map(a => ({ date: a.date, status: a.status, checkIn: a.checkIn || '', checkOut: a.checkOut || '', workedMinutes: a.workedMinutes, breakMinutes: a.breakMinutes || 0 })) });
};

/** POST /api/attendance/corrections { date, type, checkIn, checkOut, reason, requestId? } – the employee asks for a correction (or answers a manager's regularisation request) */
exports.raiseCorrection = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const b = req.body, errs = [], reason = T.clean(b.reason, 1000);
  if (!T.isoOk(b.date) || b.date > T.today()) errs.push(['date', 'Choose a past date']);
  if (!AttendanceCorrection.schema.path('type').enumValues.includes(b.type)) errs.push(['type', 'Choose what needs correcting']);
  for (const k of ['checkIn', 'checkOut']) if (b[k] && !T.HM_RX.test(b[k])) errs.push([k, 'Time must look like 09:30']);
  if (!errs.length && b.checkIn && b.checkOut && mins(b.checkOut) <= mins(b.checkIn)) errs.push(['checkOut', 'Check-out must be after check-in']);
  if (reason.length < 3) errs.push(['reason', 'Give a reason']);
  // the punch-out (exit) time cannot be corrected through a request
  if (b.checkOut || b.type === 'Missed check-out') errs.push(['checkOut', 'The check-out time cannot be corrected']);
  if (errs.length) return T.bad(res, errs);
  const by = await S.actorName(req);
  if (b.requestId) { // answering the manager's request
    const r = await AttendanceCorrection.findOneAndUpdate({ requestId: String(b.requestId).toUpperCase(), employee: m._id, status: 'Awaiting employee' }, { $set: { type: b.type, checkIn: b.checkIn || undefined, checkOut: b.checkOut || undefined, reason, status: 'Pending' }, $push: { history: { by, action: 'Employee submitted the correction' } } }, { new: true });
    if (!r) return T.fail(res, 404, 'No open request from your manager with that ID.');
    return ok(res, { message: 'Submitted to your manager.', id: r.requestId });
  }
  if (await AttendanceCorrection.exists({ employee: m._id, date: b.date, status: { $in: ['Pending', 'Manager approved', 'Awaiting employee'] } })) return T.fail(res, 409, 'There is already an open request for that day.');
  { const locked = await lockReason(b.date, T.today()); if (locked) return T.fail(res, 409, `${locked} Raise a helpdesk request for an arrears adjustment.`); }
  const requestId = 'AC' + (await Counter.next('attcorr', 100));
  await AttendanceCorrection.create({ requestId, employee: m._id, date: b.date, type: b.type, checkIn: b.checkIn || undefined, checkOut: b.checkOut || undefined, reason, history: [{ by, action: 'Requested' }] });
  await S.audit(req, 'Attendance', `Requested an attendance correction for ${b.date}`, requestId);
  await inbox.toApprover(m, { icon: 'clock', text: `${by} asked for an attendance correction for ${b.date}`, link: 'hr-attendance' });
  ok(res, { message: m.reportingManager ? 'Sent to your reporting manager.' : 'Sent to HR.', id: requestId }, 201);
};

/** GET /api/attendance/corrections/mine */
exports.myCorrections = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const items = await AttendanceCorrection.find({ employee: m._id }).sort({ createdAt: -1 }).limit(100).lean();
  ok(res, { items: items.map(c => ({ id: c.requestId, date: c.date, type: c.type, checkIn: c.checkIn || '', checkOut: c.checkOut || '', reason: c.reason, raisedBy: c.raisedBy, status: c.status, managerComment: c.managerDecision && c.managerDecision.comment || '' })) });
};

/** POST /api/attendance/corrections/:requestId/apply – HR/Admin: write a manager-approved correction to the attendance record */
exports.applyCorrection = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const c = await AttendanceCorrection.findOne({ requestId: String(req.params.requestId || '').toUpperCase() });
  if (!c) return T.fail(res, 404, 'Correction request not found');
  const emp = await Employee.findById(c.employee, 'name reportingManager shift').lean();
  // attendance of a month locked for payroll cannot change any more
  const locked = await lockReason(c.date, T.today()); if (locked) return T.fail(res, 409, `${locked} Raise it with HR as an arrears adjustment instead.`);
  const allowed = c.status === 'Manager approved' || (c.status === 'Pending' && !emp.reportingManager);
  if (!allowed) return T.fail(res, 409, c.status === 'Pending' ? 'The reporting manager has not approved this yet.' : `This request is already ${c.status.toLowerCase()}.`);
  const by = await S.actorName(req);
  const claimed = await AttendanceCorrection.findOneAndUpdate({ _id: c._id, status: c.status }, { $set: { status: 'Applied', hrDecision: { by: req.user._id, byName: by, at: new Date(), comment: T.clean(req.body.comment, 1000) } }, $push: { history: { by, action: 'Applied by HR' } } }, { new: true });
  if (!claimed) return T.fail(res, 409, 'This request was just changed by someone else. Reload and try again.');
  const cur = await Attendance.findOne({ employee: c.employee, date: c.date });
  const checkIn = c.checkIn || (cur && cur.checkIn), checkOut = c.checkOut || (cur && cur.checkOut);
  const worked = checkIn && checkOut ? Math.max(0, mins(checkOut) - mins(checkIn)) : 0;
  const rev = { at: new Date(), by, checkIn: cur && cur.checkIn, checkOut: cur && cur.checkOut, status: cur && cur.status, reason: c.reason };
  await Attendance.findOneAndUpdate({ employee: c.employee, date: c.date }, { $set: { checkIn, checkOut, status: SC.lateFor(await SC.shiftFor(emp, c.date), checkIn) ? 'Late' : 'Present', workedMinutes: worked, source: 'Correction' }, $push: { revisions: rev } }, { upsert: true });
  await S.audit(req, 'Attendance', `Applied ${emp.name}'s attendance correction for ${c.date}`, c.requestId);
  await inbox.toEmployees([c.employee], { icon: 'clock', text: `Your attendance for ${c.date} was corrected`, link: 'hr-attendance' });
  ok(res, { message: 'Correction applied to the attendance record.' });
};

/** POST /api/attendance/corrections/:requestId/reject – HR/Admin */
exports.hrRejectCorrection = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const comment = T.clean(req.body.comment, 1000);
  if (comment.length < 3) return T.bad(res, [['comment', 'Give a reason for rejecting']]);
  const by = await S.actorName(req);
  const c = await AttendanceCorrection.findOneAndUpdate({ requestId: String(req.params.requestId || '').toUpperCase(), status: { $in: ['Pending', 'Manager approved'] } }, { $set: { status: 'Rejected', hrDecision: { by: req.user._id, byName: by, at: new Date(), comment } }, $push: { history: { by, action: 'Rejected by HR' } } }, { new: true });
  if (!c) return T.fail(res, 404, 'No open correction with that ID.');
  await S.audit(req, 'Attendance', `Rejected an attendance correction for ${c.date}`, c.requestId);
  await inbox.toEmployees([c.employee], { icon: 'clock', text: `Your attendance correction for ${c.date} was rejected by HR`, link: 'hr-attendance' });
  ok(res, { message: 'Correction rejected.' });
};

/* ───────────── Timesheet (own entries) ───────────── */

function logInput(b) {
  const errs = [], v = { task: T.clean(b.task, 200), project: T.clean(b.project, 120), date: b.date, start: b.start, end: b.end };
  if (v.task.length < 2) errs.push(['task', 'Describe what you worked on']);
  if (!T.isoOk(v.date) || v.date > T.today()) errs.push(['date', 'Choose today or an earlier date']);
  if (!T.HM_RX.test(v.start || '')) errs.push(['start', 'Start time must look like 09:30']);
  if (!T.HM_RX.test(v.end || '')) errs.push(['end', 'End time must look like 13:00']);
  if (!errs.length) { if (mins(v.end) <= mins(v.start)) errs.push(['end', 'End time must be after the start time']); else v.hours = Math.round(((mins(v.end) - mins(v.start)) / 60) * 100) / 100; }
  return { v, errs };
}
const wl = w => ({ id: String(w._id), date: w.date, task: w.task, project: w.project, start: w.start, end: w.end, hours: w.hours, status: w.status, reviewComment: w.review && w.review.comment || '' });

/** GET /api/worklogs?from=&to= – own entries */
exports.myLogs = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const { from = T.addDays(T.today(), -30), to = T.today() } = req.query;
  if (!T.isoOk(from) || !T.isoOk(to) || from > to) return T.bad(res, [['from', 'Give a valid date range']]);
  const items = await WorkLog.find({ employee: m._id, date: { $gte: from, $lte: to } }).sort({ date: -1, start: 1 }).limit(500).lean();
  ok(res, { items: items.map(wl), totalHours: Math.round(items.reduce((a, w) => a + w.hours, 0) * 100) / 100 });
};
exports.addLog = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const { v, errs } = logInput(req.body); if (errs.length) return T.bad(res, errs);
  const w = await WorkLog.create({ ...v, employee: m._id });
  ok(res, { message: 'Entry added.', entry: wl(w) }, 201);
};
async function ownLog(req, res) {
  const m = await T.me(req, res); if (!m) return null;
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) { T.fail(res, 400, 'Invalid entry ID'); return null; }
  const w = await WorkLog.findById(req.params.id);
  if (!w) { T.fail(res, 404, 'Timesheet entry not found'); return null; }
  if (!w.employee.equals(m._id)) { T.fail(res, 403, 'You can only change your own timesheet.'); return null; }
  if (w.status === 'Approved') { T.fail(res, 409, 'An approved entry cannot be changed.'); return null; }
  return w;
}
exports.editLog = async (req, res) => {
  const w = await ownLog(req, res); if (!w) return;
  const { v, errs } = logInput({ ...w.toObject(), ...req.body }); if (errs.length) return T.bad(res, errs);
  Object.assign(w, v, { status: 'Submitted', review: undefined });
  await w.save();
  ok(res, { message: 'Entry saved.', entry: wl(w) });
};
exports.deleteLog = async (req, res) => {
  const w = await ownLog(req, res); if (!w) return;
  await w.deleteOne();
  ok(res, { message: 'Entry deleted.' });
};

/* ───────────── Tasks (own) ───────────── */

/** GET /api/tasks/mine?status= */
exports.myTasks = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const f = { assignedTo: m._id }; if (req.query.status) f.status = T.clean(req.query.status, 20);
  const items = await Task.find(f).sort({ due: 1 }).limit(300).lean();
  const dir = await T.directory(items.map(i => i.assignedBy)), today = T.today();
  ok(res, { items: items.map(t => ({ id: t.taskId, title: t.title, description: t.description, priority: t.priority, due: t.due, status: t.status, progress: t.progress, overdue: !['Done', 'Cancelled'].includes(t.status) && t.due < today, assignedBy: T.person(dir.get(String(t.assignedBy))) })) });
};

/** PATCH /api/tasks/:taskId/status { status, progress } – only the person it is assigned to */
exports.updateMyTask = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const t = await Task.findOne({ taskId: String(req.params.taskId || '').toUpperCase() });
  if (!t) return T.fail(res, 404, 'Task not found');
  if (!t.assignedTo.equals(m._id)) return T.fail(res, 403, 'You can only update tasks assigned to you.');
  if (t.status === 'Cancelled') return T.fail(res, 409, 'This task was cancelled.');
  const status = req.body.status, errs = [];
  if (!['To do', 'In progress', 'Done'].includes(status)) errs.push(['status', 'Status must be To do, In progress or Done']);
  let progress = req.body.progress !== undefined ? Number(req.body.progress) : t.progress;
  if (!Number.isFinite(progress) || progress < 0 || progress > 100) errs.push(['progress', 'Progress must be between 0 and 100']);
  if (errs.length) return T.bad(res, errs);
  t.status = status; t.progress = status === 'Done' ? 100 : progress; t.completedAt = status === 'Done' ? new Date() : undefined;
  t.history.push({ by: await S.actorName(req), action: `Status set to ${status}` });
  await t.save();
  await S.audit(req, 'Tasks', `Set task "${t.title}" to ${status}`, t.taskId);
  ok(res, { message: 'Task updated.', status: t.status, progress: t.progress });
};

/* ───────────── Performance (own) ───────────── */

/** GET /api/performance/mine */
exports.myPerformance = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const [goals, reviews] = await Promise.all([Goal.find({ employee: m._id, status: { $ne: 'Removed' } }).sort({ createdAt: 1 }).lean(), PerformanceReview.find({ employee: m._id }).sort({ cycle: -1 }).lean()]);
  ok(res, {
    goals: goals.map(g => ({ id: g.goalId, title: g.title, kpi: g.kpi, target: g.target, weight: g.weight, progress: g.progress, due: g.due, status: g.status })),
    reviews: reviews.map(r => ({ id: r.reviewId, cycle: r.cycle, status: r.status, selfRating: r.selfRating, selfText: r.selfText, managerRating: r.managerRating, managerText: r.managerText })),
  });
};

/** PUT /api/performance/self-review { cycle, rating, text } */
exports.saveSelfReview = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const cycle = T.clean(req.body.cycle, 20), rating = Number(req.body.rating), text = T.clean(req.body.text, 3000), errs = [];
  if (!/^(Q[1-4] \d{4}|H[12] \d{4}|\d{4})$/.test(cycle)) errs.push(['cycle', 'Cycle must look like Q3 2026']);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) errs.push(['rating', 'Rating must be a whole number from 1 to 5']);
  if (text.length < 3) errs.push(['text', 'Write your self-assessment']);
  if (errs.length) return T.bad(res, errs);
  let r = await PerformanceReview.findOne({ employee: m._id, cycle });
  if (r && r.status !== 'Self-assessment') return T.fail(res, 409, 'Your self-assessment for this cycle is already submitted.');
  if (!r) r = new PerformanceReview({ reviewId: 'R' + (await Counter.next('review', 100)), employee: m._id, cycle });
  Object.assign(r, { selfRating: rating, selfText: text, status: 'Manager review' });
  await r.save();
  await S.audit(req, 'Performance', `Submitted a self-assessment for ${cycle}`, r.reviewId);
  ok(res, { message: 'Submitted to your manager.' });
};
