/**
 * Manager: team attendance, attendance corrections, leave approvals and timesheets.
 *
 * Rules enforced here (not in the page):
 *  - A manager only sees and decides for people in their reporting tree, and never for themselves.
 *  - A manager never writes to the attendance collection. Approving a correction only moves it to 'Manager approved';
 *    HR/Admin applies it (see selfServiceController.applyCorrection).
 *  - Leave is two-step: the manager's approval sets 'Manager approved', never 'Approved'. HR/Admin gives the final approval.
 */
const Attendance = require('../models/Attendance');
const AttendanceCorrection = require('../models/AttendanceCorrection');
const LeaveRequest = require('../models/LeaveRequest');
const WorkLog = require('../models/WorkLog');
const Employee = require('../models/Employee');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const inbox = require('../services/inbox');
const { selfEmployee } = require('../services/employeeAccess');
const { approverOf } = require('../services/approver');

/**
 * For each request, whether the signed-in user is the one who decides it now (the same rule the reminders use):
 * a Pending request waits for the nearest approver up the reporting line (HR when nobody in the line can approve);
 * a Manager-approved one waits for HR / Admin. Nobody decides their own.
 */
async function awaitingFlags(req, me, items) {
  const hr = ['HR', 'ADMIN'].includes(req.role), cache = new Map(), uid = String(req.user._id);
  const emps = new Map((await Employee.find({ _id: { $in: items.filter(x => x.status === 'Pending').map(x => x.employee) } }, 'reportingManager').lean()).map(e => [String(e._id), e]));
  const out = [];
  for (const x of items) {
    let flag = false;
    if (!me._id.equals(x.employee)) {
      if (x.status === 'Manager approved') flag = hr;
      else if (x.status === 'Pending') { const e = emps.get(String(x.employee)); const ap = e ? await approverOf(e, { cache }) : null; flag = ap ? String(ap) === uid : hr; }
    }
    out.push(flag);
  }
  return out;
}
const { getPolicy, baseFor, carryInto } = require('../services/leavePolicy');

const ok = (res, data = {}) => res.json({ success: true, ...data });
const MONTH_RX = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Reads :employeeId from a query/param when given and checks it is in the team; returns the list of _ids to filter on (null = sent a response). */
async function scopeFor(req, res, employeeId) {
  if (employeeId) { const e = await T.teamMember(req, res, employeeId, { fields: 'employeeId name', allowSelf: false }); return e ? [e._id] : null; }
  return T.teamIds(req);
}

/** The signed-in manager may decide only their team's items, never their own. */
async function mayDecide(req, res, empId) {
  const m = await selfEmployee(req);
  if (m && m._id.equals(empId)) { T.fail(res, 403, 'You cannot approve or reject your own request.'); return false; }
  if (req.role !== 'MANAGER') { T.fail(res, 403, 'Only the reporting manager can take this step.'); return false; }
  if (!(await T.inTeam(req, empId))) { T.fail(res, 403, 'This request is not from someone in your reporting team.'); return false; }
  return true;
}

/* ───────────── Attendance ───────────── */

/** GET /api/manager/attendance?date=YYYY-MM-DD&status=&page=&limit=  – one row per team member for the day */
exports.attendanceByDate = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const date = req.query.date || T.today();
  if (!T.isoOk(date)) return T.bad(res, [['date', 'Date must look like 2026-11-24']]);
  const ids = await T.teamIds(req), pg = T.page(req.query);
  const people = await Employee.find({ _id: { $in: ids }, isActive: true, status: { $ne: 'Exited' } }, 'employeeId name designation department photo').sort({ name: 1 }).lean();
  const [att, leaves] = await Promise.all([
    Attendance.find({ employee: { $in: people.map(p => p._id) }, date }).lean(),
    LeaveRequest.find({ employee: { $in: people.map(p => p._id) }, status: { $in: ['Approved', 'Manager approved'] }, from: { $lte: date }, to: { $gte: date } }, 'employee type status').lean(),
  ]);
  const aMap = new Map(att.map(a => [String(a.employee), a])), lMap = new Map(leaves.map(l => [String(l.employee), l]));
  let rows = people.map(p => {
    const a = aMap.get(String(p._id)), l = lMap.get(String(p._id));
    const status = a ? a.status : l ? 'On leave' : 'Not marked';
    return { employeeId: p.employeeId, name: p.name, designation: p.designation, department: p.department, photo: p.photo || '', date, status, checkIn: a ? a.checkIn || '' : '', checkOut: a ? a.checkOut || '' : '', workedMinutes: a ? a.workedMinutes : 0, leaveType: l ? l.type : undefined };
  });
  if (req.query.status) rows = rows.filter(r => r.status === T.clean(req.query.status, 20));
  const counts = rows.reduce((o, r) => { o[r.status] = (o[r.status] || 0) + 1; return o; }, {});
  ok(res, { date, counts, items: rows.slice(pg.skip, pg.skip + pg.limit), pagination: T.pageMeta(pg, rows.length) });
};

