/**
 * Shifts: definitions, assignments (one employee or a whole department), the weekly/monthly roster, shift change
 * requests and each employee's shift history.
 *
 *   ADMIN, HR  create and edit shifts, assign them, review change requests, see everyone's roster
 *   MANAGER    roster of themselves and their reporting tree; request a change for themselves or a team member
 *   EMPLOYEE   their own roster; request a change for themselves
 *
 * The caller's role and employee record come from the session (req.role, req.user), never from the request body.
 */
const Shift = require('../models/Shift');
const ShiftAssignment = require('../models/ShiftAssignment');
const ShiftChangeRequest = require('../models/ShiftChangeRequest');
const Employee = require('../models/Employee');
const LeaveRequest = require('../models/LeaveRequest');
const Holiday = require('../models/Holiday');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const inbox = require('../services/inbox');
const SC = require('../services/schedule');
const { isHR, selfEmployee, reportsUnder } = require('../services/employeeAccess');
const { withTransaction } = require('../services/txn');
const { WORK_DAYS, SHIFT_COLORS } = require('../config/schedule');
const { lockReason } = require('../services/attLock');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const shiftOut = (s, people) => ({ id: s.shiftId, name: s.name, start: s.start, end: s.end, days: s.days, grace: s.grace, breakMinutes: s.breakMinutes || 0, color: s.color, active: s.active, ...(people !== undefined ? { people } : {}) });
const ACTIVE_EMP = { isActive: true, status: { $ne: 'Exited' } };

/** Employees whose roster this request may see: everyone for HR/Admin, self + reporting tree for a manager, self otherwise. */
async function rosterScope(req) {
  if (isHR(req)) return null; // no restriction
  const me = await selfEmployee(req);
  if (!me) return [];
  return req.role === 'MANAGER' ? [me._id, ...(await reportsUnder(me._id))] : [me._id];
}

/** Checks a start date for an assignment or change: a real date, at most 31 days back and one year ahead. */
function fromError(from, { allowPast = true } = {}) {
  if (!T.isoOk(from)) return 'Date must look like 2026-12-04';
  const today = T.today();
  if (!allowPast && from < today) return 'Pick today or a later date';
  if (from < T.addDays(today, -31)) return 'A shift change can start at most 31 days back';
  if (from > T.addDays(today, 365)) return 'A shift change can start at most one year ahead';
  return null;
}

/** A start date inside locked attendance (payroll started or past the lock date) would change late marks already paid. */
async function lockedError(from) {
  const why = await lockReason(from, T.today());
  return why ? `${why} Pick a start date after it.` : null;
}

/**
 * Puts one employee on a shift from a date. Safe to repeat: one row per employee and start date (upsert).
 * Before the first change, a baseline row records the shift the person had until then, so earlier days keep it.
 * Returns false when the person is already on that shift on that date.
 */
async function assignOne(req, emp, shiftId, from, { source, reason = '', requestId, session = null } = {}) {
  const opt = session ? { session } : {};
  const current = (await SC.shiftsOn([emp], from, from)).get(String(emp._id))[from];
  if (current === shiftId) return false;
  const by = await S.actorName(req);
  if (!(await ShiftAssignment.exists({ employee: emp._id }).session(session))) {
    const doj = emp.dateOfJoining ? new Date(emp.dateOfJoining).toISOString().slice(0, 10) : '2000-01-01';
    const base = doj < from ? doj : '2000-01-01';
    await ShiftAssignment.updateOne({ employee: emp._id, from: base }, { $setOnInsert: { shiftId: current, source: 'Baseline', reason: 'Shift before the first recorded change', by: req.user._id, byName: by } }, { upsert: true, ...opt });
  }
  await ShiftAssignment.updateOne({ employee: emp._id, from }, { $set: { shiftId, source, reason: T.clean(reason, 300), requestId, by: req.user._id, byName: by } }, { upsert: true, ...opt });
  // employees.shift is the shift today (the employee form and profile show it)
  const today = T.today();
  if (from <= today) {
    const now = (await SC.shiftsOn([emp], today, today)).get(String(emp._id))[today];
    await Employee.updateOne({ _id: emp._id }, { $set: { shift: now, updatedBy: req.user._id } }, opt);
  }
  return true;
}

