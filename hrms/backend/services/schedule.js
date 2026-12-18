/**
 * Shifts, offices and holidays as they apply to an employee on a given day.
 * Used by the Shifts roster, the Holidays screen and attendance (late marking when HR applies a correction).
 */
const Office = require('../models/Office');
const Shift = require('../models/Shift');
const ShiftAssignment = require('../models/ShiftAssignment');
const Holiday = require('../models/Holiday');
const HrMaster = require('../models/HrMaster');
const Employee = require('../models/Employee');
const { INITIAL_SHIFT_TIMES, INITIAL_OFFICE_STATES } = require('../config/schedule');
const { getMasters } = require('./employeeService');

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dow = iso => DOW[new Date(iso + 'T00:00:00Z').getUTCDay()];
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const dates = (from, to) => { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };
const mins = hm => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + m; };

/**
 * First use only: creates the shifts collection from hr_masters.shifts (ids and names) with the timings the app already showed.
 * Safe to run any number of times and from several requests at once (upsert on the unique shiftId, $setOnInsert only).
 */
let shiftsReady = false;
async function ensureShifts() {
  if (shiftsReady) return;
  // every shift id in hr_masters gets a shifts document (also ones added earlier through PUT /api/employees/meta)
  const masters = await getMasters();
  const have = new Set((await Shift.find({}, 'shiftId').lean()).map(s => s.shiftId));
  for (const s of masters.shifts || []) {
    if (have.has(s.id)) continue;
    const t = INITIAL_SHIFT_TIMES[s.id] || { start: '09:30', end: '18:30', days: 'Mon–Sat', grace: 10, color: 'blue' };
    try {
      await Shift.updateOne({ shiftId: s.id }, { $setOnInsert: { shiftId: s.id, name: s.name, nameKey: s.name.trim().toLowerCase(), ...t, active: true } }, { upsert: true });
    } catch (e) { if (e.code !== 11000) throw e; } // same name already used by another shift id, or created by a parallel request
  }
  shiftsReady = true;
}

/** First use only: one office document per office name already used (hr_masters and employees), with the known states. */
let officesReady = false;
async function ensureOffices() {
  if (officesReady) return;
  const masters = await getMasters();
  for (const name of masters.offices) {
    try {
      await Office.updateOne({ nameKey: name.trim().toLowerCase() }, { $setOnInsert: { name, nameKey: name.trim().toLowerCase(), state: INITIAL_OFFICE_STATES[name] || null, active: true } }, { upsert: true });
    } catch (e) { if (e.code !== 11000) throw e; }
  }
  officesReady = true;
}

/** Keeps the employee form's lists (hr_masters) in step with the shifts and offices collections. */
async function syncMasters() {
  const [shifts, offices] = await Promise.all([Shift.find({ active: true }).sort({ shiftId: 1 }).lean(), Office.find({ active: true }).sort({ name: 1 }).lean()]);
  // offices still used by an employee stay valid in the form anyway (getMasters adds them)
  await HrMaster.updateOne({ _id: 'employees' }, { $set: { shifts: shifts.map(s => ({ id: s.shiftId, name: s.name })), offices: offices.map(o => o.name) } }, { upsert: true });
}

async function shiftMap() { await ensureShifts(); return new Map((await Shift.find().lean()).map(s => [s.shiftId, s])); }
async function defaultShiftId() { await ensureShifts(); const s = await Shift.findOne({ active: true }).sort({ shiftId: 1 }).lean(); return s ? s.shiftId : null; }
async function officeStates() { await ensureOffices(); return new Map((await Office.find().lean()).map(o => [o.nameKey, o.state])); }
const stateOf = (states, office) => states.get(String(office || '').trim().toLowerCase()) || null;

/**
 * For each employee, the shift id on each date. Latest assignment with from <= date wins; before any assignment
 * the employee's saved shift (employees.shift) applies, and without one the first active shift.
 */
async function shiftsOn(emps, from, to) {
  const def = await defaultShiftId();
  const rows = await ShiftAssignment.find({ employee: { $in: emps.map(e => e._id) }, from: { $lte: to } }).sort({ from: 1 }).lean();
  const byEmp = new Map();
  rows.forEach(r => { const k = String(r.employee); if (!byEmp.has(k)) byEmp.set(k, []); byEmp.get(k).push(r); });
  const out = new Map();
  for (const e of emps) {
    const list = byEmp.get(String(e._id)) || [], days = {};
    for (const d of dates(from, to)) {
      let s = null;
      for (const r of list) { if (r.from <= d) s = r.shiftId; else break; }
      days[d] = s || e.shift || def;
    }
    out.set(String(e._id), days);
  }
  return out;
}

