/**
 * HR-061: loss of pay by employee for one month: approved Loss-of-pay leave and unauthorised absences (Absent / Half day on
 * working days without approved leave or an open correction, counted once attendance is locked), HR-entered days and days
 * before joining / after leaving. From the payslips once the run is frozen (step 3+); before that worked out by the payroll
 * engine on the run as it stands (or on an empty run when there is none yet), so it always matches what payroll does.
 */
const PayrollRun = require('../models/PayrollRun');
const PayrollEntry = require('../models/PayrollEntry');
const LeaveRequest = require('../models/LeaveRequest');
const P = require('./payrollCalc');

async function build({ month }) {
  const run = await PayrollRun.findOne({ month }).lean(), frozen = !!run && run.step >= 3;
  const entries = frozen ? await PayrollEntry.find({ run: run._id }).lean() : (await P.computeRun(run || { month, step: 0, adjustments: [], holds: [] })).entries;
  const locked = !!run && run.step >= 1, from = frozen ? 'Payslip' : 'Estimate';
  // dates of the approved LOP leave in the month, for the frozen entries that predate lopParts
  const D = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate(), first = `${month}-01`, last = `${month}-${String(D).padStart(2, '0')}`;
  const lv = await LeaveRequest.find({ type: 'Loss of pay', status: 'Approved', from: { $lte: last }, to: { $gte: first } }, 'employee requestId from to days').lean();
  // payslips frozen before the split was stored: the split is worked out again by the engine, the total stays the payslip's
  const again = frozen && entries.some(e => e.lopDays > 0 && !(e.lopParts && e.lopParts.leave != null))
    ? new Map((await P.computeRun(run)).entries.map(x => [String(x.employee), x.lopParts])) : new Map();
  const items = entries.filter(e => e.lopDays > 0).map(e => {
    const stored = e.lopParts && e.lopParts.leave != null, p = stored ? e.lopParts : again.get(String(e.employee)) || {}, mine = lv.filter(l => String(l.employee) === String(e.employee));
    const sum = Math.round(((p.leave || 0) + (p.absence || 0) + (p.manual || 0) + (p.notEmployed || 0)) * 100) / 100;
    const check = !stored && p.leave != null && Math.min(sum, e.daysInMonth) !== e.lopDays ? `The split is worked out again today and adds up to ${sum} days; the payslip has ${e.lopDays}.` : '';
    const amount = (e.deductions || []).filter(d => d.kind === 'lop').reduce((a, d) => a + d.amount, 0);
    return { employeeId: e.employeeId, name: e.name, department: e.department, lopLeaveDays: p.leave ?? null, leaveRequests: (p.leaveIds || mine.map(l => l.requestId)).join(' '),
      absenceDays: p.absence ?? null, absenceDates: e.absenceDates || [], hrDays: p.manual ?? null, notEmployedDays: p.notEmployed ?? null,
      lopDays: e.lopDays, paidDays: e.paidDays, daysInMonth: e.daysInMonth, amount, from, check };
  }).sort((a, b) => b.lopDays - a.lopDays || a.name.localeCompare(b.name));
  const t = k => Math.round(items.reduce((a, x) => a + (x[k] || 0), 0) * 100) / 100;
  return { month, payroll: { step: run ? run.step : 0, frozen, attendanceLocked: locked },
    note: locked ? '' : 'Attendance for this month is not locked yet, so absences are not counted as loss of pay (they are once payroll step 1 locks it).',
    items, totals: { people: items.length, lopLeaveDays: t('lopLeaveDays'), absenceDays: t('absenceDays'), hrDays: t('hrDays'), lopDays: t('lopDays'), amount: t('amount') } };
}
module.exports = { build };