/**
 * HR-068 (decided 15 Dec 2026): an assignment may end on a date; the day after it the person goes back to the shift they
 * would have had without it. A change already planned inside the range (or on the day back) is never overwritten: 'conflict'.
 */
async function assignRange(req, emp, shiftId, from, to, opts) {
  if (!to) return assignOne(req, emp, shiftId, from, opts);
  const after = T.addDays(to, 1);
  const planned = await ShiftAssignment.findOne({ employee: emp._id, from: { $gt: from, $lte: after } }, 'from').session(opts.session || null).lean();
  if (planned) return { conflict: planned.from };
  const back = (await SC.shiftsOn([emp], after, after)).get(String(emp._id))[after];
  const changed = await assignOne(req, emp, shiftId, from, opts);
  if (back && back !== shiftId) await assignOne(req, emp, back, after, { ...opts, reason: `Back after the temporary shift ${from} to ${to}` });
  return changed;
}
const toError = (from, to) => to === undefined || to === null || to === '' ? '' : !T.isoOk(to) ? 'End date must look like 2026-12-31' : to < from ? 'The end date cannot be before the start date' : T.daysBetween(from, to) > 366 ? 'A temporary shift can last at most a year' : '';

/* ───────────── shifts ───────────── */

/** GET /api/shifts – every shift with how many people (in your view) work it today */
exports.list = async (req, res) => {
  await SC.ensureShifts();
  const scope = await rosterScope(req);
  const emps = await Employee.find({ ...ACTIVE_EMP, ...(scope ? { _id: { $in: scope } } : {}) }, 'shift dateOfJoining').lean();
  const today = T.today(), on = await SC.shiftsOn(emps, today, today), counts = {};
  on.forEach(d => { counts[d[today]] = (counts[d[today]] || 0) + 1; });
  const shifts = await Shift.find(req.query.all === 'true' && isHR(req) ? {} : { active: true }).sort({ shiftId: 1 }).lean();
  ok(res, { items: shifts.map(s => shiftOut(s, counts[s.shiftId] || 0)), defaultShiftId: await SC.defaultShiftId() });
};

const spanOf = (a, b) => { const m = x => +x.slice(0, 2) * 60 + +x.slice(3); return (m(b) - m(a) + 1440) % 1440; };
function readShift(b, partial) {
  const errs = [], v = {};
  if (!partial || b.name !== undefined) { v.name = T.clean(b.name, 60); if (v.name.length < 2) errs.push(['name', 'Give the shift a name']); }
  if (!partial || b.start !== undefined) { v.start = String(b.start || ''); if (!T.HM_RX.test(v.start)) errs.push(['start', 'Start time must look like 09:30']); }
  if (!partial || b.end !== undefined) { v.end = String(b.end || ''); if (!T.HM_RX.test(v.end)) errs.push(['end', 'End time must look like 18:30']); }
  if (!partial || b.days !== undefined) { v.days = b.days === undefined ? 'Mon–Sat' : b.days; if (!WORK_DAYS.includes(v.days)) errs.push(['days', `Working days must be one of: ${WORK_DAYS.join(', ')}`]); }
  if (!partial || b.grace !== undefined) { v.grace = b.grace === undefined || b.grace === '' ? 10 : Number(b.grace); if (!Number.isInteger(v.grace) || v.grace < 0 || v.grace > 120) errs.push(['grace', 'Grace period must be 0 to 120 minutes']); }
  // HR-068: break allowance in minutes (0 = none)
  if (!partial || b.breakMinutes !== undefined) { v.breakMinutes = b.breakMinutes === undefined || b.breakMinutes === '' ? 0 : Number(b.breakMinutes); if (!Number.isInteger(v.breakMinutes) || v.breakMinutes < 0 || v.breakMinutes > 240) errs.push(['breakMinutes', 'Break must be 0 to 240 minutes']); }
  if (!partial || b.color !== undefined) { v.color = b.color === undefined ? 'blue' : b.color; if (!SHIFT_COLORS.includes(v.color)) errs.push(['color', 'Choose a colour from the list']); }
  if (v.start && v.end && v.start === v.end) errs.push(['end', 'The shift cannot start and end at the same time']);
  if (v.start && v.end && v.breakMinutes && v.breakMinutes >= spanOf(v.start, v.end)) errs.push(['breakMinutes', 'The break must be shorter than the shift']);
  return { v, errs };
}

