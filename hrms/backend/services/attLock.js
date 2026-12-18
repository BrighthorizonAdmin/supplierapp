/**
 * Is attendance for a date locked? Locked dates cannot get corrections, edits, punches or overtime.
 *  - a month whose payroll has started (attendance locked step done), or
 *  - the monthly payroll cut-off (HR-051, decided 15 Dec 2026):
 *      · HR sets a cut-off day once (e.g. 25); every month gets that date (the month's last day when it is shorter).
 *        A new day counts from the first month whose cut-off has not passed yet, so changing it never unlocks a day.
 *      · One month's date can be moved later (never earlier) while it has not passed.
 *      · Once a month's cut-off date has passed, the days up to and including it are locked. The days after it
 *        (e.g. 26th to 31st) stay open, for punches and corrections, until the next month's cut-off passes
 *        or that month's payroll starts.
 *  - the older single lock date (before the monthly day was set): every month before its month is locked, and the
 *    days of its month up to it once it has passed.
 * Only Admin can still change a locked day, with a reason; the record is flagged for an arrears adjustment.
 */
const PayrollRun = require('../models/PayrollRun');
const { getSecurity } = require('./security');

const pad = n => String(n).padStart(2, '0');
const lastDay = ym => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
const addMonths = (ym, n) => { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; };

/** The cut-off day in force for a month (from the history of day settings), or 0. */
function dayFor(s, ym) {
  const rules = (s.attendanceCutoffDays || []).filter(r => r.from <= ym).sort((a, b) => a.from.localeCompare(b.from) || new Date(a.at) - new Date(b.at));
  return rules.length ? rules[rules.length - 1].day : 0;
}

/** A month's cut-off date (YYYY-MM-DD) or '' when none applies. */
function cutoffOf(s, ym) {
  const o = (s.attendanceCutoffMonths || []).find(x => x.month === ym);
  if (o) return o.date;
  const d = dayFor(s, ym);
  if (d) return `${ym}-${pad(Math.min(d, lastDay(ym)))}`;
  const L = s.attendanceLockDate || '';
  return L && L.slice(0, 7) === ym ? L : '';
}

/** Why the date is locked by the cut-off ('' when open). No payroll check here. */
function cutoffReason(s, date, today) {
  const ym = String(date).slice(0, 7), C = cutoffOf(s, ym), L = s.attendanceLockDate || '';
  if (L && ym < L.slice(0, 7)) return `Attendance for ${ym} is locked (cut-off ${L}).`;
  if (C && date <= C) return today > C ? `Attendance up to ${C} is locked (payroll cut-off).` : '';
  // after this month's cut-off (or no cut-off this month): locked once the next month's cut-off has passed
  const N = cutoffOf(s, addMonths(ym, 1));
  if (N && today > N) return `Attendance for ${date} is locked (cut-off ${N}).`;
  return '';
}

async function lockReason(date, today) {
  const month = String(date).slice(0, 7);
  if (await PayrollRun.exists({ month, step: { $gte: 1 } })) return `Attendance for ${month} is locked for payroll.`;
  return cutoffReason(await getSecurity(), date, today);
}

/** What the screens need: the cut-off day, and the cut-off dates of the months around today (oldest first). */
function lockInfo(s, today) {
  const cur = today.slice(0, 7), months = {};
  for (let i = -3; i <= 1; i++) { const ym = addMonths(cur, i), C = cutoffOf(s, ym); if (C) months[ym] = C; }
  const rules = [...(s.attendanceCutoffDays || [])].sort((a, b) => new Date(a.at) - new Date(b.at)), last = rules[rules.length - 1];
  return { cutoffDay: last ? last.day : 0, cutoffDayFrom: last ? last.from : '', lockDate: cutoffOf(s, cur), nextLockDate: cutoffOf(s, addMonths(cur, 1)), legacyLockDate: s.attendanceLockDate || '', cutoffs: months,
    movedMonths: (s.attendanceCutoffMonths || []).filter(x => x.month >= addMonths(cur, -3)).map(x => ({ month: x.month, date: x.date, by: x.by })) };
}

module.exports = { lockReason, cutoffReason, cutoffOf, dayFor, lockInfo, addMonths, lastDay };
