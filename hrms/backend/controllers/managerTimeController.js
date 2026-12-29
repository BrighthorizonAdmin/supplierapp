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
const SC = require('../services/schedule');
const WorkLog = require('../models/WorkLog');
const Employee = require('../models/Employee');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const inbox = require('../services/inbox');
const { selfEmployee } = require('../services/employeeAccess');
const { approverOf } = require('../services/approver');
const DG = require('../services/delegation');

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
      if (x.status === 'Manager approved') flag = hr && !(x.managerDecision && String(x.managerDecision.by) === uid); // HR-059: not the one who took step 1
      else if (x.status === 'Pending') { const e = emps.get(String(x.employee)); const ap = e ? await approverOf(e, { cache }) : null; flag = ap ? String(ap) === uid || (await DG.delegatesOf(ap, T.today(), cache)).some(u => String(u) === uid) : hr; } // HR-059: the approver's delegate too
    }
    out.push(flag);
  }
  return out;
}
const { getPolicy, baseFor, carryInto, creditsFor, creditDay } = require('../services/leavePolicy');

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
  if (req.role === 'MANAGER') {
    if (!(await T.inTeam(req, empId))) { T.fail(res, 403, 'This request is not from someone in your reporting team.'); return false; }
    return true;
  }
  // HR-059: an HR or Admin user who was chosen as a manager's delegate takes that manager's step for the delegated tree
  if (['HR', 'ADMIN'].includes(req.role) && m && (await require('../services/delegation').delegatedTree(m._id, T.today())).some(id => id.equals(empId))) return true;
  T.fail(res, 403, 'Only the reporting manager (or their delegate) can take this step.'); return false;
}

/* ───────────── Attendance ───────────── */

/** GET /api/manager/attendance?date=YYYY-MM-DD&status=&page=&limit=  – one row per team member for the day */
exports.attendanceByDate = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const date = req.query.date || T.today();
  if (!T.isoOk(date)) return T.bad(res, [['date', 'Date must look like 2026-11-24']]);
  const ids = await T.teamIds(req), pg = T.page(req.query);
  const pf = { _id: { $in: ids }, isActive: true, status: { $ne: 'Exited' }, $or: [{ dateOfJoining: null }, { dateOfJoining: { $lte: new Date(date + 'T23:59:59Z') } }] }; // HR-010: not before joining
  if (req.query.department) pf.department = T.clean(req.query.department, 60); // HR-050
  const people = await Employee.find(pf, 'employeeId name designation department photo office shift dateOfJoining').sort({ name: 1 }).lean();
  const days = await dayKinds(people, date, date);
  const [att, leaves] = await Promise.all([
    Attendance.find({ employee: { $in: people.map(p => p._id) }, date }).lean(),
    LeaveRequest.find({ employee: { $in: people.map(p => p._id) }, status: 'Approved', from: { $lte: date }, to: { $gte: date } }, 'employee type status').lean(),
  ]);
  const aMap = new Map(att.map(a => [String(a.employee), a])), lMap = new Map(leaves.map(l => [String(l.employee), l]));
  let rows = people.map(p => {
    const a = aMap.get(String(p._id)), l = lMap.get(String(p._id));
    // HR-050: a day without a record is a holiday, a weekly off, leave, not yet marked (today/future) or absent (past working day)
    const kind = days.get(String(p._id))[date], past = date < T.today();
    const status = a ? a.status : l ? 'On leave' : kind === 'hol' ? 'Holiday' : kind === 'off' ? 'Weekly off' : past ? 'Absent' : 'Not marked';
    const flags = { noRecord: !a && !l && kind === 'work' && past, missedCheckOut: !!(a && a.checkIn && !a.checkOut && past), earlyMinutes: a ? a.earlyMinutes || 0 : 0, overBreakMinutes: a ? a.overBreakMinutes || 0 : 0, holiday: kind === 'hol' ? days.names.get(`${p._id}|${date}`) || '' : '', inLocation: (a && a.inLocation) || null, outLocation: (a && a.outLocation) || null };
    return { employeeId: p.employeeId, name: p.name, designation: p.designation, department: p.department, photo: p.photo || '', date, status, ...flags, checkIn: a ? a.checkIn || '' : '', checkOut: a ? a.checkOut || '' : '', workedMinutes: a ? a.workedMinutes : 0, leaveType: l ? l.type : undefined };
  });
  if (req.query.status) rows = rows.filter(r => r.status === T.clean(req.query.status, 20));
  const counts = rows.reduce((o, r) => { o[r.status] = (o[r.status] || 0) + 1; return o; }, {});
  ok(res, { date, counts, items: rows.slice(pg.skip, pg.skip + pg.limit), pagination: T.pageMeta(pg, rows.length) });
};

