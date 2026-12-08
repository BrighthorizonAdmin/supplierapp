/**
 * Attendance: punch in/out with breaks, HR/Admin editing times, overtime, and the payroll cut-off (lock date).
 *
 *   Everyone     punch for themselves (server time), claim their own overtime
 *   MANAGER      record and decide overtime for their reporting tree (never their own)
 *   HR, ADMIN    edit anyone's times (HR not their own), decide any overtime (not their own), set the lock date
 *
 * Locked dates (payroll started, or past the cut-off) refuse every change.
 */
const Attendance = require('../models/Attendance');
const Overtime = require('../models/Overtime');
const Employee = require('../models/Employee');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const SC = require('../services/schedule');
const inbox = require('../services/inbox');
const { isHR, selfEmployee, reportsUnder } = require('../services/employeeAccess');
const { getSecurity } = require('../services/security');
const { lockReason } = require('../services/attLock');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const nowHM = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
const mins = hm => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + m; };
const breakTotal = (breaks, upTo) => (breaks || []).reduce((a, b) => a + Math.max(0, mins(b.end || upTo) - mins(b.start)), 0);
const dayOut = a => (a ? { date: a.date, checkIn: a.checkIn || '', checkOut: a.checkOut || '', status: a.status, breaks: a.breaks || [], breakMinutes: a.breakMinutes || 0, workedMinutes: a.workedMinutes || 0, onBreak: (a.breaks || []).some(b => !b.end), source: a.source } : null);

/* ───────────── settings and lock date ───────────── */

/** GET /api/attendance/settings – the cut-off and the overtime threshold (everyone, for the screens) */
exports.settings = async (req, res) => {
  const s = await getSecurity();
  ok(res, { lockDate: s.attendanceLockDate || '', overtimeMinutes: s.overtimeMinutes });
};

/** PUT /api/attendance/lock (HR, Admin) { date } – attendance up to that month is locked once the date has passed */
exports.setLock = async (req, res) => {
  const d = String((req.body || {}).date || '');
  if (!T.isoOk(d)) return T.bad(res, [['date', 'Lock date must look like 2026-12-25']]);
  if (d > T.addDays(T.today(), 92)) return T.bad(res, [['date', 'The lock date can be at most three months ahead']]);
  const s = await getSecurity(), was = s.attendanceLockDate;
  if (was && d < was) return T.fail(res, 409, `The lock date can only move forward (now ${was}). Unlocking a month that may already be paid is not allowed.`);
  if (d === was) return ok(res, { message: 'Nothing changed' });
  s.attendanceLockDate = d; await s.save();
  await S.audit(req, 'Attendance', `Set the attendance lock date to ${d}${was ? ` (was ${was})` : ''}`, 'ATT-LOCK');
  ok(res, { message: `Attendance for ${d.slice(0, 7)} locks after ${d}` });
};

/* ───────────── punch ───────────── */

/** GET /api/attendance/today – your record for today */
exports.today = async (req, res) => {
  const me = await T.me(req, res); if (!me) return;
  ok(res, { date: T.today(), now: nowHM(), item: dayOut(await Attendance.findOne({ employee: me._id, date: T.today() }).lean()) });
};

/** POST /api/attendance/punch { action: 'in' | 'break' | 'out' } – your own attendance, at the server's time */
exports.punch = async (req, res) => {
  const me = await T.me(req, res); if (!me) return;
  const action = (req.body || {}).action, date = T.today(), hm = nowHM();
  if (!['in', 'break', 'out'].includes(action)) return T.bad(res, [['action', 'action must be in, break or out']]);
  const locked = await lockReason(date, date); if (locked) return T.fail(res, 409, locked);
  const a = await Attendance.findOne({ employee: me._id, date });
  if (action === 'in') {
    if (a && a.checkIn) return T.fail(res, 409, `You checked in at ${a.checkIn} today.`);
    const shift = await SC.shiftFor(me, date), late = SC.lateFor(shift, hm);
    await Attendance.findOneAndUpdate({ employee: me._id, date }, { $set: { checkIn: hm, status: late ? 'Late' : 'Present', source: 'Punch', breaks: [], breakMinutes: 0, workedMinutes: 0 } }, { upsert: true });
    await S.audit(req, 'Attendance', `Checked in at ${hm}${late ? ' (late)' : ''}`, date);
    return ok(res, { message: `Checked in at ${hm}${late ? ` · late for the ${shift.name} shift` : ''}`, item: dayOut(await Attendance.findOne({ employee: me._id, date }).lean()) });
  }
  if (!a || !a.checkIn) return T.fail(res, 409, 'Check in first.');
  if (a.checkOut) return T.fail(res, 409, `You checked out at ${a.checkOut} today.`);
  if (action === 'break') {
    const open = a.breaks.find(b => !b.end);
    if (open) open.end = hm; else a.breaks.push({ start: hm, end: null });
    a.breakMinutes = breakTotal(a.breaks, hm); await a.save();
    return ok(res, { message: open ? `Break ended · ${mins(hm) - mins(open.start)} min` : `Break started at ${hm}`, item: dayOut(a.toObject()) });
  }
  a.breaks.forEach(b => { if (!b.end) b.end = hm; });
  a.checkOut = hm; a.breakMinutes = breakTotal(a.breaks, hm); a.workedMinutes = Math.max(0, mins(hm) - mins(a.checkIn) - a.breakMinutes);
  await a.save();
  const shift = await SC.shiftFor(me, date), early = shift ? mins(shift.end) - mins(hm) : 0;
  await S.audit(req, 'Attendance', `Checked out at ${hm}${early > 0 ? ` (${early} min before shift end)` : ''}`, date);
  ok(res, { message: `Checked out at ${hm} · ${Math.floor(a.workedMinutes / 60)} h ${a.workedMinutes % 60} min worked${early > 0 ? ` · ${early} min early` : ''}`, item: dayOut(a.toObject()) });
};

