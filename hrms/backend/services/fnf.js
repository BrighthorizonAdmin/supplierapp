/**
 * HR-087: the full and final settlement of a leaver, worked out from payroll data. Decided 16 Dec 2026 (Hitisha):
 *  - the F&F pays the last month: monthly payroll leaves the person out from the month of the last working day onward
 *    (leaversFor below), and the settlement pays the days of that month up to the last working day, less loss-of-pay days,
 *    plus what that payroll would have carried (January's year-end leave encashment, claims added to that salary);
 *  - each loan is recovered once, here (no EMI in the last month);
 *  - an unreturned asset is deducted at its replacement value; HR may mark it "recovered in the F&F" (it then leaves the
 *    person and is retired), so the settlement can be paid;
 *  - notice-period recovery and PF / PT / TDS stay a note: HR adds them by hand, with a reason (no policy assumed).
 */
const EmployeeExit = require('../models/EmployeeExit');
const Loan = require('../models/Loan');
const Asset = require('../models/Asset');
const LeaveRequest = require('../models/LeaveRequest');
const LeaveYearEnd = require('../models/LeaveYearEnd');
const Reimbursement = require('../models/Reimbursement');
const PayrollRun = require('../models/PayrollRun');
const PayrollEntry = require('../models/PayrollEntry');
const P = require('./payrollCalc');
const SC = require('./schedule');

const LEAVING = ['Serving notice', 'Completed'];
const iso = d => (d ? new Date(d).toISOString().slice(0, 10) : '');
const prevMonth = m => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 2, 1)); return d.toISOString().slice(0, 7); };

/** Leavers whose last working day is in `month` or earlier: payroll leaves them out (their last month is in the F&F). */
async function leaversFor(month, empIds) {
  const xs = await EmployeeExit.find({ employee: { $in: empIds }, status: { $in: LEAVING }, lastWorkingDay: { $lte: `${month}-31` } }, 'employee exitId lastWorkingDay').lean();
  return new Map(xs.map(x => [String(x.employee), x]));
}