/** POST /api/shifts (HR, Admin) { name, start, end, days, grace, color } */
exports.create = async (req, res) => {
  await SC.ensureShifts();
  const { v, errs } = readShift(req.body || {}, false);
  if (errs.length) return T.bad(res, errs);
  if (await Shift.exists({ nameKey: v.name.toLowerCase() })) return T.bad(res, [['name', 'A shift with this name already exists']]);
  const top = await Shift.find({}, 'shiftId').lean();
  const floor = Math.max(0, ...top.map(s => +s.shiftId.slice(1)));
  const shiftId = 'S' + (await Counter.next('shift', floor));
  try {
    await Shift.create({ shiftId, ...v, createdBy: req.user._id, updatedBy: req.user._id });
  } catch (e) { if (e.code === 11000) return T.bad(res, [['name', 'A shift with this name already exists']]); throw e; }
  await SC.syncMasters();
  await S.audit(req, 'Shifts', `Created shift ${v.name} (${v.start}–${v.end}, ${v.days}, grace ${v.grace} min, break ${v.breakMinutes} min)`, shiftId);
  ok(res, { message: `${v.name} shift created`, item: shiftOut(await Shift.findOne({ shiftId }).lean()) }, 201);
};

/** PUT /api/shifts/:shiftId (HR, Admin) – any of the fields, or { active: false } to retire a shift nobody works */
exports.update = async (req, res) => {
  await SC.ensureShifts();
  const s = await Shift.findOne({ shiftId: String(req.params.shiftId || '').toUpperCase() });
  if (!s) return T.fail(res, 404, 'Shift not found');
  const b = req.body || {}, { v, errs } = readShift(b, true);
  if ((v.start || s.start) === (v.end || s.end)) errs.push(['end', 'The shift cannot start and end at the same time']);
  else if ((v.breakMinutes ?? s.breakMinutes ?? 0) >= spanOf(v.start || s.start, v.end || s.end)) errs.push(['breakMinutes', 'The break must be shorter than the shift']);
  if (b.active !== undefined && typeof b.active !== 'boolean') errs.push(['active', 'active must be true or false']);
  if (errs.length) return T.bad(res, errs);
  if (v.name && v.name.toLowerCase() !== s.nameKey && await Shift.exists({ nameKey: v.name.toLowerCase() })) return T.bad(res, [['name', 'A shift with this name already exists']]);
  if (b.active === false && s.active) {
    const today = T.today(), emps = await Employee.find(ACTIVE_EMP, 'shift dateOfJoining').lean();
    const on = await SC.shiftsOn(emps, today, today);
    const n = [...on.values()].filter(d => d[today] === s.shiftId).length;
    const future = await ShiftAssignment.exists({ shiftId: s.shiftId, from: { $gt: today } });
    if (n || future) return T.fail(res, 409, `${n || 'Some'} people work this shift${future ? ' or move to it later' : ''}. Move them to another shift first.`);
    if ((await Shift.countDocuments({ active: true })) <= 1) return T.fail(res, 409, 'At least one shift must stay active.');
  }
  const changed = Object.entries(v).filter(([k, x]) => s[k] !== x).map(([k]) => k);
  if (b.active !== undefined && b.active !== s.active) changed.push('active');
  if (!changed.length) return ok(res, { message: 'Nothing changed', item: shiftOut(s) });
  Object.assign(s, v); if (b.active !== undefined) s.active = b.active; s.updatedBy = req.user._id;
  try { await s.save(); } catch (e) { if (e.code === 11000) return T.bad(res, [['name', 'A shift with this name already exists']]); throw e; }
  await SC.syncMasters();
  await S.audit(req, 'Shifts', b.active === false ? `Retired shift ${s.name}` : `Edited shift ${s.name} (${s.start}–${s.end}, ${s.days}, grace ${s.grace} min, break ${s.breakMinutes || 0} min)`, s.shiftId, changed);
  ok(res, { message: b.active === false ? `${s.name} retired` : `${s.name} updated`, item: shiftOut(s) });
};

