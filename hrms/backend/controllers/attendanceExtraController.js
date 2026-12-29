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
const CO = require('../services/compOff');
const Employee = require('../models/Employee');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const SC = require('../services/schedule');
const inbox = require('../services/inbox');
const { isHR, selfEmployee, reportsUnder } = require('../services/employeeAccess');
const { getSecurity } = require('../services/security');
const { lockReason, cutoffOf, lockInfo, addMonths, lastDay } = require('../services/attLock');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const nowHM = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
const mins = hm => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + m; };
// HR-045: minutes from one time to another; across midnight for a night shift (`wrap`)
const span = (from, to, wrap) => (wrap ? (mins(to) - mins(from) + 1440) % 1440 : Math.max(0, mins(to) - mins(from)));
const breakTotal = (breaks, upTo, wrap = false) => (breaks || []).reduce((a, b) => a + span(b.start, b.end || upTo, wrap), 0);
/**
 * HR-045: the record a break or check-out belongs to. Normally today's; for a night shift (one that ends after midnight) it is the
 * record of the evening before while that one is still open and it is not yet 6 hours past the shift's end.
 */
async function openRecord(me, date, hm) {
  const a = await Attendance.findOne({ employee: me._id, date });
  if (a && a.checkIn) return { a, date, wrap: false };
  const prev = T.addDays(date, -1), p = await Attendance.findOne({ employee: me._id, date: prev, checkIn: { $nin: [null, ''] }, checkOut: { $in: [null, ''] } });
  if (p) {
    const shift = await SC.shiftFor(me, prev);
    if (shift && mins(shift.end) < mins(shift.start) && mins(hm) <= mins(shift.end) + 360) return { a: p, date: prev, wrap: true };
  }
  return { a, date, wrap: false };
}
const dayOut = a => (a ? { date: a.date, checkIn: a.checkIn || '', checkOut: a.checkOut || '', status: a.status, breaks: a.breaks || [], breakMinutes: a.breakMinutes || 0, workedMinutes: a.workedMinutes || 0, onBreak: (a.breaks || []).some(b => !b.end), source: a.source , mode: a.mode || '', inLocation: a.inLocation || null, outLocation: a.outLocation || null } : null);

/* ───────────── settings and lock date ───────────── */

/** GET /api/attendance/settings – the cut-off and the overtime threshold (everyone, for the screens) */
exports.settings = async (req, res) => {
  const s = await getSecurity();
  ok(res, { ...lockInfo(s, T.today()), overtimeMinutes: s.overtimeMinutes, requireLocation: s.requireLocation !== false });
};

/**
 * PUT /api/attendance/lock (HR, Admin) – HR-051 monthly payroll cut-off.
 *  { day: 1–31 }  the cut-off day for every month. It counts from the first month whose cut-off has not passed yet
 *                 (under both the old and the new day), so it never locks or unlocks a day at once.
 *  { date }       move one month's cut-off later (the month of the date). Only later, only while it has not passed.
 */
