/**
 * HR-052: the overtime report for one month, per person.
 *  - Paid overtime: approved claims on working days (no comp-off), the hours payroll pays.
 *  - Comp-off: approved claims on weekly offs and holidays (days of leave, never paid).
 *  - Pending and rejected claims of the month.
 *  - Amount (HR and Admin only): from the frozen payslip once the month's figures are frozen (payroll step 3+);
 *    before that an estimate with the same rule as the payroll engine (services/payrollCalc.js): approved hours ×
 *    (basic or monthly gross) ÷ days divisor ÷ hours a day × multiplier, excluded grades and "overtime off" paying nothing.
 */
const Overtime = require('../models/Overtime');
const Employee = require('../models/Employee');
const PayrollEntry = require('../models/PayrollEntry');
const PayrollRun = require('../models/PayrollRun');
const P = require('./payrollCalc');

const lastOf = ym => `${ym}-${String(new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate()).padStart(2, '0')}`;

/** The hourly overtime rate payroll would use for this person in this month: { rate, why } (rate 0 with why when nothing is paid). */
async function rateFor(e, month, s) {
  const ot = s.overtime || {};
  if (!ot.enabled) return { rate: 0, why: 'Overtime pay is switched off in payroll settings' };
  if ((ot.excludeGrades || []).includes(e.grade)) return { rate: 0, why: `Grade ${e.grade} is excluded from overtime pay` };
  const g = await P.monthlyGross(e, month);
  if (!g) return { rate: 0, why: 'No salary information' };
  const base = ot.base === 'Basic' ? Math.round(g.amount * P.basicPctOf(s, e) / 100) : g.amount;
  return { rate: base / ot.daysDivisor / ot.hoursPerDay * ot.multiplier, why: '' };
}

/**
 * build({ month, ids: ObjectId[] | null (everyone), department, withPay }) → { month, payroll: { step, frozen }, items, totals }
 */
async function build({ month, ids = null, department = '', withPay = false }) {
  const first = `${month}-01`, last = lastOf(month), f = { date: { $gte: first, $lte: last } };
  if (ids) f.employee = { $in: ids };
  const claims = await Overtime.find(f).lean();
  const ef = { _id: { $in: [...new Set(claims.map(o => String(o.employee)))] } };
  if (department) ef.department = department;
  const people = await Employee.find(ef, 'employeeId name department designation grade salaryStructure ctc').lean();
  const byId = new Map(people.map(p => [String(p._id), p]));
  const run = await PayrollRun.findOne({ month }, 'step').lean(), frozen = !!(run && run.step >= 3);
  const s = withPay ? await P.getSettings() : null;
  const entries = withPay && frozen ? new Map((await PayrollEntry.find({ month, employee: { $in: people.map(p => p._id) } }, 'employee earnings overtimeHours').lean()).map(x => [String(x.employee), x])) : new Map();
  const items = [];
  for (const p of people) {
    const mine = claims.filter(o => String(o.employee) === String(p._id));
    const approved = mine.filter(o => o.status === 'Approved'), paid = approved.filter(o => !o.compDays), comp = approved.filter(o => o.compDays > 0), pend = mine.filter(o => o.status === 'Pending');
    const sum = (l, k) => l.reduce((a, o) => a + (o[k] || 0), 0);
    const row = { employeeId: p.employeeId, name: p.name, department: p.department || '', designation: p.designation || '', claims: mine.length,
      paidHours: sum(paid, 'hours'), compHours: sum(comp, 'hours'), compDays: sum(comp, 'compDays'), pendingHours: sum(pend, 'hours'), pending: pend.length, rejected: mine.filter(o => o.status === 'Rejected').length };
    if (withPay) {
      const en = entries.get(String(p._id));
      if (frozen) {
        const line = en && (en.earnings || []).find(x => x.kind === 'overtime');
        Object.assign(row, { amount: line ? line.amount : 0, amountFrom: en ? 'Payslip' : 'Not in payroll', note: en ? (line ? '' : 'No overtime on the payslip') : 'Not in this month\'s payroll' });
      } else {
        const r = row.paidHours ? await rateFor(p, month, s) : { rate: 0, why: '' };
        Object.assign(row, { rate: Math.round(r.rate * 100) / 100, amount: Math.round(r.rate * row.paidHours), amountFrom: 'Estimate', note: r.why });
      }
    }
    items.push(row);
  }
  items.sort((a, b) => b.paidHours - a.paidHours || a.name.localeCompare(b.name));
  const t = k => items.reduce((a, x) => a + (x[k] || 0), 0);
  const totals = { people: items.length, paidHours: t('paidHours'), compHours: t('compHours'), compDays: t('compDays'), pendingHours: t('pendingHours'), pending: t('pending'), rejected: t('rejected'), ...(withPay ? { amount: t('amount') } : {}) };
  return { month, payroll: { step: run ? run.step : null, frozen }, items, totals };
}

module.exports = { build, rateFor };