/* ───────────── HR edit ───────────── */

/** PUT /api/attendance/records (HR, Admin) { employeeId, date, checkIn, checkOut, breakMinutes?, reason } – the old values are kept */
exports.editTimes = async (req, res) => {
  const b = req.body || {}, errs = [], reason = T.clean(b.reason, 300);
  if (!T.isoOk(b.date) || b.date > T.today()) errs.push(['date', 'Choose today or an earlier date']);
  for (const k of ['checkIn', 'checkOut']) if (!T.HM_RX.test(String(b[k] || ''))) errs.push([k, 'Time must look like 09:30']);
  if (!errs.length && mins(b.checkOut) <= mins(b.checkIn)) errs.push(['checkOut', 'Check-out must be after check-in']);
  const brk = b.breakMinutes === undefined || b.breakMinutes === '' ? 0 : Number(b.breakMinutes);
  if (!(brk >= 0 && brk <= 600)) errs.push(['breakMinutes', 'Break: 0 to 600 minutes']);
  if (reason.length < 3) errs.push(['reason', 'Give a reason for the change']);
  if (errs.length) return T.bad(res, errs);
  const emp = await S.findEmployee(req, res, b.employeeId); if (!emp) return;
  const me = await selfEmployee(req);
  if (req.role === 'HR' && me && me._id.equals(emp._id)) return T.fail(res, 403, 'Your own times are changed by Admin or through a correction.');
  const locked = await lockReason(b.date, T.today()); if (locked) return T.fail(res, 409, locked);
  const cur = await Attendance.findOne({ employee: emp._id, date: b.date }).lean();
  const shift = await SC.shiftFor(emp, b.date), worked = Math.max(0, mins(b.checkOut) - mins(b.checkIn) - brk), by = await S.actorName(req);
  const rev = { at: new Date(), by, checkIn: cur && cur.checkIn, checkOut: cur && cur.checkOut, status: cur && cur.status, reason };
  await Attendance.findOneAndUpdate({ employee: emp._id, date: b.date }, { $set: { checkIn: b.checkIn, checkOut: b.checkOut, breakMinutes: brk, workedMinutes: worked, status: SC.lateFor(shift, b.checkIn) ? 'Late' : 'Present', source: 'HR entry' }, $push: { revisions: rev } }, { upsert: true });
  await S.audit(req, 'Attendance', `Changed ${emp.name}'s times for ${b.date}: ${cur && cur.checkIn ? `${cur.checkIn}–${cur.checkOut || '?'}` : 'no record'} → ${b.checkIn}–${b.checkOut} (${reason})`, emp.employeeId);
  await inbox.toEmployees([emp._id], { icon: 'clock', text: `Your attendance for ${b.date} was changed to ${b.checkIn}–${b.checkOut}: ${reason}`, link: 'hr-attendance' }, { except: req.user._id });
  ok(res, { message: `Attendance updated for ${emp.name}` });
};

/* ───────────── overtime ───────────── */

async function otScope(req) {
  if (isHR(req)) return null;
  const me = await selfEmployee(req);
  return me && req.role === 'MANAGER' ? [...await reportsUnder(me._id), ...await require('../services/delegation').delegatedTree(me._id, T.today())] : [];
}
const otOut = (o, dir, req, scope, meId) => {
  const own = meId && o.employee.equals(meId);
  return { id: o.otId, ...T.person(dir.get(String(o.employee))), date: o.date, hours: o.hours, reason: o.reason, source: o.source, status: o.status, decidedBy: o.decision && o.decision.byName || '', comment: o.decision && o.decision.comment || '',
    canDecide: o.status === 'Pending' && !own && (isHR(req) || (scope || []).some(id => id.equals(o.employee))) };
};