exports.setLock = async (req, res) => {
  const b = req.body || {}, s = await getSecurity(), today = T.today(), cur = today.slice(0, 7), by = await S.actorName(req);
  if (b.day !== undefined && b.day !== '') {
    const day = Number(b.day);
    if (!Number.isInteger(day) || day < 1 || day > 31) return T.bad(res, [['day', 'Cut-off day: 1 to 31 (a shorter month uses its last day)']]);
    const was = lockInfo(s, today).cutoffDay;
    if (day === was) return ok(res, { message: 'Nothing changed' });
    const newC = `${cur}-${String(Math.min(day, lastDay(cur))).padStart(2, '0')}`, oldC = cutoffOf(s, cur);
    const from = (s.attendanceCutoffMonths || []).some(x => x.month === cur) || today > newC || (oldC && today > oldC) ? addMonths(cur, 1) : cur;
    s.attendanceCutoffDays = [...(s.attendanceCutoffDays || []).filter(r => r.from < from), { from, day, by, at: new Date() }];
    await s.save();
    await S.audit(req, 'Attendance', `Set the payroll cut-off to day ${day} of each month from ${from}${was ? ` (was day ${was})` : ''}`, 'ATT-LOCK');
    return ok(res, { message: `Attendance locks on day ${day} of each month, from ${from}`, ...lockInfo(s, today) });
  }
  const d = String(b.date || '');
  if (!T.isoOk(d)) return T.bad(res, [['date', 'Give a cut-off day (1–31) or a date like 2026-12-25']]);
  const ym = d.slice(0, 7), was = cutoffOf(s, ym);
  if (ym < cur) return T.fail(res, 409, 'A past month cannot be changed.');
  if (d > T.addDays(today, 92)) return T.bad(res, [['date', 'The lock date can be at most three months ahead']]);
  if (was && d < was) return T.fail(res, 409, `The cut-off for ${ym} can only move later (now ${was}). Unlocking days that may already be paid is not allowed.`);
  if (was && today > was) return T.fail(res, 409, `The cut-off for ${ym} (${was}) has passed; it cannot be moved.`);
  if (d === was) return ok(res, { message: 'Nothing changed' });
  s.attendanceCutoffMonths = [...(s.attendanceCutoffMonths || []).filter(x => x.month !== ym), { month: ym, date: d, by, at: new Date() }];
  await s.save();
  await S.audit(req, 'Attendance', `Moved the payroll cut-off for ${ym} to ${d}${was ? ` (was ${was})` : ''}`, 'ATT-LOCK');
  ok(res, { message: `Attendance up to ${d} locks after ${d}`, ...lockInfo(s, today) });
};

/**
 * GET /api/attendance/arrears?status=open|settled|all (HR, Admin) – HR-051: days Admin changed after they were locked;
 * HR-057: and leave approved or recorded on locked days. kind: 'Attendance' | 'Leave'.
 */