/**
 * For each person and date from..to: 'hol' (a non-optional holiday of their office state and department), 'off' (the weekly
 * off of their shift that day) or 'work'. The Map also carries holiday names under `names` ("<id>|<date>").
 */
async function dayKinds(people, from, to) {
  const [byDay, shifts, states] = await Promise.all([SC.shiftsOn(people, from, to), SC.shiftMap(), SC.officeStates()]);
  const hols = await SC.Holiday.find({ active: true, type: { $ne: 'Optional' }, date: { $gte: from, $lte: to } }).lean();
  const out = new Map(); out.names = new Map();
  for (const p of people) {
    const st = SC.stateOf(states, p.office), sh = byDay.get(String(p._id)), m = {};
    for (const d of SC.dates(from, to)) {
      const h = hols.find(x => x.date === d && SC.appliesTo(x, p, st));
      m[d] = h ? 'hol' : SC.weeklyOff(shifts.get(sh[d]), d) ? 'off' : 'work';
      if (h) out.names.set(`${p._id}|${d}`, h.name);
    }
    out.set(String(p._id), m);
  }
  return out;
}

// HR-050: one code per day for the team grid
const DAY_CODE = { Present: 'P', Late: 'LT', 'Half day': 'HD', 'On leave': 'L', Absent: 'A', Holiday: 'H', 'Weekly off': 'O' };

/**
 * GET /api/manager/attendance/summary?month=YYYY-MM&employeeId=&department=&days=1 – monthly totals per person.
 * HR-050: with days=1 each person also carries `days`, one entry per date of the month that has something to show:
 * { c: P|LT|HD|L|A|H|O, in, out, early, miss (checked in, never checked out), noRecord (past working day with nothing), hol (holiday name) }.
 * The Attendance page builds its team grid, monthly summary, department totals and missing-punch list from this one answer.
 */