/** The settlement lines for an exit: [[label, amount]] (deductions negative) with the working behind them. */
async function estimate(x, emp) {
  const s = await P.getSettings(), lwd = x.lastWorkingDay, month = lwd.slice(0, 7), D = P.daysIn(month), day = +lwd.slice(8, 10), first = `${month}-01`;
  const g = await P.monthlyGross(emp, month);
  if (!g) return null;
  const lines = [], notes = [], doj = iso(emp.dateOfJoining), from = doj > first ? doj : first;
  // salary for the days of the last month up to the last working day (from joining, if they joined that month)
  const pay = P.upTo(g, month, day), before = doj > first ? P.upTo(g, month, +doj.slice(8, 10) - 1).salary : 0, days = day - (doj > first ? +doj.slice(8, 10) - 1 : 0);
  lines.push([`Salary for ${days} of ${D} days in ${month} (to ${lwd})`, pay.salary - before]);
  // loss of pay in those days: approved LOP leave and unauthorised absences, at the payroll's per-day rate
  const lopDates = [];
  for (const l of await LeaveRequest.find({ employee: emp._id, type: 'Loss of pay', status: 'Approved', from: { $lte: lwd }, to: { $gte: from } }).lean()) {
    const a = l.from > from ? l.from : from, b = l.to < lwd ? l.to : lwd, wd = await SC.workingDates(emp, a, b);
    if (l.halfDay) { if (wd[0]) lopDates.push([wd[0], 0.5]); } else wd.forEach(d => lopDates.push([d, 1]));
  }
  if (s.absenceLop !== false) for (const [d, f] of Object.entries((await P.absencesFor([emp], from, lwd)).get(String(emp._id)) || {})) lopDates.push([d, f]);
  if (lopDates.length) {
    const lopDiv = s.lopBasis === '26 days' ? 26 : s.lopBasis === 'Working days' ? ((await SC.workingDates(emp, first, `${month}-${String(D).padStart(2, '0')}`)).length || D) : D;
    const rateOn = d => (g.segments ? (g.segments.find(x => x.from <= +d.slice(8, 10) && x.to >= +d.slice(8, 10)) || g.segments[g.segments.length - 1]).rate : g.amount);
    const n = lopDates.reduce((a, [, f]) => a + f, 0), amt = Math.round(lopDates.reduce((a, [d, f]) => a + f * rateOn(d) / lopDiv, 0));
    lines.push([`Loss of pay (${n} day${n === 1 ? '' : 's'}: ${lopDates.map(([d]) => d.slice(5)).sort().join(', ')})`, -amt]);
  }
  // an earlier month still to be paid by payroll is not part of the settlement
  const pm = prevMonth(month);
  if (pm >= doj.slice(0, 7) && !(await PayrollEntry.exists({ employee: emp._id, month: pm }))) notes.push(`Payroll for ${pm} is not frozen yet; that month is paid by payroll, not here.`);
  // earned leave still due
  const { balanceFor } = require('../controllers/managerTimeController');
  const el = ((await balanceFor(emp, +month.slice(0, 4), lwd)).find(b => b.type === 'Earned leave') || { remaining: 0 }).remaining;
  const basicRate = Math.round(pay.rate * P.basicPctOf(s, emp) / 100);
  if (el) lines.push([`Earned leave encashment (${el} days, basic ÷ 26)`, Math.round(basicRate / 26 * el)]);
  // January's payroll pays the previous year's year-end encashment; the leaver is not in it, so it is paid here
  if (month.endsWith('-01')) {
    const ye = await LeaveYearEnd.findOne({ year: +month.slice(0, 4) - 1 }).lean(), row = ye && ye.rows.find(r => String(r.employee) === String(emp._id) && r.encash > 0);
    if (row) lines.push([`Leave encashment from the ${ye.year} close (${row.encash} days, basic ÷ 26)`, Math.round(basicRate / 26 * row.encash)]);
  }
  // approved claims not yet in a salary, and claims added to a salary the leaver is not in (HR-089: paid here)
  const claims = await Reimbursement.find({ employee: emp._id, $or: [{ status: 'Approved' }, { status: { $in: ['Added to salary', 'Paid'] }, 'payment.payrollMonth': { $gte: month }, 'payment.paidAt': null }] }, 'claimId amount').lean();
  for (const c of claims) lines.push([`Reimbursement ${c.claimId}`, Math.round(c.amount)]);
  const waiting = await Reimbursement.countDocuments({ employee: emp._id, status: { $in: ['Manager approval', 'Finance approval'] } });
  if (waiting) notes.push(`${waiting} reimbursement claim(s) still open; settle them before paying.`);
  // loans: the whole balance, once
  const loans = await Loan.find({ employee: emp._id, status: 'Active' }).lean(), bal = await P.loanBalances(loans);
  for (const l of loans) if (bal.get(String(l._id))) lines.push([`${l.type} balance (${l.loanId})`, -bal.get(String(l._id))]);
  // unreturned assets (still held, or already marked recovered in this settlement)
  const assets = await Asset.find({ $or: [{ holder: emp._id, status: 'Assigned' }, { 'recoveredInFnf.exitId': x.exitId }] }, 'tag model value status recoveredInFnf').lean();
  for (const a of assets) {
    const rec = a.recoveredInFnf && a.recoveredInFnf.exitId === x.exitId;
    lines.push([`${rec ? 'Asset recovered in the settlement' : 'Unreturned asset'} ${a.tag} (${a.model})${(rec ? a.recoveredInFnf.amount : a.value) ? '' : ': value not set in Assets'}`, -((rec ? a.recoveredInFnf.amount : a.value) || 0)]);
  }
  const gr = P.gratuityFor(s, emp, lwd, pay.rate);
  if (gr.eligible) lines.push([`Gratuity (${gr.note.replace(/\.$/, '')})`, gr.amount]);
  const total = lines.reduce((a, [, v]) => a + v, 0);
  notes.unshift('Notice-period recovery and PF, PT and TDS are not included: HR adds them to the amount, with the reason.');
  if (!gr.eligible) notes.push('Gratuity: ' + gr.note);
  const heldN = assets.filter(a => !(a.recoveredInFnf && a.recoveredInFnf.exitId === x.exitId)).length;
  notes.push(heldN ? `${heldN} unreturned asset(s) deducted at their replacement value.` : 'No company assets outstanding.');
  return { lines, total, gratuity: gr, notes, claims: claims.map(c => c.claimId), note: notes.join(' '), loans: loans.filter(l => bal.get(String(l._id))).map(l => ({ loanId: l.loanId, balance: bal.get(String(l._id)) })),
    assets: assets.map(a => ({ tag: a.tag, model: a.model, value: a.value || 0, recovered: !!(a.recoveredInFnf && a.recoveredInFnf.exitId === x.exitId) })) };
}

module.exports = { leaversFor, estimate, LEAVING };