/** GET /api/manager/attendance/summary?month=YYYY-MM&employeeId= – monthly totals per person */
exports.attendanceSummary = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const month = req.query.month || T.today().slice(0, 7);
  if (!MONTH_RX.test(month)) return T.bad(res, [['month', 'Month must look like 2026-11']]);
  const ids = await scopeFor(req, res, req.query.employeeId); if (!ids) return;
  const rows = await Attendance.aggregate([
    { $match: { employee: { $in: ids }, date: { $gte: month + '-01', $lte: month + '-31' } } },
    { $group: { _id: { e: '$employee', s: '$status' }, n: { $sum: 1 }, mins: { $sum: '$workedMinutes' } } },
  ]);
  const dir = await T.directory(ids);
  const out = new Map();
  for (const r of rows) {
    const k = String(r._id.e); if (!out.has(k)) out.set(k, { ...T.person(dir.get(k)), present: 0, absent: 0, late: 0, onLeave: 0, halfDay: 0, workedHours: 0 });
    const o = out.get(k), s = r._id.s;
    if (s === 'Present') o.present += r.n; else if (s === 'Absent') o.absent += r.n; else if (s === 'Late') { o.late += r.n; o.present += r.n; } else if (s === 'On leave') o.onLeave += r.n; else if (s === 'Half day') o.halfDay += r.n;
    o.workedHours = Math.round((o.workedHours + r.mins / 60) * 10) / 10;
  }
  ok(res, { month, items: [...out.values()].sort((a, b) => a.name.localeCompare(b.name)) });
};

/** GET /api/manager/attendance/records?employeeId=&from=&to= – day-by-day rows with check-in and check-out */
exports.attendanceRecords = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const { from = T.today().slice(0, 8) + '01', to = T.today() } = req.query;
  if (!T.isoOk(from) || !T.isoOk(to) || from > to) return T.bad(res, [['from', 'Give a valid date range']]);
  if (T.daysBetween(from, to) > 92) return T.bad(res, [['to', 'Choose a range of at most 92 days']]);
  const ids = await scopeFor(req, res, req.query.employeeId); if (!ids) return;
  const pg = T.page(req.query), f = { employee: { $in: ids }, date: { $gte: from, $lte: to } };
  const [total, items] = await Promise.all([Attendance.countDocuments(f), Attendance.find(f).sort({ date: -1, employee: 1 }).skip(pg.skip).limit(pg.limit).lean()]);
  const dir = await T.directory(items.map(i => i.employee));
  ok(res, { items: items.map(i => ({ ...T.person(dir.get(String(i.employee))), date: i.date, status: i.status, checkIn: i.checkIn || '', checkOut: i.checkOut || '', workedMinutes: i.workedMinutes, breakMinutes: i.breakMinutes || 0 })), pagination: T.pageMeta(pg, total) });
};

const corrRow = (c, dir) => ({ id: c.requestId, ...T.person(dir.get(String(c.employee))), date: c.date, type: c.type, checkIn: c.checkIn || '', checkOut: c.checkOut || '', reason: c.reason, raisedBy: c.raisedBy, status: c.status, managerComment: c.managerDecision && c.managerDecision.comment || '', decidedBy: c.managerDecision && c.managerDecision.byName || '', decidedAt: c.managerDecision && c.managerDecision.at, createdAt: c.createdAt });

/** GET /api/manager/attendance/corrections?status=&employeeId= */
exports.corrections = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const ids = await scopeFor(req, res, req.query.employeeId); if (!ids) return;
  const pg = T.page(req.query), f = { employee: { $in: ids } };
  if (req.query.status) f.status = T.clean(req.query.status, 20);
  const [total, items, pending] = await Promise.all([AttendanceCorrection.countDocuments(f), AttendanceCorrection.find(f).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean(), AttendanceCorrection.countDocuments({ employee: { $in: ids }, status: 'Pending' })]);
  const dir = await T.directory(items.map(i => i.employee)), flags = await awaitingFlags(req, m, items);
  ok(res, { pending, items: items.map((c, i) => ({ ...corrRow(c, dir), awaitingMe: flags[i] })), pagination: T.pageMeta(pg, total) });
};