exports.attendanceSummary = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const month = req.query.month || T.today().slice(0, 7);
  if (!MONTH_RX.test(month)) return T.bad(res, [['month', 'Month must look like 2026-11']]);
  let ids = await scopeFor(req, res, req.query.employeeId); if (!ids) return;
  const D = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate(), first = month + '-01', last = `${month}-${String(D).padStart(2, '0')}`;
  // HR-050: nobody who joined after the month ended
  const pf = { _id: { $in: ids }, $or: [{ dateOfJoining: null }, { dateOfJoining: { $lte: new Date(last + 'T23:59:59Z') } }] };
  if (req.query.department) pf.department = T.clean(req.query.department, 60); // HR-050
  const people = await Employee.find(pf, 'employeeId name designation department photo office shift dateOfJoining status exitedAt').lean();
  ids = people.map(p => p._id);
  const withDays = req.query.days === '1' || req.query.days === 'true';
  const until = last < T.today() ? last : T.addDays(T.today(), -1); // days that are over
  const [att, leaves, days] = await Promise.all([
    Attendance.find({ employee: { $in: ids }, date: { $gte: first, $lte: last } }, 'employee date status workedMinutes checkIn checkOut earlyMinutes breakMinutes overBreakMinutes').lean(),
    LeaveRequest.find({ employee: { $in: ids }, status: 'Approved', from: { $lte: last }, to: { $gte: first } }, 'employee from to halfDay type').lean(),
    dayKinds(people, first, last),
  ]);
  const attBy = new Map(), leaveBy = new Map();
  for (const a of att) { const k = String(a.employee); if (!attBy.has(k)) attBy.set(k, []); attBy.get(k).push(a); }
  for (const l of leaves) { const k = String(l.employee); if (!leaveBy.has(k)) leaveBy.set(k, []); leaveBy.get(k).push(l); }
  const out = [];
  for (const p of people) {
    const k = String(p._id), mine = attBy.get(k) || [], myLeaves = leaveBy.get(k) || [], byDate = new Map(mine.map(a => [a.date, a]));
    const o = { ...T.person(p), present: 0, absent: 0, late: 0, onLeave: 0, halfDay: 0, holidays: 0, weeklyOffs: 0, noRecord: 0, early: 0, overBreak: 0, missedCheckOut: 0, workedHours: 0, breakMinutes: 0, recordDays: 0 };
    const dm = withDays ? {} : null;
    for (const a of mine) {
      const s = a.status;
      if (s === 'Present') o.present++; else if (s === 'Absent') o.absent++; else if (s === 'Late') { o.late++; o.present++; } else if (s === 'On leave') o.onLeave++; else if (s === 'Half day') o.halfDay++;
      if ((a.earlyMinutes || 0) > 0) o.early++;
      if ((a.overBreakMinutes || 0) > 0) o.overBreak++; // HR-068
      const miss = !!(a.checkIn && !a.checkOut && a.date <= until);
      if (miss) o.missedCheckOut++;
      if (a.checkIn) { o.recordDays++; o.breakMinutes += a.breakMinutes || 0; }
      o.workedHours += (a.workedMinutes || 0) / 60;
      if (dm) dm[a.date] = { c: DAY_CODE[s] || 'P', in: a.checkIn || '', out: a.checkOut || '', early: a.earlyMinutes || 0, ...(miss ? { miss: true } : {}) };
    }
    const doj = p.dateOfJoining ? new Date(p.dateOfJoining).toISOString().slice(0, 10) : '';
    for (const [d, kind] of Object.entries(days.get(k))) {
      if (byDate.has(d) || (doj && d < doj)) continue; // HR-050: days before joining count as nothing
      if (kind === 'hol') { o.holidays++; if (dm) dm[d] = { c: 'H', hol: days.names.get(`${k}|${d}`) || '' }; continue; }
      if (kind === 'off') { o.weeklyOffs++; if (dm) dm[d] = { c: 'O' }; continue; }
      const l = myLeaves.find(x => x.from <= d && x.to >= d);
      // HR-050: an approved leave day with no attendance record is a leave day (half a day for a half-day leave)
      if (l) { o.onLeave += l.halfDay ? 0.5 : 1; if (dm) dm[d] = { c: 'L', leave: l.type, ...(l.halfDay ? { half: true } : {}) }; continue; }
      if (d <= until) { o.noRecord++; if (dm) dm[d] = { c: 'A', noRecord: true }; }
    }
    o.workedHours = Math.round(o.workedHours * 10) / 10;
    if (dm) o.days = dm;
    out.push(o);
  }
  ok(res, { month, until, items: out.sort((a, b) => a.name.localeCompare(b.name)) });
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
  ok(res, { items: items.map(i => ({ ...T.person(dir.get(String(i.employee))), date: i.date, status: i.status, checkIn: i.checkIn || '', checkOut: i.checkOut || '', workedMinutes: i.workedMinutes, breakMinutes: i.breakMinutes || 0, mode: i.mode || '', inLocation: i.inLocation || null, outLocation: i.outLocation || null })), pagination: T.pageMeta(pg, total) });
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
  const by = await S.actorName(req), now = new Date(), forWho = await DG.actingFor(m._id, c.employee, T.today()), as = forWho ? ` as delegate of ${forWho}` : '';
  // The status check is part of the update, so two quick clicks cannot decide the same request twice
  const done = await AttendanceCorrection.findOneAndUpdate({ _id: c._id, status: 'Pending' }, {
    $set: { status: approve ? 'Manager approved' : 'Rejected', managerDecision: { by: req.user._id, byName: by, at: now, comment } },
    $push: { history: { by, action: approve ? `Approved by manager${as}` : `Rejected by manager${as}` } },
  }, { new: true });
  if (!done) return T.fail(res, 409, `This request is already ${c.status.toLowerCase()}.`);
  const emp = await Employee.findById(c.employee, 'name employeeId').lean();
  await S.audit(req, 'Attendance', `${approve ? 'Approved' : 'Rejected'} ${emp.name}'s attendance correction for ${c.date}${as}`, c.requestId);
  await inbox.toEmployees([emp._id], { email: 'att_correction_decided', icon: 'clock', text: `Your attendance correction for ${c.date} was ${approve ? 'approved by your manager; HR applies it next' : 'rejected by your manager'}`, link: 'hr-attendance' });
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
  await inbox.toEmployees([e._id], { email: 'att_fix_asked', icon: 'clock', text: `Your manager asked you to correct your attendance for ${date}`, link: 'hr-attendance' });
  res.status(201).json({ success: true, message: `${e.name} has been asked to regularise ${date}.`, id: requestId });
};

