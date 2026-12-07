// Attendance rules shared by My workspace, Attendance, Shifts and Dashboard (same as the original).
import { getDB, getRole, getUser, audit } from '../store/store.js';
import { empByName, shiftOf, inScope } from './hr.js';
import { TODAY } from '../data/constants.js';
import { fmtD, fmt12, fmtHM, nowHM, pad2, toMin } from './format.js';
import { downloadCSV } from './csv.js';

export const WEEK = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22'];
export const NOV = Array.from({ length: 30 }, (_, i) => `2026-11-${pad2(i + 1)}`);
export const OT_TONE = { Pending: 'warn', Approved: 'good', Rejected: 'bad' };
export const CORR_TONE = { Pending: 'warn', Approved: 'good', Rejected: 'bad' };

export const holidayOn = iso => getDB().holidays.find(h => h.date === iso && h.type !== 'Optional');

// Check-in and check-out times can only be changed by the Super Admin, or the HR Manager for someone else.
export const canEditAttFor = n => getRole() === 'admin' || (getRole() === 'hr' && n !== getUser().name);
export const canApproveCorr = n => canEditAttFor(n);

export function breakMin(p) { return ((p && p.breaks) || []).reduce((a, b) => a + (toMin(b.e || nowHM()) - toMin(b.s)), 0); }
export const attFlags = a => { const sh = shiftOf(empByName(a.name)); const late = toMin(a.in) - toMin(sh.start), early = toMin(sh.end) - toMin(a.out); return { late: late > sh.grace ? late : 0, early: early > 0 ? early : 0, worked: toMin(a.out) - toMin(a.in) - (a.brk || 0) }; };
export const attLocked = iso => { const L = getDB().settings.attLock; if (!L) return false; return iso.slice(0, 7) < L.slice(0, 7) || (iso.slice(0, 7) === L.slice(0, 7) && TODAY > L); };
export const otDetected = a => { const sh = shiftOf(empByName(a.name)); const m = toMin(a.out) - toMin(sh.end); return m >= (getDB().settings.otMin || 30) ? Math.round(m / 30) / 2 : 0; };

// Check in, start or end a break, check out (runs inside update()). Returns the toast text.
export function punchAction(db, kind) {
  const me = getUser().name, hm = nowHM(), p = db.punch[me];
  if (kind === 'in') { db.punch[me] = { date: TODAY, in: hm, out: null, breaks: [] }; return `Checked in at ${fmt12(hm)}`; }
  if (!p) return '';
  if (kind === 'break') {
    p.breaks = p.breaks || []; const open = p.breaks.find(b => !b.e);
    if (open) { open.e = hm; return `Break ended · ${toMin(hm) - toMin(open.s)} min`; }
    p.breaks.push({ s: hm, e: null }); return `Break started at ${fmt12(hm)}`;
  }
  (p.breaks || []).forEach(b => { if (!b.e) b.e = hm; }); p.out = hm;
  const sh = shiftOf(empByName(me)), early = toMin(sh.end) - toMin(hm), brk = breakMin(p);
  db.attLog = db.attLog.filter(a => !(a.name === me && a.date === p.date)); db.attLog.push({ name: me, date: p.date, in: p.in, out: hm, brk });
  if (early > 0) audit(db, 'Attendance', `Early departure: checked out ${early} min before shift end`, p.date);
  return `Checked out at ${fmt12(hm)} · ${fmtHM(toMin(hm) - toMin(p.in) - brk)} worked${early > 0 ? ` · ${early} min early` : ''}`;
}

// The only place check-in / check-out times change after the punch: a direct edit or an approved correction.
// Runs inside update(). Returns an error message, or '' when done.
export function setAttTimes(db, name, date, tin, tout, why, brk) {
  if (!canEditAttFor(name)) return 'Only the Super Admin or HR Manager can change check-in and check-out times';
  let a = db.attLog.find(z => z.name === name && z.date === date);
  const before = a ? `${fmt12(a.in)} – ${fmt12(a.out)}` : 'no record';
  if (!a) { if (!tin || !tout) return 'Both check-in and check-out are needed to create a record'; a = { name, date, in: tin, out: tout, brk: 0 }; db.attLog.push(a); }
  if (tin) a.in = tin; if (tout) a.out = tout; if (brk !== undefined && brk !== '') a.brk = Math.max(0, +brk || 0);
  a.edited = { by: getUser().name, on: TODAY, why };
  audit(db, 'Attendance', `Changed check-in/out for ${name} on ${fmtD(date)}: ${before} → ${fmt12(a.in)} – ${fmt12(a.out)} (${why})`, date);
  return '';
}

const attCSV = list => [['Employee', 'Date', 'Check-in', 'Check-out', 'Break (min)', 'Worked (min)', 'Late (min)', 'Early departure (min)'], ...list.map(a => { const f = attFlags(a); return [a.name, a.date, a.in, a.out, a.brk || 0, f.worked, f.late, f.early]; })];
export const exportAttendance = () => downloadCSV('attendance-report.csv', attCSV(getDB().attLog.filter(a => inScope(a.name)).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name))));
export const exportMyAttendance = () => downloadCSV('my-attendance.csv', attCSV(getDB().attLog.filter(a => a.name === getUser().name).sort((a, b) => a.date.localeCompare(b.date))));
export const exportAllAttendance = () => attCSV(getDB().attLog.slice().sort((a, b) => a.date.localeCompare(b.date)));