/* ───────────── roster ───────────── */

/** GET /api/shifts/roster?from=&to=&q=&department=&page=&limit= – each person's shift, weekly off, holiday or leave per day (max 62 days) */
exports.roster = async (req, res) => {
  const q = req.query, today = T.today();
  const from = q.from && T.isoOk(q.from) ? q.from : today, to = q.to && T.isoOk(q.to) ? q.to : T.addDays(from, 6);
  if (to < from) return T.bad(res, [['to', 'End date cannot be before the start date']]);
  if (T.daysBetween(from, to) > 61) return T.bad(res, [['to', 'A roster covers at most 62 days']]);
  const scope = await rosterScope(req);
  const f = { ...ACTIVE_EMP, ...(scope ? { _id: { $in: scope } } : {}) };
  // HR-013: ?self=1 – only the caller's own row (My workspace: "My shift this week")
  if (q.self === '1') { const me = await selfEmployee(req); f._id = me ? me._id : null; }
  if (q.department) f.department = T.clean(q.department, 60);
  if (q.q) { const rx = new RegExp(T.esc(T.clean(q.q, 60)), 'i'); f.$or = [{ name: rx }, { employeeId: rx }, { department: rx }]; }
  const pg = { ...T.page(q) }; if (!q.limit) { pg.limit = 200; pg.skip = (pg.page - 1) * 200; } // a roster usually shows everyone on one page
  const [total, emps] = await Promise.all([Employee.countDocuments(f), Employee.find(f, 'employeeId name designation department office shift dateOfJoining photo').sort({ name: 1 }).skip(pg.skip).limit(Math.min(pg.limit, 200)).lean()]);
  const [on, shifts, states, leaves] = await Promise.all([
    SC.shiftsOn(emps, from, to), SC.shiftMap(), SC.officeStates(),
    LeaveRequest.find({ employee: { $in: emps.map(e => e._id) }, status: { $in: ['Pending', 'Manager approved', 'Approved'] }, from: { $lte: to }, to: { $gte: from } }, 'employee type from to status').lean(),
  ]);
  const hols = await Holiday.find({ active: true, type: { $ne: 'Optional' }, date: { $gte: from, $lte: to } }).lean();
  const days = SC.dates(from, to);
  const items = emps.map(e => {
    const st = SC.stateOf(states, e.office), sh = on.get(String(e._id)), lv = leaves.filter(l => l.employee.equals(e._id));
    return {
      employeeId: e.employeeId, name: e.name, designation: e.designation, department: e.department, office: e.office, state: st, photo: e.photo,
      shiftId: sh[today] || sh[from],
      days: days.map(d => {
        const s = shifts.get(sh[d]), h = hols.find(x => SC.appliesTo(x, e, st) && x.date === d), l = lv.find(x => x.from <= d && x.to >= d);
        if (h) return { date: d, kind: 'hol', label: h.name, shiftId: sh[d] };
        if (SC.weeklyOff(s, d)) return { date: d, kind: 'off', label: 'Weekly off', shiftId: sh[d] };
        if (l) return { date: d, kind: 'leave', label: l.type + (l.status === 'Approved' ? '' : ' (pending)'), pending: l.status !== 'Approved', shiftId: sh[d] };
        return { date: d, kind: 'shift', shiftId: sh[d] };
      }),
    };
  });
  ok(res, { from, to, items, pagination: T.pageMeta({ page: pg.page, limit: Math.min(pg.limit, 200) }, total) });
};