/* ───────────── Leave ───────────── */

/** Remaining balance per type for one employee in the policy year of `year`. */
/** Balances for a calendar year. `asOf`: the day monthly credits are counted up to (default today, or the end of a past year). */
async function balanceFor(emp, year, asOf) {
  const taken = await LeaveRequest.aggregate([{ $match: { employee: emp._id, status: 'Approved', from: { $gte: year + '-01-01', $lte: year + '-12-31' } } }, { $group: { _id: '$type', d: { $sum: '$days' } } }]);
  const used = Object.fromEntries(taken.map(t => [t._id, t.d])), policy = (await getPolicy()).filter(p => p.active !== false), carry = await carryInto(emp._id, year);
  // callers often load only the custom quota; monthly credits also need the joining date
  const who = emp.dateOfJoining || !policy.some(p => p.credit === 'Monthly') ? emp : await Employee.findById(emp._id, 'leaveOverrides dateOfJoining');
  const r2 = n => Math.round(n * 100) / 100, ov = emp.leaveOverrides || {};
  const comp = await require('../services/compOff').balance(emp._id, year, asOf || creditDay(year));
  return policy.map(p => {
    if (p.type === 'Comp-off') return comp;
    const t = p.type, base = baseFor(p, year), total = r2(creditsFor(p, who, year, asOf).reduce((a, c) => a + c.days, 0) + (t === 'Earned leave' ? carry : 0)), o = ov.get ? ov.get(t) : ov[t];
    return { type: t, total, used: (used[t] || 0) + base, remaining: Math.max(0, r2(total - base - (used[t] || 0))), quota: o != null ? o : p.days, credit: p.credit || 'Yearly' };
  });
}
exports.balanceFor = balanceFor;
exports.dayKinds = dayKinds;
exports.awaitingFlags = awaitingFlags;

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
  ok(res, { counts: Object.fromEntries(counts.map(c => [c._id, c.n])), items: items.map((l, i) => ({ ...leaveRow(l, dir), awaitingMe: flags[i], stepByMe: !!(l.managerDecision && String(l.managerDecision.by) === String(req.user._id)), onBehalfOf: (l.managerDecision && l.managerDecision.onBehalfOf) || '' })), pagination: T.pageMeta(pg, total) });
};

/** GET /api/manager/leaves/on-leave?date= – team members on leave that day (HR-approved only, decided 12 Dec 2026) */
exports.onLeave = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const date = req.query.date || T.today();
  if (!T.isoOk(date)) return T.bad(res, [['date', 'Date must look like 2026-11-24']]);
  const ids = await T.teamIds(req);
  const items = await LeaveRequest.find({ employee: { $in: ids }, status: 'Approved', from: { $lte: date }, to: { $gte: date } }).lean();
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
  const by = await S.actorName(req), now = new Date(), forWho = await DG.actingFor(m._id, l.employee, T.today()), as = forWho ? ` as delegate of ${forWho}` : '';
  const done = await LeaveRequest.findOneAndUpdate({ _id: l._id, status: 'Pending' }, {
    // 'Manager approved' is NOT final: HR/Admin must still approve
    $set: { status: approve ? 'Manager approved' : 'Rejected', managerDecision: { by: req.user._id, byName: by, at: now, comment, outcome: approve ? 'Approved' : 'Rejected', ...(forWho ? { onBehalfOf: forWho } : {}) } },
    $push: { history: { by, action: approve ? `Approved by manager${as} (waiting for HR)` : `Rejected by manager${as}` } },
  }, { new: true });
  if (!done) return T.fail(res, 409, `This request is already ${l.status.toLowerCase()}.`);
  const emp = await Employee.findById(l.employee, 'name').lean();
  await S.audit(req, 'Leave', `${approve ? 'Approved (step 1 of 2)' : 'Rejected'} ${l.type} for ${emp.name}, ${l.from} to ${l.to}${as}`, l.requestId);
  await inbox.toEmployees([emp._id], { email: 'leave_decided', icon: 'plane', text: `Your ${l.type.toLowerCase()} (${l.from}${l.to !== l.from ? ' to ' + l.to : ''}) was ${approve ? 'approved by your manager; HR gives the final approval' : 'rejected by your manager'}`, link: 'hr-leave' });
  if (approve) await inbox.toRoles(['HR'], { icon: 'plane', text: `${emp.name}'s ${l.type.toLowerCase()} is waiting for the final approval`, link: 'hr-leave' });
  ok(res, { message: approve ? 'Approved. It now goes to HR for the final approval.' : 'Leave rejected.', status: done.status });
}
exports.approveLeave = (req, res) => decideLeave(req, res, true);
exports.rejectLeave = (req, res) => decideLeave(req, res, false);