async function decideCorrection(req, res, approve) {
  const m = await T.me(req, res); if (!m) return;
  const c = await AttendanceCorrection.findOne({ requestId: String(req.params.requestId || '').toUpperCase() });
  if (!c) return T.fail(res, 404, 'Correction request not found');
  if (!(await mayDecide(req, res, c.employee))) return;
  const comment = T.clean(req.body.comment, 1000);
  if (!approve && comment.length < 3) return T.bad(res, [['comment', 'Give a reason for rejecting']]);
  const by = await S.actorName(req), now = new Date();
  // The status check is part of the update, so two quick clicks cannot decide the same request twice
  const done = await AttendanceCorrection.findOneAndUpdate({ _id: c._id, status: 'Pending' }, {
    $set: { status: approve ? 'Manager approved' : 'Rejected', managerDecision: { by: req.user._id, byName: by, at: now, comment } },
    $push: { history: { by, action: approve ? 'Approved by manager' : 'Rejected by manager' } },
  }, { new: true });
  if (!done) return T.fail(res, 409, `This request is already ${c.status.toLowerCase()}.`);
  const emp = await Employee.findById(c.employee, 'name employeeId').lean();
  await S.audit(req, 'Attendance', `${approve ? 'Approved' : 'Rejected'} ${emp.name}'s attendance correction for ${c.date}`, c.requestId);
  await inbox.toEmployees([emp._id], { icon: 'clock', text: `Your attendance correction for ${c.date} was ${approve ? 'approved by your manager; HR applies it next' : 'rejected by your manager'}`, link: 'hr-attendance' });
  if (approve) await inbox.toRoles(['HR'], { icon: 'clock', text: `${emp.name}'s attendance correction for ${c.date} is ready to apply`, link: 'hr-attendance' });
  ok(res, { message: approve ? 'Approved. HR will apply it to the attendance record.' : 'Request rejected.', status: done.status });
}
exports.approveCorrection = (req, res) => decideCorrection(req, res, true);
exports.rejectCorrection = (req, res) => decideCorrection(req, res, false);

/** POST /api/manager/attendance/regularise { employeeId, date, reason } – ask a team member to regularise a day (does not change attendance) */
exports.requestRegularisation = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  if (req.role !== 'MANAGER') return T.fail(res, 403, 'Only a manager can ask a team member to regularise.');
  const e = await T.teamMember(req, res, req.body.employeeId, { fields: 'employeeId name' }); if (!e) return;
  const date = req.body.date, reason = T.clean(req.body.reason, 1000), errs = [];
  if (!T.isoOk(date) || date > T.today()) errs.push(['date', 'Choose a past date']);
  if (reason.length < 3) errs.push(['reason', 'Give a reason']);
  if (errs.length) return T.bad(res, errs);
  if (await AttendanceCorrection.exists({ employee: e._id, date, status: { $in: ['Pending', 'Manager approved', 'Awaiting employee'] } })) return T.fail(res, 409, 'There is already an open request for that day.');
  const by = await S.actorName(req), requestId = 'AC' + (await Counter.next('attcorr', 100));
  await AttendanceCorrection.create({ requestId, employee: e._id, date, type: 'Regularisation', reason, raisedBy: 'MANAGER', status: 'Awaiting employee', history: [{ by, action: 'Manager asked the employee to regularise' }] });
  await S.audit(req, 'Attendance', `Asked ${e.name} to regularise ${date}`, requestId);
  await inbox.toEmployees([e._id], { icon: 'clock', text: `Your manager asked you to correct your attendance for ${date}`, link: 'hr-attendance' });
  res.status(201).json({ success: true, message: `${e.name} has been asked to regularise ${date}.`, id: requestId });
};

/* ───────────── Leave ───────────── */

/** Remaining balance per type for one employee in the policy year of `year`. */
async function balanceFor(emp, year) {
  const taken = await LeaveRequest.aggregate([{ $match: { employee: emp._id, status: 'Approved', from: { $gte: year + '-01-01', $lte: year + '-12-31' } } }, { $group: { _id: '$type', d: { $sum: '$days' } } }]);
  const used = Object.fromEntries(taken.map(t => [t._id, t.d]));
  const ov = emp.leaveOverrides || {};
  const POLICY = (await getPolicy()).map(p => ({ t: p.type, days: p.days, base: baseFor(p, year) })), carry = await carryInto(emp._id, year);
  return POLICY.map(p => { const total = (ov.get ? (ov.get(p.t) != null ? ov.get(p.t) : p.days) : p.days) + (p.t === 'Earned leave' ? carry : 0); return { type: p.t, total, used: (used[p.t] || 0) + p.base, remaining: Math.max(0, total - p.base - (used[p.t] || 0)) }; });
}
exports.balanceFor = balanceFor;