/* ───────────── assigning ───────────── */

/** POST /api/shifts/assign (HR, Admin) { employeeId, shiftId, from?, reason? } */
exports.assign = async (req, res) => {
  const b = req.body || {}, from = b.from || T.today();
  const shift = await Shift.findOne({ shiftId: String(b.shiftId || '').toUpperCase(), active: true }).lean();
  const errs = [];
  if (!shift) errs.push(['shiftId', 'Choose an active shift']);
  const fe = fromError(from) || (T.isoOk(from) && await lockedError(from)); if (fe) errs.push(['from', fe]);
  const until = b.to || '', te = T.isoOk(from) ? toError(from, until) : ''; if (te) errs.push(['to', te]);
  if (errs.length) return T.bad(res, errs);
  const emp = await S.findEmployee(req, res, b.employeeId); if (!emp) return;
  if (!emp.isActive || emp.status === 'Exited') return T.fail(res, 409, `${emp.name} is no longer active.`);
  const changed = await withTransaction(session => assignRange(req, emp, shift.shiftId, from, until, { source: 'Individual', reason: b.reason, session }));
  if (changed && changed.conflict) return T.fail(res, 409, `${emp.name} already has a shift change from ${changed.conflict}. Pick an end date before it, or change that one first.`);
  if (!changed) return ok(res, { message: `${emp.name} is already on ${shift.name} from ${from}`, changed: false });
  await S.audit(req, 'Shifts', `Moved ${emp.name} to ${shift.name} shift from ${from}${until ? ` until ${until}` : ''}${b.reason ? ': ' + T.clean(b.reason, 200) : ''}`, emp.employeeId);
  ok(res, { message: `${emp.name} moved to ${shift.name}${until ? ` from ${from} until ${until}` : ''}`, changed: true });
};

/** POST /api/shifts/assign-team (HR, Admin) { department, shiftId, from?, office? } – everyone active in the department */
exports.assignTeam = async (req, res) => {
  const b = req.body || {}, from = b.from || T.today(), dep = T.clean(b.department, 60);
  const shift = await Shift.findOne({ shiftId: String(b.shiftId || '').toUpperCase(), active: true }).lean();
  const errs = [];
  if (!dep) errs.push(['department', 'Choose a department']);
  if (!shift) errs.push(['shiftId', 'Choose an active shift']);
  const fe = fromError(from) || (T.isoOk(from) && await lockedError(from)); if (fe) errs.push(['from', fe]);
  const until = b.to || '', te = T.isoOk(from) ? toError(from, until) : ''; if (te) errs.push(['to', te]);
  if (errs.length) return T.bad(res, errs);
  const f = { ...ACTIVE_EMP, department: dep }; if (b.office) f.office = T.clean(b.office, 80);
  const emps = await Employee.find(f);
  if (!emps.length) return T.fail(res, 404, `Nobody active in ${dep}${b.office ? ' at ' + f.office : ''}.`);
  let moved = 0; const skipped = [];
  for (const e of emps) {
    const x = await withTransaction(session => assignRange(req, e, shift.shiftId, from, until, { source: 'Team', reason: `Team assignment: ${dep}`, session }));
    if (x && x.conflict) skipped.push(`${e.name} (change from ${x.conflict})`); else if (x) moved++;
  }
  const same = emps.length - moved - skipped.length;
  await S.audit(req, 'Shifts', `Moved ${dep}${b.office ? ' (' + f.office + ')' : ''} to ${shift.name} shift from ${from}${until ? ` until ${until}` : ''}: ${moved} of ${emps.length} people changed${skipped.length ? `; skipped ${skipped.join(', ')}` : ''}`, shift.shiftId);
  const parts = [moved ? `${moved} people in ${dep} moved to ${shift.name}` : `Nobody in ${dep} was moved`];
  if (same) parts.push(`${same} already on it`); if (skipped.length) parts.push(`${skipped.length} skipped because a shift change is already planned: ${skipped.join(', ')}`);
  ok(res, { message: parts.join('; '), moved, skipped, total: emps.length });
};