exports.listArrears = async (req, res) => {
  const st = String(req.query.status || 'open'), f = st === 'all' ? { arrears: { $exists: true } } : st === 'settled' ? { 'arrears.open': false } : { 'arrears.open': true };
  const LeaveRequest = require('../models/LeaveRequest');
  const [rows, lv] = await Promise.all([Attendance.find(f).sort({ date: -1 }).limit(500).lean(), LeaveRequest.find(f).sort({ from: -1 }).limit(500).lean()]);
  const dir = await T.directory([...rows, ...lv].map(r => r.employee));
  const common = r => ({ open: !!r.arrears.open, reason: r.arrears.reason, lock: r.arrears.lock, by: r.arrears.by, at: r.arrears.at, settledBy: r.arrears.settledBy || '', settledAt: r.arrears.settledAt, note: r.arrears.note || '' });
  const items = [
    ...rows.map(r => ({ id: String(r._id), kind: 'Attendance', ...T.person(dir.get(String(r.employee))), date: r.date, checkIn: r.checkIn || '', checkOut: r.checkOut || '', status: r.status, ...common(r),
      before: (() => { const v = (r.revisions || []).filter(x => x.lockOverride).pop(); return v ? { checkIn: v.checkIn || '', checkOut: v.checkOut || '', status: v.status || '' } : null; })() })),
    ...lv.map(l => ({ id: String(l._id), kind: 'Leave', ...T.person(dir.get(String(l.employee))), date: l.from, to: l.to, leaveType: l.type, days: l.days, requestId: l.requestId, leaveStatus: l.status, ...common(l) })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  ok(res, { items });
};

/** POST /api/attendance/arrears/:id/settle (HR, Admin) { note } – the difference was paid or recovered in payroll */
exports.settleArrears = async (req, res) => {
  if (!/^[a-f0-9]{24}$/.test(req.params.id)) return T.fail(res, 404, 'Not found');
  const note = T.clean((req.body || {}).note, 300), by = await S.actorName(req);
  if (note.length < 3) return T.bad(res, [['note', 'Say how it was settled, e.g. "Added to January payroll"']]);
  const set = { $set: { 'arrears.open': false, 'arrears.settledAt': new Date(), 'arrears.settledBy': by, 'arrears.note': note } };
  const r = await Attendance.findOneAndUpdate({ _id: req.params.id, 'arrears.open': true }, set, { new: true }).lean()
    || await require('../models/LeaveRequest').findOneAndUpdate({ _id: req.params.id, 'arrears.open': true }, set, { new: true }).lean();
  if (!r) return T.fail(res, 409, 'This is not waiting for an arrears adjustment.');
  const e = await Employee.findById(r.employee, 'name employeeId').lean();
  await S.audit(req, 'Attendance', `Marked the arrears for ${e ? e.name : ''} on ${r.date || r.from}${r.requestId ? ` (${r.requestId})` : ''} as settled: ${note}`, e ? e.employeeId : '');
  ok(res, { message: 'Marked as settled' });
};

/* ───────────── punch ───────────── */

/** GET /api/attendance/today – your record for today */
exports.today = async (req, res) => {
  const me = await T.me(req, res); if (!me) return;
  const o = await openRecord(me, T.today(), nowHM()); // HR-045: after midnight a night shift still shows its open record
  ok(res, { date: o.date, now: nowHM(), item: dayOut(o.a ? o.a.toObject() : null) });
};

/**
 * HRM-008 / HR-045: optional location sent with check-in / check-out: { lat, lng, accuracy } (metres) or { error } when the
 * device could not give one (denied, unavailable, timeout). Returns [value, error text].
 */
function readLocation(v) {
  if (v === undefined || v === null) return [undefined, null];
  if (typeof v !== 'object') return [undefined, 'Location must be { lat, lng, accuracy } or { error }'];
  if (v.error !== undefined) { const e = String(v.error); return ['denied unavailable timeout unsupported'.split(' ').includes(e) ? { error: e } : undefined, ['denied', 'unavailable', 'timeout', 'unsupported'].includes(e) ? null : 'Location error must be denied, unavailable, timeout or unsupported']; }
  const num = x => (typeof x === 'number' || (typeof x === 'string' && x.trim()) ? Number(x) : NaN); // null and '' are not 0
  const lat = num(v.lat), lng = num(v.lng), acc = v.accuracy === undefined || v.accuracy === null ? undefined : num(v.accuracy);
  if (!(Number.isFinite(lat) && lat >= -90 && lat <= 90 && Number.isFinite(lng) && lng >= -180 && lng <= 180)) return [undefined, 'Latitude -90 to 90 and longitude -180 to 180'];
  if (acc !== undefined && !(Number.isFinite(acc) && acc >= 0 && acc <= 100000)) return [undefined, 'Accuracy: 0 to 100000 metres'];
  const r6 = n => Math.round(n * 1e6) / 1e6;
  return [{ lat: r6(lat), lng: r6(lng), ...(acc !== undefined ? { accuracy: Math.round(acc) } : {}) }, null];
}

/*
 * Office and Field / Offsite attendance (decided 26 Dec 2026). The employee picks the type at check-in, without approval. An Office
 * check-in is measured against their own office (Settings › Offices: latitude, longitude, radius, default 200 m) and shown as
 * 'At office' or 'Outside office – … from office' (a warning only, never a refusal). A Field check-in is not measured. Both need the
 * device location exactly as an Office check-in does, so choosing Field never skips GPS.
 */
const ATT_MODES = ['Office', 'Field'];
const metres = (a, b) => { const R = 6371000, r = x => x * Math.PI / 180, dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng); const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(h))); };
const fmtDist = m => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);
async function officeCheck(emp, loc) {
  if (!loc || !Number.isFinite(loc.lat)) return loc;
  const o = await require('../models/Office').findOne({ nameKey: String(emp.office || '').trim().toLowerCase() }, 'lat lng radius').lean();
  if (!o || !Number.isFinite(o.lat) || !Number.isFinite(o.lng)) return loc; // the office has no location yet: nothing to compare
  const distance = metres(loc, o);
  return { ...loc, distance, atOffice: distance <= (o.radius || 200) };
}
const placeText = (mode, loc) => (mode === 'Field' ? 'Field / Offsite' : loc && loc.atOffice === true ? 'At office' : loc && loc.atOffice === false ? `Outside office – ${fmtDist(loc.distance)} from office` : '');