/* ───────────── Timesheets ───────────── */

const wlRow = (w, dir) => ({ id: String(w._id), ...T.person(dir.get(String(w.employee))), date: w.date, task: w.task, project: w.project, client: w.client || '', start: w.start, end: w.end, overnight: !!w.overnight, hours: w.hours, status: w.status, reviewComment: w.review && w.review.comment || '', reviewedBy: w.review && w.review.byName || '' });

/**
 * GET /api/manager/timesheets/activity?from=&to=&employeeId=&department= – HR-055 activity summary: for each person, the
 * hours their shift asked for, the hours they were at work (attendance: check-in to check-out, breaks taken off) and the
 * hours they logged in timesheets (rejected entries left out), with the share of shift time attended and logged.
 * Shift hours count only working days: weekly offs, holidays, approved leave (half for a half day) and days before joining
 * have none. Work on a day without shift hours still counts as attended / logged. With employeeId, one row per day too.
 */
exports.activity = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const { from = T.today().slice(0, 8) + '01', to = T.today() } = req.query;
  if (!T.isoOk(from) || !T.isoOk(to) || from > to) return T.bad(res, [['from', 'Give a valid date range']]);
  if (T.daysBetween(from, to) > 92) return T.bad(res, [['to', 'Choose a range of at most 92 days']]);
  let ids = await scopeFor(req, res, req.query.employeeId); if (!ids) return;
  const pf = { _id: { $in: ids }, isActive: true, $or: [{ dateOfJoining: null }, { dateOfJoining: { $lte: new Date(to + 'T23:59:59Z') } }] };
  if (req.query.department) pf.department = T.clean(req.query.department, 60);
  const people = await Employee.find(pf, 'employeeId name designation department photo office shift dateOfJoining').sort({ name: 1 }).lean();
  ids = people.map(p => p._id);
  const [kinds, byDay, shifts, att, logs, leaves] = await Promise.all([
    dayKinds(people, from, to), SC.shiftsOn(people, from, to), SC.shiftMap(),
    Attendance.find({ employee: { $in: ids }, date: { $gte: from, $lte: to } }, 'employee date workedMinutes checkIn checkOut').lean(),
    WorkLog.find({ employee: { $in: ids }, date: { $gte: from, $lte: to }, status: { $ne: 'Rejected' } }, 'employee date hours status').lean(),
    LeaveRequest.find({ employee: { $in: ids }, status: 'Approved', from: { $lte: to }, to: { $gte: from } }, 'employee from to halfDay').lean(),
  ]);
  const span = s => { if (!s || !s.start || !s.end) return 0; const a = SC.mins(s.start), b = SC.mins(s.end); return b > a ? b - a : b + 1440 - a; };
  const r1 = x => Math.round(x * 10) / 10, pct = (a, b) => (b ? Math.round(a / b * 100) : null);
  const one = !!req.query.employeeId, items = [];
  for (const p of people) {
    const k = String(p._id), doj = p.dateOfJoining ? new Date(p.dateOfJoining).toISOString().slice(0, 10) : '';
    const aBy = new Map(att.filter(a => String(a.employee) === k).map(a => [a.date, a])), myLv = leaves.filter(l => String(l.employee) === k);
    const lBy = new Map(); for (const w of logs.filter(w => String(w.employee) === k)) { const x = lBy.get(w.date) || { h: 0, ap: 0 }; x.h += w.hours; if (w.status === 'Approved') x.ap += w.hours; lBy.set(w.date, x); }
    const o = { ...T.person(p), workingDays: 0, shiftHours: 0, attendedHours: 0, loggedHours: 0, approvedHours: 0, daysAttended: 0, daysLogged: 0 }, days = [];
    for (const d of SC.dates(from, to)) {
      if (doj && d < doj) continue;
      const kind = kinds.get(k)[d], sh = shifts.get(byDay.get(k)[d]), lv = myLv.find(l => l.from <= d && l.to >= d);
      const sm = kind === 'work' ? span(sh) * (lv ? (lv.halfDay ? 0.5 : 0) : 1) : 0;
      const a = aBy.get(d), am = a ? a.workedMinutes || 0 : 0, lg = lBy.get(d) || { h: 0, ap: 0 };
      if (sm) o.workingDays++;
      o.shiftHours += sm / 60; o.attendedHours += am / 60; o.loggedHours += lg.h; o.approvedHours += lg.ap;
      if (am) o.daysAttended++; if (lg.h) o.daysLogged++;
      if (one) days.push({ date: d, kind: kind === 'hol' ? 'Holiday' : kind === 'off' ? 'Weekly off' : lv ? (lv.halfDay ? 'Half-day leave' : 'Leave') : 'Working day', shift: sh ? `${sh.name} ${sh.start}–${sh.end}` : '', shiftHours: r1(sm / 60), checkIn: a ? a.checkIn || '' : '', checkOut: a ? a.checkOut || '' : '', attendedHours: r1(am / 60), loggedHours: r1(lg.h) });
    }
    for (const x of ['shiftHours', 'attendedHours', 'loggedHours', 'approvedHours']) o[x] = r1(o[x]);
    Object.assign(o, { attendedPct: pct(o.attendedHours, o.shiftHours), loggedPct: pct(o.loggedHours, o.shiftHours), loggedOfAttendedPct: pct(o.loggedHours, o.attendedHours) });
    if (one) o.days = days;
    items.push(o);
  }
  const t = x => r1(items.reduce((a, i) => a + i[x], 0)), totals = { people: items.length, shiftHours: t('shiftHours'), attendedHours: t('attendedHours'), loggedHours: t('loggedHours'), approvedHours: t('approvedHours') };
  Object.assign(totals, { attendedPct: pct(totals.attendedHours, totals.shiftHours), loggedPct: pct(totals.loggedHours, totals.shiftHours) });
  ok(res, { from, to, items, totals });
};