/* ───────────── history ───────────── */

/** May this request see this employee's shift details? HR/Admin anyone, a manager their tree and themselves, everyone themselves. */
async function canSee(req, emp) {
  if (isHR(req)) return true;
  const scope = await rosterScope(req);
  return scope.some(id => id.equals(emp._id));
}

/** GET /api/shifts/history/:employeeId */
exports.history = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.employeeId); if (!emp) return;
  if (!(await canSee(req, emp))) return T.fail(res, 403, 'You can only see the shift history of yourself and your team.');
  const [rows, reqs, shifts] = await Promise.all([
    ShiftAssignment.find({ employee: emp._id }).sort({ from: -1, updatedAt: -1 }).lean(),
    ShiftChangeRequest.find({ employee: emp._id }).sort({ createdAt: -1 }).limit(50).lean(),
    SC.shiftMap(),
  ]);
  const nm = id => (shifts.get(id) || {}).name || id;
  const today = T.today(), cur = (await SC.shiftsOn([emp], today, today)).get(String(emp._id))[today];
  ok(res, {
    employeeId: emp.employeeId, name: emp.name, currentShiftId: cur, currentShift: nm(cur),
    assignments: rows.map(r => ({ from: r.from, shiftId: r.shiftId, shift: nm(r.shiftId), source: r.source, reason: r.reason || '', requestId: r.requestId || null, by: r.byName || '', at: r.updatedAt })),
    requests: reqs.map(r => reqOut(r, null, nm)),
  });
};

/* ───────────── change requests ───────────── */

const reqOut = (r, dir, nm = x => x) => ({
  id: r.requestId, ...(dir ? T.person(dir.get(String(r.employee))) : {}), fromShiftId: r.fromShiftId, fromShift: nm(r.fromShiftId), toShiftId: r.toShiftId, toShift: nm(r.toShiftId),
  from: r.from, reason: r.reason, status: r.status, requestedBy: r.requestedByName, decidedBy: r.decision && r.decision.byName || '', comment: r.decision && r.decision.comment || '',
  createdAt: r.createdAt, history: r.history || [],
});