/** POST /api/attendance/punch { action: 'in' | 'break' | 'out', location?, mode?: 'Office' | 'Field' (check-in) } – your own attendance, at the server's time */
exports.punch = async (req, res) => {
  const me = await T.me(req, res); if (!me) return;
  const action = (req.body || {}).action, date = T.today(), hm = nowHM();
  if (!['in', 'break', 'out'].includes(action)) return T.bad(res, [['action', 'action must be in, break or out']]);
  let [loc, locErr] = readLocation((req.body || {}).location); if (locErr) return T.bad(res, [['location', locErr]]);
  const mode = (req.body || {}).mode === undefined || (req.body || {}).mode === '' ? 'Office' : (req.body || {}).mode;
  if (action === 'in' && !ATT_MODES.includes(mode)) return T.bad(res, [['mode', 'Attendance type: Office or Field']]);
  // HRM-008: the location is required (Data & security setting, on unless HR or Admin turns it off); a break needs none
  if (action !== 'break' && !(loc && Number.isFinite(loc.lat)) && (await getSecurity()).requireLocation !== false) {
    const why = { denied: 'Location is blocked for this site', timeout: 'The device could not find your location in time', unavailable: 'The device could not find your location', unsupported: 'This browser cannot share a location' }[loc && loc.error] || 'No location was sent';
    return T.fail(res, 400, `${why}. Your location is required to check ${action}: allow location for this site (and switch on GPS on a phone), then try again.`);
  }
  const o = action === 'in' ? { a: await Attendance.findOne({ employee: me._id, date }), date, wrap: false } : await openRecord(me, date, hm), a = o.a, wrap = o.wrap;
  const locked = await lockReason(o.date, o.date); if (locked) return T.fail(res, 409, locked);
  if (action === 'in') {
    if (a && a.checkIn) return T.fail(res, 409, `You checked in at ${a.checkIn} today.`);
    const open = await openRecord(me, date, hm);
    if (open.wrap) return T.fail(res, 409, `You are still checked in from ${open.date} (night shift since ${open.a.checkIn}). Check out first.`);
    const shift = await SC.shiftFor(me, date), late = SC.lateFor(shift, hm);
    // HR-045: written only if there is no check-in yet, so two punches at the same moment cannot both count
    try {
      const done = await Attendance.findOneAndUpdate({ employee: me._id, date, $or: [{ checkIn: { $exists: false } }, { checkIn: null }, { checkIn: '' }] }, { $set: { checkIn: hm, status: late ? 'Late' : 'Present', source: 'Punch', breaks: [], breakMinutes: 0, workedMinutes: 0, mode, ...(loc ? { inLocation: mode === 'Office' ? await officeCheck(me, loc) : loc } : {}) } }, { upsert: true, new: true });
      if (!done) return T.fail(res, 409, 'You are already checked in today.');
    } catch (e) { if (e.code === 11000) { const x = await Attendance.findOne({ employee: me._id, date }).lean(); return T.fail(res, 409, `You checked in at ${x && x.checkIn} today.`); } throw e; }
    const saved = await Attendance.findOne({ employee: me._id, date }).lean(), where = placeText(mode, saved.inLocation);
    await S.audit(req, 'Attendance', `Checked in at ${hm}${late ? ' (late)' : ''} · ${mode === 'Field' ? 'Field / Offsite' : 'Office'}${where && mode === 'Office' ? ` (${where})` : ''}`, date);
    return ok(res, { message: `Checked in at ${hm}${late ? ` · late for the ${shift.name} shift` : ''}${where ? ` · ${where}` : ''}`, warning: !!(saved.inLocation && saved.inLocation.atOffice === false && mode === 'Office'), item: dayOut(saved) });
  }
  if (!a || !a.checkIn) return T.fail(res, 409, 'Check in first.');
  if (a.checkOut) return T.fail(res, 409, `You checked out at ${a.checkOut} today.`);
  if (action === 'break') {
    const open = a.breaks.find(b => !b.end);
    if (open) open.end = hm; else a.breaks.push({ start: hm, end: null });
    a.breakMinutes = breakTotal(a.breaks, hm, wrap); await a.save();
    return ok(res, { message: open ? `Break ended · ${span(open.start, hm, wrap)} min` : `Break started at ${hm}`, item: dayOut(a.toObject()) });
  }
  a.breaks.forEach(b => { if (!b.end) b.end = hm; });
  // HR-045: across midnight for a night shift (checked out the next morning on the evening's record)
  const breakMinutes = breakTotal(a.breaks, hm, wrap), workedMinutes = Math.max(0, span(a.checkIn, hm, wrap) - breakMinutes);
  // HR-049: early departure is stored (shifts that end after midnight: early when leaving before their end the next morning)
  const shift = await SC.shiftFor(me, o.date), overnight = shift && mins(shift.end) < mins(shift.start);
  const early = !shift ? 0 : !overnight ? mins(shift.end) - mins(hm) : wrap ? mins(shift.end) - mins(hm) : 0;
  // HR-045: written only if not checked out yet, so two check-outs at the same moment cannot both count
  const r = await Attendance.updateOne({ _id: a._id, checkOut: { $in: [null, ''] } }, { $set: { checkOut: hm, breaks: a.breaks.map(x => ({ start: x.start, end: x.end })), breakMinutes, workedMinutes, earlyMinutes: Math.max(0, early), overBreakMinutes: SC.overBreak(shift, breakMinutes), ...(loc ? { outLocation: a.mode === 'Office' ? (loc = await officeCheck(me, loc)) : loc } : {}) } });
  if (!r.modifiedCount) { const x = await Attendance.findById(a._id).lean(); return T.fail(res, 409, `You checked out at ${x && x.checkOut} today.`); }
  Object.assign(a, { checkOut: hm, breakMinutes, workedMinutes, earlyMinutes: Math.max(0, early), overBreakMinutes: SC.overBreak(shift, breakMinutes) });
  await S.audit(req, 'Attendance', `Checked out at ${hm}${wrap ? ` (night shift of ${o.date})` : ''}${early > 0 ? ` (${early} min before shift end)` : ''}`, o.date);
  const whereOut = a.mode === 'Office' ? placeText('Office', loc) : '';
  ok(res, { message: `Checked out at ${hm} · ${Math.floor(a.workedMinutes / 60)} h ${a.workedMinutes % 60} min worked${early > 0 ? ` · ${early} min early` : ''}${whereOut ? ` · ${whereOut}` : ''}`, warning: !!(loc && loc.atOffice === false && a.mode === 'Office'), item: dayOut({ ...a.toObject(), ...(loc ? { outLocation: loc } : {}) }) });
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
  // HR-051: a locked day can be changed only by Admin, who must say so (override) and give a reason; it is flagged for arrears
  const locked = await lockReason(b.date, T.today()), override = !!locked && req.role === 'ADMIN' && b.override === true;
  if (locked && !override) return T.fail(res, 409, req.role === 'ADMIN' ? `${locked} To change it anyway, confirm the override; the day is then flagged for an arrears adjustment.` : `${locked} Only Admin can change a locked day (it then goes to payroll as an arrears adjustment).`);
  if (override && reason.length < 10) return T.bad(res, [['reason', 'Explain why a locked day is changed (at least 10 characters)']]);
  const cur = await Attendance.findOne({ employee: emp._id, date: b.date }).lean();
  const shift = await SC.shiftFor(emp, b.date), worked = Math.max(0, mins(b.checkOut) - mins(b.checkIn) - brk), by = await S.actorName(req);
  const rev = { at: new Date(), by, checkIn: cur && cur.checkIn, checkOut: cur && cur.checkOut, status: cur && cur.status, reason, ...(override ? { lockOverride: locked } : {}) };
  await Attendance.findOneAndUpdate({ employee: emp._id, date: b.date }, { $set: { checkIn: b.checkIn, checkOut: b.checkOut, breakMinutes: brk, workedMinutes: worked, earlyMinutes: shift && mins(shift.end) > mins(shift.start) ? Math.max(0, mins(shift.end) - mins(b.checkOut)) : 0, overBreakMinutes: SC.overBreak(shift, brk), status: SC.lateFor(shift, b.checkIn) ? 'Late' : 'Present', source: 'HR entry', ...(override ? { arrears: { open: true, at: new Date(), by, reason, lock: locked } } : {}) }, $push: { revisions: rev } }, { upsert: true });
  await S.audit(req, 'Attendance', `${override ? 'LOCKED DAY OVERRIDE: ' : ''}Changed ${emp.name}'s times for ${b.date}: ${cur && cur.checkIn ? `${cur.checkIn}–${cur.checkOut || '?'}` : 'no record'} → ${b.checkIn}–${b.checkOut} (${reason})${override ? ` · ${locked} · flagged for arrears` : ''}`, emp.employeeId);
  await inbox.toEmployees([emp._id], { email: 'att_changed', icon: 'clock', text: `Your attendance for ${b.date} was changed to ${b.checkIn}–${b.checkOut}: ${reason}`, link: 'hr-attendance' }, { except: req.user._id });
  ok(res, { message: override ? `Attendance updated for ${emp.name}. The day was locked, so it is flagged for an arrears adjustment in payroll.` : `Attendance updated for ${emp.name}`, arrears: override });
};