/** GET /api/manager/timesheets?employeeId=&from=&to=&project=&status= – team entries plus hours per person */
exports.timesheets = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const { from = T.today().slice(0, 8) + '01', to = T.today() } = req.query;
  if (!T.isoOk(from) || !T.isoOk(to) || from > to) return T.bad(res, [['from', 'Give a valid date range']]);
  if (T.daysBetween(from, to) > 366) return T.bad(res, [['to', 'Choose a range of at most one year']]);
  const ids = await scopeFor(req, res, req.query.employeeId); if (!ids) return;
  const f = { employee: { $in: ids }, date: { $gte: from, $lte: to } };
  if (req.query.project) f.project = T.clean(req.query.project, 120);
  if (req.query.client) f.client = T.clean(req.query.client, 120); // HR-054
  if (req.query.status) f.status = T.clean(req.query.status, 20);
  const pg = T.page(req.query);
  const [total, items, byEmp] = await Promise.all([
    WorkLog.countDocuments(f), WorkLog.find(f).sort({ date: -1, start: 1 }).skip(pg.skip).limit(pg.limit).lean(),
    WorkLog.aggregate([{ $match: f }, { $group: { _id: '$employee', hours: { $sum: { $cond: [{ $eq: ['$status', 'Rejected'] }, 0, '$hours'] } }, // HR-055: rejected time is not logged time
 entries: { $sum: 1 }, days: { $addToSet: '$date' } } }]),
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