/** POST /api/shifts/change-requests { employeeId?, shiftId, from, reason } – for yourself, or (manager) for someone in your team */
exports.requestChange = async (req, res) => {
  const me = await T.me(req, res); if (!me) return;
  const b = req.body || {}, errs = [];
  let emp = me;
  if (b.employeeId && String(b.employeeId).toUpperCase() !== me.employeeId) {
    if (req.role === 'EMPLOYEE') return T.fail(res, 403, 'You can only request a shift change for yourself.');
    emp = await T.teamMember(req, res, b.employeeId, { fields: 'employeeId name shift dateOfJoining isActive status reportingManager' }); if (!emp) return;
  }
  const shift = await Shift.findOne({ shiftId: String(b.shiftId || '').toUpperCase(), active: true }).lean();
  if (!shift) errs.push(['shiftId', 'Choose an active shift']);
  const fe = fromError(b.from, { allowPast: false }) || await lockedError(b.from); if (fe) errs.push(['from', fe]);
  const reason = T.clean(b.reason, 500); if (reason.length < 3) errs.push(['reason', 'Say why the change is needed']);
  if (errs.length) return T.bad(res, errs);
  const cur = (await SC.shiftsOn([emp], b.from, b.from)).get(String(emp._id))[b.from];
  if (cur === shift.shiftId) return T.fail(res, 409, `${emp._id.equals(me._id) ? 'You are' : emp.name + ' is'} already on ${shift.name} on that date.`);
  const by = await S.actorName(req), requestId = 'SC' + (await Counter.next('shiftChange', 100));
  try {
    await ShiftChangeRequest.create({ requestId, employee: emp._id, fromShiftId: cur, toShiftId: shift.shiftId, from: b.from, reason, requestedBy: req.user._id, requestedByName: by, history: [{ by, action: 'Requested' }] });
  } catch (e) { if (e.code === 11000) return T.fail(res, 409, 'There is already an open shift change request for that date.'); throw e; }
  await S.audit(req, 'Shifts', `Requested a shift change for ${emp.name}: ${cur || '—'} → ${shift.name} from ${b.from}`, requestId);
  await inbox.toRoles(['HR', 'ADMIN'], { icon: 'calendar-clock', text: `Shift change requested for ${emp.name}: ${shift.name} from ${b.from}`, link: 'hr-shifts' }, { except: req.user._id });
  ok(res, { message: 'Shift change requested. HR reviews it.', id: requestId }, 201);
};