const leaveRow = (l, dir) => ({ id: l.requestId, ...T.person(dir.get(String(l.employee))), type: l.type, from: l.from, to: l.to, days: l.days, halfDay: l.halfDay, reason: l.reason, status: l.status, managerStatus: l.managerDecision && l.managerDecision.outcome || 'Pending', managerComment: l.managerDecision && l.managerDecision.comment || '', hrStatus: l.hrDecision && l.hrDecision.outcome || (l.status === 'Manager approved' ? 'Pending' : '—'), hrComment: l.hrDecision && l.hrDecision.comment || '', appliedOn: l.createdAt, attachment: !!(l.attachment && l.attachment.storageName), cancelReason: l.cancelReason || '' });

/** GET /api/manager/leaves?status=&employeeId=&from=&to= */
exports.leaves = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const ids = await scopeFor(req, res, req.query.employeeId); if (!ids) return;
  const pg = T.page(req.query), f = { employee: { $in: ids } }, q = req.query;
  if (q.status) f.status = T.clean(q.status, 20);
  if (q.from && T.isoOk(q.from)) f.to = { $gte: q.from };
  if (q.to && T.isoOk(q.to)) f.from = { $lte: q.to };
  const [total, items, counts] = await Promise.all([
    LeaveRequest.countDocuments(f), LeaveRequest.find(f).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean(),
    LeaveRequest.aggregate([{ $match: { employee: { $in: ids } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const dir = await T.directory(items.map(i => i.employee));
  const flags = await awaitingFlags(req, m, items);
  ok(res, { counts: Object.fromEntries(counts.map(c => [c._id, c.n])), items: items.map((l, i) => ({ ...leaveRow(l, dir), awaitingMe: flags[i] })), pagination: T.pageMeta(pg, total) });
};

/** GET /api/manager/leaves/on-leave?date= – team members on leave that day */
exports.onLeave = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const date = req.query.date || T.today();
  if (!T.isoOk(date)) return T.bad(res, [['date', 'Date must look like 2026-11-24']]);
  const ids = await T.teamIds(req);
  const items = await LeaveRequest.find({ employee: { $in: ids }, status: { $in: ['Approved', 'Manager approved'] }, from: { $lte: date }, to: { $gte: date } }).lean();
  const dir = await T.directory(items.map(i => i.employee));
  ok(res, { date, items: items.map(l => leaveRow(l, dir)) });
};

/** GET /api/manager/leaves/:requestId – one request with the employee's leave balance */
exports.leaveOne = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const l = await LeaveRequest.findOne({ requestId: String(req.params.requestId || '').toUpperCase() }).lean();
  if (!l) return T.fail(res, 404, 'Leave request not found');
  if (!(await T.inTeam(req, l.employee))) return T.fail(res, 403, 'This request is not from someone in your reporting team.');
  const emp = await Employee.findById(l.employee).select('employeeId name leaveOverrides');
  const dir = await T.directory([l.employee]);
  ok(res, { leave: { ...leaveRow(l, dir), history: l.history }, balance: await balanceFor(emp, +l.from.slice(0, 4)) });
};

async function decideLeave(req, res, approve) {
  const m = await T.me(req, res); if (!m) return;
  const l = await LeaveRequest.findOne({ requestId: String(req.params.requestId || '').toUpperCase() });
  if (!l) return T.fail(res, 404, 'Leave request not found');
  if (!(await mayDecide(req, res, l.employee))) return;
  const comment = T.clean(req.body.comment, 1000);
  if (!approve && comment.length < 3) return T.bad(res, [['comment', 'Give a reason for rejecting']]);
  const by = await S.actorName(req), now = new Date();
  const done = await LeaveRequest.findOneAndUpdate({ _id: l._id, status: 'Pending' }, {
    // 'Manager approved' is NOT final: HR/Admin must still approve
    $set: { status: approve ? 'Manager approved' : 'Rejected', managerDecision: { by: req.user._id, byName: by, at: now, comment, outcome: approve ? 'Approved' : 'Rejected' } },
    $push: { history: { by, action: approve ? 'Approved by manager (waiting for HR)' : 'Rejected by manager' } },
  }, { new: true });
  if (!done) return T.fail(res, 409, `This request is already ${l.status.toLowerCase()}.`);
  const emp = await Employee.findById(l.employee, 'name').lean();
  await S.audit(req, 'Leave', `${approve ? 'Approved (step 1 of 2)' : 'Rejected'} ${l.type} for ${emp.name}, ${l.from} to ${l.to}`, l.requestId);
  await inbox.toEmployees([emp._id], { icon: 'plane', text: `Your ${l.type.toLowerCase()} (${l.from}${l.to !== l.from ? ' to ' + l.to : ''}) was ${approve ? 'approved by your manager; HR gives the final approval' : 'rejected by your manager'}`, link: 'hr-leave' });
  if (approve) await inbox.toRoles(['HR'], { icon: 'plane', text: `${emp.name}'s ${l.type.toLowerCase()} is waiting for the final approval`, link: 'hr-leave' });
  ok(res, { message: approve ? 'Approved. It now goes to HR for the final approval.' : 'Leave rejected.', status: done.status });
}
exports.approveLeave = (req, res) => decideLeave(req, res, true);
exports.rejectLeave = (req, res) => decideLeave(req, res, false);

/* ───────────── Timesheets ───────────── */

const wlRow = (w, dir) => ({ id: String(w._id), ...T.person(dir.get(String(w.employee))), date: w.date, task: w.task, project: w.project, start: w.start, end: w.end, hours: w.hours, status: w.status, reviewComment: w.review && w.review.comment || '', reviewedBy: w.review && w.review.byName || '' });

/** GET /api/manager/timesheets?employeeId=&from=&to=&project=&status= – team entries plus hours per person */
exports.timesheets = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const { from = T.today().slice(0, 8) + '01', to = T.today() } = req.query;
  if (!T.isoOk(from) || !T.isoOk(to) || from > to) return T.bad(res, [['from', 'Give a valid date range']]);
  if (T.daysBetween(from, to) > 366) return T.bad(res, [['to', 'Choose a range of at most one year']]);
  const ids = await scopeFor(req, res, req.query.employeeId); if (!ids) return;
  const f = { employee: { $in: ids }, date: { $gte: from, $lte: to } };
  if (req.query.project) f.project = T.clean(req.query.project, 120);
  if (req.query.status) f.status = T.clean(req.query.status, 20);
  const pg = T.page(req.query);
  const [total, items, byEmp] = await Promise.all([
    WorkLog.countDocuments(f), WorkLog.find(f).sort({ date: -1, start: 1 }).skip(pg.skip).limit(pg.limit).lean(),
    WorkLog.aggregate([{ $match: f }, { $group: { _id: '$employee', hours: { $sum: '$hours' }, entries: { $sum: 1 }, days: { $addToSet: '$date' } } }]),
  ]);
  const dir = await T.directory([...items.map(i => i.employee), ...byEmp.map(b => b._id)]);
  ok(res, {
    from, to, items: items.map(w => wlRow(w, dir)),
    summary: byEmp.map(b => ({ ...T.person(dir.get(String(b._id))), hours: Math.round(b.hours * 100) / 100, entries: b.entries, days: b.days.length })).sort((a, b) => b.hours - a.hours),
    totalHours: Math.round(byEmp.reduce((a, b) => a + b.hours, 0) * 100) / 100, pagination: T.pageMeta(pg, total),
  });
};

async function reviewEntry(req, res, approve) {
  const m = await T.me(req, res); if (!m) return;
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) return T.fail(res, 400, 'Invalid entry ID');
  const w = await WorkLog.findById(req.params.id);
  if (!w) return T.fail(res, 404, 'Timesheet entry not found');
  if (!(await mayDecide(req, res, w.employee))) return;
  const comment = T.clean(req.body.comment, 1000);
  if (!approve && comment.length < 3) return T.bad(res, [['comment', 'Give a reason for rejecting']]);
  const by = await S.actorName(req);
  const done = await WorkLog.findOneAndUpdate({ _id: w._id, status: 'Submitted' }, { $set: { status: approve ? 'Approved' : 'Rejected', review: { by: req.user._id, byName: by, at: new Date(), comment } } }, { new: true });
  if (!done) return T.fail(res, 409, `This entry is already ${w.status.toLowerCase()}.`);
  const emp = await Employee.findById(w.employee, 'name').lean();
  await S.audit(req, 'Timesheets', `${approve ? 'Approved' : 'Rejected'} ${emp.name}'s ${w.hours} h entry for ${w.date}`, String(w._id));
  ok(res, { message: approve ? 'Entry approved.' : 'Entry rejected.', status: done.status });
}
exports.approveEntry = (req, res) => reviewEntry(req, res, true);
exports.rejectEntry = (req, res) => reviewEntry(req, res, false);