/** GET /api/attendance/overtime?view=mine|team&status=&page=&limit= */
exports.listOvertime = async (req, res) => {
  const me = await selfEmployee(req), q = req.query, scope = await otScope(req);
  let f;
  if (q.view === 'team') { if (scope === null) f = {}; else if (scope.length) f = { employee: { $in: scope } }; else return T.fail(res, 403, 'Only managers, HR and Admin see their team\'s overtime.'); }
  else f = { employee: me ? me._id : null };
  if (q.status) f.status = T.clean(q.status, 20);
  const pg = T.page(q);
  const [total, rows] = await Promise.all([Overtime.countDocuments(f), Overtime.find(f).sort({ status: 1, date: -1 }).skip(pg.skip).limit(pg.limit).lean()]);
  const dir = await T.directory(rows.map(o => o.employee));
  ok(res, { items: rows.map(o => otOut(o, dir, req, scope, me && me._id)), pagination: T.pageMeta(pg, total) });
};

/** POST /api/attendance/overtime { date, hours, reason, employeeId? } – your own claim, or (manager/HR) recorded for someone in your team */
exports.addOvertime = async (req, res) => {
  const me = await selfEmployee(req), b = req.body || {}, hours = Number(b.hours), reason = T.clean(b.reason, 500), errs = [];
  if (!T.isoOk(b.date) || b.date > T.today()) errs.push(['date', 'Choose today or an earlier date']);
  if (!(hours >= 0.5 && hours <= 6 && hours * 2 === Math.round(hours * 2))) errs.push(['hours', 'Overtime: 0.5 to 6 hours a day, in half hours']);
  if (reason.length < 3) errs.push(['reason', 'Say what the work was']);
  if (errs.length) return T.bad(res, errs);
  let emp = me, source = 'Claim';
  if (b.employeeId && (!me || String(b.employeeId).toUpperCase() !== me.employeeId)) {
    if (req.role === 'EMPLOYEE') return T.fail(res, 403, 'You can only claim overtime for yourself.');
    emp = await T.teamMember(req, res, b.employeeId, { fields: 'employeeId name reportingManager' }); if (!emp) return;
    source = 'Recorded';
  }
  if (!emp) return T.fail(res, 403, 'Your login is not linked to an employee record.');
  const locked = await lockReason(b.date, T.today()); if (locked) return T.fail(res, 409, locked);
  const by = await S.actorName(req), otId = 'OT' + (await Counter.next('overtime', 100));
  try { await Overtime.create({ otId, employee: emp._id, date: b.date, hours, reason, source, raisedBy: req.user._id, raisedByName: by }); }
  catch (e) { if (e.code === 11000) return T.fail(res, 409, 'There is already overtime for that day.'); throw e; }
  await S.audit(req, 'Attendance', `${source === 'Claim' ? 'Claimed' : `Recorded for ${emp.name}`} ${hours} h overtime on ${b.date}`, otId);
  if (source === 'Claim') await inbox.toApprover(await Employee.findById(emp._id, 'reportingManager').lean(), { icon: 'timer', text: `${by} claimed ${hours} h overtime for ${b.date}`, link: 'hr-attendance' });
  else await inbox.toEmployees([emp._id], { icon: 'timer', text: `${by} recorded ${hours} h overtime for you on ${b.date}`, link: 'hr-attendance' });
  ok(res, { message: source === 'Claim' ? 'Overtime claim sent for approval' : `Overtime recorded for ${emp.name}`, id: otId }, 201);
};

/** POST /api/attendance/overtime/:otId/approve | reject { reason? } – the reporting line or HR/Admin, never your own */
exports.decideOvertime = approve => async (req, res) => {
  const o = await Overtime.findOne({ otId: String(req.params.otId || '').toUpperCase() });
  const me = await selfEmployee(req), scope = await otScope(req);
  if (!o || !(isHR(req) || (scope || []).some(id => id.equals(o.employee)) || (me && me._id.equals(o.employee)))) return T.fail(res, 404, 'Overtime not found');
  if (me && me._id.equals(o.employee)) return T.fail(res, 403, 'You cannot decide your own overtime.');
  const reason = T.clean((req.body || {}).reason, 500);
  if (!approve && reason.length < 3) return T.bad(res, [['reason', 'Give a reason']]);
  if (approve) { const locked = await lockReason(o.date, T.today()); if (locked) return T.fail(res, 409, `${locked} Approve it as an arrears adjustment in payroll instead.`); }
  const by = await S.actorName(req);
  const done = await Overtime.findOneAndUpdate({ _id: o._id, status: 'Pending' }, { $set: { status: approve ? 'Approved' : 'Rejected', decision: { by: req.user._id, byName: by, at: new Date(), comment: reason } } }, { new: true });
  if (!done) return T.fail(res, 409, `This overtime is already ${o.status.toLowerCase()}.`);
  const emp = await Employee.findById(o.employee, 'name').lean();
  await S.audit(req, 'Attendance', `${approve ? 'Approved' : 'Rejected'} ${o.hours} h overtime for ${emp.name} (${o.date})${reason ? ': ' + reason : ''}`, o.otId);
  await inbox.toEmployees([o.employee], { icon: 'timer', text: `Your ${o.hours} h overtime for ${o.date} was ${approve ? 'approved' : 'rejected' + (reason ? ': ' + reason : '')}`, link: 'hr-attendance' });
  ok(res, { message: `${o.hours} h overtime ${approve ? 'approved' : 'rejected'} for ${emp.name}` });
};