/** GET /api/shifts/change-requests?status=&employeeId=&page=&limit= – HR all, a manager theirs and their team's, an employee their own */
exports.listRequests = async (req, res) => {
  const q = req.query, f = {}, scope = await rosterScope(req);
  if (scope) f.employee = { $in: scope };
  if (q.status) f.status = T.clean(q.status, 20);
  if (q.employeeId) { const e = await Employee.findOne({ employeeId: String(q.employeeId).toUpperCase() }, '_id').lean(); if (!e || (scope && !scope.some(id => id.equals(e._id)))) return ok(res, { items: [], pagination: T.pageMeta(T.page(q), 0) }); f.employee = e._id; }
  const pg = T.page(q);
  const [total, rows, shifts] = await Promise.all([ShiftChangeRequest.countDocuments(f), ShiftChangeRequest.find(f).sort({ status: 1, createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean(), SC.shiftMap()]);
  const dir = await T.directory(rows.map(r => r.employee));
  ok(res, { items: rows.map(r => reqOut(r, dir, id => (shifts.get(id) || {}).name || id)), pagination: T.pageMeta(pg, total) });
};

async function loadRequest(req, res) {
  const r = await ShiftChangeRequest.findOne({ requestId: String(req.params.requestId || '').toUpperCase() });
  if (!r) { T.fail(res, 404, 'Shift change request not found'); return null; }
  return r;
}

/** POST /api/shifts/change-requests/:requestId/approve (HR, Admin) { comment? } – moves the employee from the requested date */
exports.approveRequest = async (req, res) => {
  const r = await loadRequest(req, res); if (!r) return;
  const me = await selfEmployee(req);
  if (me && me._id.equals(r.employee)) return T.fail(res, 403, 'Someone else in HR has to approve your own shift change.');
  const emp = await Employee.findById(r.employee);
  const shift = await Shift.findOne({ shiftId: r.toShiftId, active: true }).lean();
  if (!shift) return T.fail(res, 409, 'The requested shift is no longer active. Reject the request instead.');
  // a request approved earlier whose assignment was not written (interrupted on a database without transactions) is finished here
  const resume = r.status === 'Approved' && !(await ShiftAssignment.exists({ employee: r.employee, requestId: r.requestId }));
  if (r.status !== 'Pending' && !resume) return T.fail(res, 409, `This request is already ${r.status.toLowerCase()}.`);
  if (!emp || !emp.isActive || emp.status === 'Exited') return T.fail(res, 409, 'This employee is no longer active.');
  const startOn = r.from < T.today() ? T.today() : r.from, locked = await lockedError(startOn);
  if (locked) return T.fail(res, 409, `${locked.replace(' Pick a start date after it.', '')} Reject this request and ask for a later date.`);
  const by = await S.actorName(req), comment = T.clean((req.body || {}).comment, 500);
  await withTransaction(async session => {
    if (!resume) {
      const claimed = await ShiftChangeRequest.findOneAndUpdate({ _id: r._id, status: 'Pending' }, { $set: { status: 'Approved', decision: { by: req.user._id, byName: by, at: new Date(), comment } }, $push: { history: { by, action: 'Approved' } } }, { new: true, session });
      if (!claimed) { const e = new Error('This request was decided by someone else just now.'); e.status = 409; throw e; }
    }
    const from = r.from < T.today() ? T.today() : r.from; // an old request starts today, never in the past
    await assignOne(req, emp, r.toShiftId, from, { source: 'Change request', reason: r.reason, requestId: r.requestId, session });
  }).catch(e => { if (e.status === 409) return T.fail(res, 409, e.message); throw e; });
  if (res.headersSent) return;
  await S.audit(req, 'Shifts', `Approved shift change ${r.requestId}: ${emp.name} to ${shift.name} from ${r.from}`, r.requestId);
  await inbox.toEmployees([emp._id], { email: 'shift_decided', icon: 'calendar-clock', text: `Your shift changes to ${shift.name} from ${r.from}`, link: 'hr-shifts' });
  ok(res, { message: `${emp.name} moves to ${shift.name} from ${r.from}` });
};

/** POST /api/shifts/change-requests/:requestId/reject (HR, Admin) { reason } */
exports.rejectRequest = async (req, res) => {
  const reason = T.clean((req.body || {}).reason, 500);
  if (reason.length < 3) return T.bad(res, [['reason', 'Give a reason']]);
  const r = await loadRequest(req, res); if (!r) return;
  const me = await selfEmployee(req);
  if (me && me._id.equals(r.employee)) return T.fail(res, 403, 'Someone else in HR has to decide your own shift change.');
  const by = await S.actorName(req);
  const done = await ShiftChangeRequest.findOneAndUpdate({ _id: r._id, status: 'Pending' }, { $set: { status: 'Rejected', decision: { by: req.user._id, byName: by, at: new Date(), comment: reason } }, $push: { history: { by, action: 'Rejected: ' + reason } } }, { new: true });
  if (!done) return T.fail(res, 409, `This request is already ${r.status.toLowerCase()}.`);
  await S.audit(req, 'Shifts', `Rejected shift change ${r.requestId}: ${reason}`, r.requestId);
  await inbox.toEmployees([r.employee], { email: 'shift_decided', icon: 'calendar-clock', text: `Your shift change request was rejected: ${reason}`, link: 'hr-shifts' });
  ok(res, { message: 'Shift change rejected' });
};

/** POST /api/shifts/change-requests/:requestId/cancel – the employee, or whoever raised it, while it is pending */
exports.cancelRequest = async (req, res) => {
  const r = await loadRequest(req, res); if (!r) return;
  const me = await selfEmployee(req);
  if (!r.requestedBy.equals(req.user._id) && !(me && me._id.equals(r.employee))) return T.fail(res, 403, 'You can only cancel your own requests.');
  const by = await S.actorName(req);
  const done = await ShiftChangeRequest.findOneAndUpdate({ _id: r._id, status: 'Pending' }, { $set: { status: 'Cancelled' }, $push: { history: { by, action: 'Cancelled' } } }, { new: true });
  if (!done) return T.fail(res, 409, `This request is already ${r.status.toLowerCase()}.`);
  await S.audit(req, 'Shifts', `Cancelled shift change ${r.requestId}`, r.requestId);
  ok(res, { message: 'Shift change request cancelled' });
};

exports.assignOne = assignOne;
exports.fromError = fromError; exports.lockedError = lockedError; // HR-020: bulk shift changes use the same checks