/* ───────────── overtime ───────────── */

async function otScope(req) {
  if (isHR(req)) return null;
  const me = await selfEmployee(req);
  return me && req.role === 'MANAGER' ? [...await reportsUnder(me._id), ...await require('../services/delegation').delegatedTree(me._id, T.today())] : [];
}
const otOut = (o, dir, req, scope, meId) => {
  const own = meId && o.employee.equals(meId);
  return { id: o.otId, ...T.person(dir.get(String(o.employee))), date: o.date, hours: o.hours, reason: o.reason, source: o.source, status: o.status, compDays: o.compDays || 0, compExpires: o.compExpires || '', decidedBy: o.decision && o.decision.byName || '', comment: o.decision && o.decision.comment || '',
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

/**
 * GET /api/attendance/overtime/report?month=YYYY-MM&department= – HR-052 overtime report for a month, per person.
 * Managers: their team, hours only. HR and Admin: everyone, with the amount (from the payslip once frozen, else an estimate
 * by the payroll rule).
 */
exports.overtimeReport = async (req, res) => {
  const month = String(req.query.month || T.today().slice(0, 7));
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return T.bad(res, [['month', 'Month must look like 2026-12']]);
  const scope = await otScope(req);
  if (scope !== null && !scope.length) return T.fail(res, 403, 'Only managers, HR and Admin see the overtime report.');
  const withPay = isHR(req);
  const r = await require('../services/overtimeReport').build({ month, ids: scope, department: T.clean(req.query.department, 60), withPay });
  ok(res, { ...r, withPay });
};

/** POST /api/attendance/overtime { date, hours, reason, employeeId? } – your own claim, or (manager/HR) recorded for someone in your team */
exports.addOvertime = async (req, res) => {
  const me = await selfEmployee(req), b = req.body || {}, hours = Number(b.hours), reason = T.clean(b.reason, 500), errs = [];
  if (!T.isoOk(b.date) || b.date > T.today()) errs.push(['date', 'Choose today or an earlier date']);
  if (!(hours >= 0.5 && hours <= CO.MAX_HOURS && hours * 2 === Math.round(hours * 2))) errs.push(['hours', `Hours: 0.5 to ${CO.MAX_HOURS}, in half hours`]);
  if (reason.length < 3) errs.push(['reason', 'Say what the work was']);
  if (errs.length) return T.bad(res, errs);
  let emp = me, source = 'Claim';
  if (b.employeeId && (!me || String(b.employeeId).toUpperCase() !== me.employeeId)) {
    if (req.role === 'EMPLOYEE') return T.fail(res, 403, 'You can only claim overtime for yourself.');
    emp = await T.teamMember(req, res, b.employeeId, { fields: 'employeeId name reportingManager' }); if (!emp) return;
    source = 'Recorded';
  }
  if (!emp) return T.fail(res, 403, 'Your login is not linked to an employee record.');
  // HRM-005: a weekly off or holiday earns comp-off and never reaches payroll, so the payroll lock does not stop it
  const off = await CO.isOffDay(await Employee.findById(emp._id), b.date);
  if (off && hours < CO.MIN_HOURS) return T.bad(res, [['hours', `${b.date} is a weekly off or holiday: work that day earns comp-off from ${CO.MIN_HOURS} hours (half a day) or ${CO.FULL_HOURS} hours (a full day)`]]);
  if (!off && hours > 6) return T.bad(res, [['hours', 'Overtime on a working day: 0.5 to 6 hours']]);
  // HR-046 (decided 14 Dec 2026): on a scheduled working day the person must have been at work – no claim on a day of approved
  // full-day leave, and a check-in must exist that day. A weekly off or holiday needs neither (comp-off rules and approval apply).
  // The same for overtime a manager or HR records for someone.
  if (!off) {
    const lv = await require('../models/LeaveRequest').findOne({ employee: emp._id, status: 'Approved', from: { $lte: b.date }, to: { $gte: b.date }, halfDay: { $ne: true } }, 'requestId type').lean();
    if (lv) return T.fail(res, 409, `${me && emp._id.equals(me._id) ? 'You were' : `${emp.name || 'This person'} was`} on approved ${lv.type.toLowerCase()} (${lv.requestId}) on ${b.date}, so there is no overtime to claim.`);
    const att = await Attendance.findOne({ employee: emp._id, date: b.date, checkIn: { $nin: [null, ''] } }, 'checkIn').lean();
    if (!att) return T.bad(res, [['date', `There is no check-in on ${b.date}. Overtime on a working day needs the day's attendance first: raise an attendance correction for that day, then claim.`]]);
  }
  if (off && T.addDays(b.date, await CO.expiryDays()) < T.today()) return T.fail(res, 409, 'That day is too long ago: the comp-off would already have expired.');
  const locked = off ? '' : await lockReason(b.date, T.today()); if (locked) return T.fail(res, 409, locked);
  const by = await S.actorName(req), otId = 'OT' + (await Counter.next('overtime', 100));
  try { await Overtime.create({ otId, employee: emp._id, date: b.date, hours, reason, source, raisedBy: req.user._id, raisedByName: by }); }
  catch (e) { if (e.code === 11000) return T.fail(res, 409, 'There is already overtime for that day.'); throw e; }
  await S.audit(req, 'Attendance', `${source === 'Claim' ? 'Claimed' : `Recorded for ${emp.name}`} ${hours} h overtime on ${b.date}`, otId);
  if (source === 'Claim') await inbox.toApprover(await Employee.findById(emp._id, 'reportingManager').lean(), { email: 'overtime_request', icon: 'timer', text: `${by} claimed ${hours} h overtime for ${b.date}`, link: 'hr-attendance' });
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
  const off = approve && await CO.isOffDay(await Employee.findById(o.employee), o.date), comp = off ? CO.daysFor(o.hours) : 0, until = comp ? T.addDays(o.date, await CO.expiryDays()) : '';
  if (off && !comp) return T.fail(res, 409, `${o.date} is a weekly off or holiday, which earns comp-off from ${CO.MIN_HOURS} hours and is not paid. Reject this claim and ask for the right hours.`);
  if (approve && !off) { const locked = await lockReason(o.date, T.today()); if (locked) return T.fail(res, 409, `${locked} Approve it as an arrears adjustment in payroll instead.`); }
  const by = await S.actorName(req);
  const done = await Overtime.findOneAndUpdate({ _id: o._id, status: 'Pending' }, { $set: { status: approve ? 'Approved' : 'Rejected', ...(approve ? { compDays: comp, ...(comp ? { compExpires: until } : {}) } : {}), decision: { by: req.user._id, byName: by, at: new Date(), comment: reason } } }, { new: true });
  if (!done) return T.fail(res, 409, `This overtime is already ${o.status.toLowerCase()}.`);
  const emp = await Employee.findById(o.employee, 'name').lean();
  await S.audit(req, 'Attendance', `${approve ? 'Approved' : 'Rejected'} ${o.hours} h overtime for ${emp.name} (${o.date})${comp ? `: ${comp} day(s) of comp-off, use by ${until}` : ''}${reason ? ': ' + reason : ''}`, o.otId);
  await inbox.toEmployees([o.employee], { icon: 'timer', text: comp ? `Your work on ${o.date} was approved: ${comp} day(s) of comp-off, use by ${until}` : `Your ${o.hours} h overtime for ${o.date} was ${approve ? 'approved' : 'rejected' + (reason ? ': ' + reason : '')}`, link: 'hr-attendance' });
  if (comp) await require('../services/leaveLedger').follow(o.employee, o.date.slice(0, 4));
  ok(res, { message: comp ? `Approved: ${emp.name} gets ${comp} day(s) of comp-off, use by ${until}` : `${o.hours} h overtime ${approve ? 'approved' : 'rejected'} for ${emp.name}` });
};

/**
 * PUT /api/attendance/records/mode (HR, Admin) { employeeId, date, mode: 'Office' | 'Field', reason } – change the attendance type
 * chosen at check-in (decided 26 Dec 2026). Nobody changes their own; the old and new type, who and when are kept in `revisions`
 * and the audit log, and the person is told. An Office day is measured against the office again; a Field day is not measured.
 */
exports.setMode = async (req, res) => {
  const b = req.body || {}, errs = [], reason = T.clean(b.reason, 300);
  if (!T.isoOk(b.date)) errs.push(['date', 'Choose the date']);
  if (!ATT_MODES.includes(b.mode)) errs.push(['mode', 'Attendance type: Office or Field']);
  if (reason.length < 3) errs.push(['reason', 'Say why the type changes']);
  if (errs.length) return T.bad(res, errs);
  const emp = await S.findEmployee(req, res, b.employeeId); if (!emp) return;
  const me = await selfEmployee(req);
  if (me && me._id.equals(emp._id)) return T.fail(res, 403, 'Your own attendance type is changed by another HR or Admin user.');
  const a = await Attendance.findOne({ employee: emp._id, date: b.date });
  if (!a || !a.checkIn) return T.fail(res, 404, `${emp.name} has no check-in on ${b.date}.`);
  const from = a.mode || ''; // a day from before attendance types is legacy, never assumed to be Office
  if (from === b.mode) return T.fail(res, 400, `This day is already ${b.mode === 'Field' ? 'Field / Offsite' : 'Office'}.`);
  const strip = l => { if (!l) return l; const o = l.toObject ? l.toObject() : { ...l }; delete o.distance; delete o.atOffice; return o; };
  const by = await S.actorName(req), set = { mode: b.mode };
  if (a.inLocation) set.inLocation = b.mode === 'Office' ? await officeCheck(emp, strip(a.inLocation)) : strip(a.inLocation);
  if (a.outLocation) set.outLocation = b.mode === 'Office' ? await officeCheck(emp, strip(a.outLocation)) : strip(a.outLocation);
  const done = await Attendance.findOneAndUpdate({ _id: a._id, ...(a.mode ? { mode: a.mode } : { mode: { $exists: false } }) }, { $set: set, $push: { revisions: { at: new Date(), by, reason, modeFrom: from, modeTo: b.mode } } }, { new: true }).lean();
  if (!done) return T.fail(res, 409, 'This day was changed just now. Reload and try again.');
  const name = m => (m === 'Field' ? 'Field / Offsite' : m === 'Office' ? 'Office' : 'Not recorded');
  await S.audit(req, 'Attendance', `Changed ${emp.name}'s attendance type for ${b.date}: ${name(from)} → ${name(b.mode)}: ${reason}`, b.date);
  await inbox.toEmployees([emp._id], { email: 'att_changed', icon: 'map-pin', text: `Your attendance on ${b.date} was changed from ${name(from)} to ${name(b.mode)}: ${reason}`, link: 'hr-attendance' }, { except: req.user._id });
  ok(res, { message: `${emp.name}, ${b.date}: ${name(from)} → ${name(b.mode)}`, item: dayOut(done) });
};