/** The shift for one employee on one date (attendance uses this). */
async function shiftFor(emp, date) {
  const m = await shiftsOn([emp], date, date);
  const id = m.get(String(emp._id))[date];
  return id ? Shift.findOne({ shiftId: id }).lean() : null;
}

/** Weekly off for a shift pattern: Sunday for Mon–Sat and Rotational, Saturday and Sunday for Mon–Fri. */
const weeklyOff = (shift, iso) => { const d = dow(iso); return d === 'Sun' || (shift && shift.days === 'Mon–Fri' && d === 'Sat'); };

/** Active holidays that apply to an employee (their office's state and their department), optionally only non-optional ones. */
function appliesTo(h, emp, state) {
  return h.active && h.state === state && atOffice(h, emp.office) && (!h.department || h.department === 'All departments' || h.department === emp.department);
}
/** HRM-009: a holiday limited to some branches applies only there. */
const atOffice = (h, office) => !(h.offices && h.offices.length) || h.offices.some(o => o.trim().toLowerCase() === String(office || '').trim().toLowerCase());

/** Leave types counted in calendar days (statutory maternity leave runs on calendar days). */
const CALENDAR_DAY_LEAVE = ['Maternity leave'];

/**
 * Days a leave request takes: every date from..to except the person's weekly offs (per their shift on that date)
 * and the non-optional holidays of their office's state and department. A half day is 0.5 when it is a working day.
 */
async function leaveDays(emp, type, from, to, half) {
  if (CALENDAR_DAY_LEAVE.includes(type) || type === 'Optional holiday') return half ? 0.5 : dates(from, to).length;
  const working = (await workingDates(emp, from, to)).length;
  return half ? (working ? 0.5 : 0) : working;
}

/** The dates from..to that are working days for this employee (not a weekly off of their shift, not a non-optional holiday). */
async function workingDates(emp, from, to) {
  const [byDay, shifts, states] = await Promise.all([shiftsOn([emp], from, to), shiftMap(), officeStates()]);
  const state = stateOf(states, emp.office);
  const hols = state ? await Holiday.find({ active: true, state, type: { $ne: 'Optional' }, date: { $gte: from, $lte: to } }).lean() : [];
  const off = new Set(hols.filter(h => appliesTo(h, emp, state)).map(h => h.date));
  const days = byDay.get(String(emp._id));
  return dates(from, to).filter(d => !off.has(d) && !weeklyOff(shifts.get(days[d]), d));
}

/** Late if the check-in is after the shift start plus its grace period. */
/** HR-068: break minutes beyond the shift's allowance (0 when the shift has no allowance). */
const overBreak = (shift, breakMinutes) => (shift && shift.breakMinutes > 0 ? Math.max(0, (breakMinutes || 0) - shift.breakMinutes) : 0);

function lateFor(shift, checkIn) {
  if (!shift || !checkIn) return false;
  return mins(checkIn) > mins(shift.start) + (shift.grace || 0);
}

/**
 * The employee form and bulk update save employees.shift directly. Once someone has shift history, the roster reads the
 * history, so such a change is also recorded there (from today). Without history, employees.shift alone is the truth.
 */
async function noteShiftChange(req, emp, oldShift, byName) {
  if (!emp.shift || emp.shift === oldShift) return;
  if (!(await ShiftAssignment.exists({ employee: emp._id }))) return;
  const today = new Date().toLocaleDateString('en-CA');
  await ShiftAssignment.updateOne({ employee: emp._id, from: today }, { $set: { shiftId: emp.shift, source: 'Individual', reason: 'Changed on the employee record', by: req.user._id, byName } }, { upsert: true });
}

module.exports = { noteShiftChange, dow, addDays, dates, mins, ensureShifts, ensureOffices, syncMasters, shiftMap, defaultShiftId, officeStates, stateOf, shiftsOn, shiftFor, weeklyOff, appliesTo, atOffice, leaveDays, workingDates, lateFor, overBreak, Holiday, Employee };
