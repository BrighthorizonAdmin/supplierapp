// Attendance rules shared by My workspace, Attendance, Shifts and Dashboard (same as the original).
import { getDB, getRole, getUser } from '../store/store.js';
import { empByName, shiftOf, inScope, inMyTeam, isHR, noManager, stateOfEmp } from './hr.js';
import { TODAY } from '../data/constants.js';
import { addDays, fmtD, fmt12, fmtHM, nowHM, pad2, toMin } from './format.js';
import { downloadCSV } from './csv.js';
import { recordExport } from './exportLog.js';

// every date of a month ('2026-12' → ['2026-12-01', …])
export const monthDays = ym => { const n = new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate(); return Array.from({ length: n }, (_, i) => `${ym}-${pad2(i + 1)}`); };
// this week, Monday to Sunday, and this month (the names are kept from the original, which used a fixed sample week)
const mon = addDays(TODAY, -((new Date(TODAY + 'T00:00').getDay() + 6) % 7));
export const WEEK = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
export const NOV = monthDays(TODAY.slice(0, 7));
export const OT_TONE = { Pending: 'warn', Approved: 'good', Rejected: 'bad' };
// attendance-correction statuses from the backend
export const CORR_TONE = { Pending: 'warn', 'Manager approved': 'info', Applied: 'good', Approved: 'good', Rejected: 'bad', 'Awaiting employee': 'warn' };

// Who acts next on an attendance correction (the server enforces the same rules):
//   Pending → the reporting manager approves or rejects; Manager approved → HR or Admin applies it to the record or rejects.
//   HR decides a Pending request directly when the employee has no reporting manager. Nobody decides their own.
export function corrStep(c) {
  if (!c || c.name === getUser().name) return null;
  // the server says when this user decides now (e.g. Admin as the reporting manager of a manager)
  if (c.awaitingMe) return c.status === 'Manager approved' ? 'hr' : 'manager';
  if (getRole() === 'manager') return c.status === 'Pending' && inMyTeam(c.name) ? 'manager' : null;
  if (isHR()) return c.status === 'Manager approved' || (c.status === 'Pending' && noManager(c.name)) ? 'hr' : null;
  return null;
}

// a fixed holiday on that day in the person's state list (their office's state) and for their department
// HRM-009: a holiday limited to some branches applies only there (no branches = every office of the state)
export const atOffice = (h, office) => !(h.offices && h.offices.length) || !office || h.offices.some(o => o.toLowerCase() === String(office).toLowerCase());
export const holidayOn = (iso, name = getUser().name) => {
  const e = empByName(name) || {}, st = stateOfEmp(e);
  return getDB().holidays.find(h => h.date === iso && h.type !== 'Optional' && (!st || h.state === st) && (!h.dept || h.dept === 'All departments' || h.dept === e.dep) && atOffice(h, e.loc));
};

// Check-in and check-out times can only be changed by the Super Admin, or the HR Manager for someone else.
export const canEditAttFor = n => getRole() === 'admin' || (getRole() === 'hr' && n !== getUser().name);
export const canApproveCorr = n => canEditAttFor(n); // kept for old callers; corrections use corrStep()

export function breakMin(p) { return ((p && p.breaks) || []).reduce((a, b) => a + (toMin(b.e || nowHM()) - toMin(b.s)), 0); }
// Late comes from the server's status when the shift has no start time configured; worked minutes come from the record
export const attFlags = a => {
  const sh = shiftOf(empByName(a.name)) || {};
  const late = sh.start && a.in ? toMin(a.in) - toMin(sh.start) : 0, early = sh.end && a.out ? toMin(sh.end) - toMin(a.out) : 0;
  const worked = a.worked || (a.in && a.out ? toMin(a.out) - toMin(a.in) - (a.brk || 0) : 0);
  const overBreak = sh.breakMinutes > 0 && (a.brk || 0) > sh.breakMinutes ? a.brk - sh.breakMinutes : 0; // HR-068
  return { late: late > (sh.grace || 0) ? late : a.status === 'Late' ? Math.max(late, 1) : 0, early: early > 0 ? early : 0, worked, overBreak };
};
// HR-051: same rule as the server (services/attLock.js): days up to a month's cut-off lock once it has passed; the days after
// it stay open until the next month's cut-off passes. The server also locks a month once its payroll has started.
export const attLocked = iso => {
  const I = getDB().settings.attLockInfo || {}, C = I.cutoffs || {}, L = I.legacyLockDate || '', ym = iso.slice(0, 7);
  if (L && ym < L.slice(0, 7)) return true;
  const mine = C[ym];
  if (mine && iso <= mine) return TODAY > mine;
  const d = new Date(+ym.slice(0, 4), +ym.slice(5, 7), 1), next = C[`${d.getFullYear()}-${pad2(d.getMonth() + 1)}`];
  if (next) return TODAY > next;
  const keys = Object.keys(C).sort(); return !!keys.length && ym < keys[0] && TODAY > C[keys[0]];
};
// HRM-005: a weekly off or holiday earns comp-off (the server decides again); there all the hours worked count
export const isOffDay = (iso, name) => { const sh = shiftOf(empByName(name)), d = new Date(iso + 'T00:00').getDay(); return d === 0 || (d === 6 && !!sh && sh.days === 'Mon–Fri') || !!holidayOn(iso, name); };
export const otDetected = a => { if (isOffDay(a.date, a.name)) { const h = Math.min(12, Math.floor((a.worked || 0) / 30) / 2); return h >= 4 ? h : 0; } const sh = shiftOf(empByName(a.name)); const m = toMin(a.out) - toMin(sh.end); return m >= (getDB().settings.otMin || 30) ? Math.round(m / 30) / 2 : 0; };

// Punching and changing times happen on the server: POST /api/attendance/punch and PUT /api/attendance/records.

const attCSV = list => [['Employee', 'Date', 'Check-in', 'Check-out', 'Break (min)', 'Worked (min)', 'Late (min)', 'Early departure (min)', 'Over break (min)'], ...list.map(a => { const f = attFlags(a); return [a.name, a.date, a.in, a.out, a.brk || 0, f.worked, f.late, f.early, f.overBreak]; })];
// HR-133: recorded in the audit log first; resolves to false when there is nothing to export
export const exportAttendance = () => { const list = getDB().attLog.filter(a => inScope(a.name)); if (!list.length) return Promise.resolve(false); return recordExport('attendance', '', list.length).then(() => { downloadCSV('attendance-report.csv', attCSV(list.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)))); return true; }); };
export const exportMyAttendance = () => downloadCSV('my-attendance.csv', attCSV(getDB().attLog.filter(a => a.name === getUser().name).sort((a, b) => a.date.localeCompare(b.date))));
