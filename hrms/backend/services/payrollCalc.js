/**
 * Payroll calculation (server side only; the page never calculates pay).
 *
 * Monthly gross: the latest salary revision effective on or before the month, otherwise annual CTC ÷ 12. An employee with
 * neither is EXCLUDED from the run (no ₹0 payslip) and listed with the reason.
 *
 * What is calculated, and what still needs statutory verification (returned with every run as `statutoryNotes`):
 *   - Basic / HRA / conveyance / special allowance: company structure from settings (or the employee's own structure).
 *   - Loss of pay: gross ÷ days in the month × LOP days (approved "Loss of pay" leave, days before joining, HR-entered days).
 *   - PF (employee share): rate × earned basic, basic capped at the wage ceiling. VERIFY applicability, rate and ceiling.
 *   - Professional tax: monthly slab of the office's state. VERIFY slabs; states without slabs get none (and a note).
 *   - TDS: NOT calculated. Only what HR enters for the month is deducted.
 *   - Not calculated at all: ESI, employer PF/EPS, overtime, statutory bonus, gratuity.
 *   - Reimbursements paid with this month's salary are added as a non-taxable line (not in PF/PT base).
 *   - Loan / advance EMIs: up to the remaining balance (what earlier paid payroll has not recovered).
 */
const PayrollSettings = require('../models/PayrollSettings');
const PayrollEntry = require('../models/PayrollEntry');
const Employee = require('../models/Employee');
const SalaryRevision = require('../models/SalaryRevision');
const LeaveRequest = require('../models/LeaveRequest');
const Reimbursement = require('../models/Reimbursement');
const Loan = require('../models/Loan');
const LeaveYearEnd = require('../models/LeaveYearEnd');
const SC = require('./schedule');

const DEFAULT_PT = [{ upTo: 15000, amount: 0 }, { upTo: 20000, amount: 150 }, { upTo: null, amount: 200 }];

async function getSettings() {
  let s = await PayrollSettings.findById('payroll');
  if (!s) {
    try { s = await PayrollSettings.create({ _id: 'payroll', pt: { slabs: new Map([['Telangana', DEFAULT_PT], ['Andhra Pradesh', DEFAULT_PT]]), verified: false } }); }
    catch (e) { if (e.code !== 11000) throw e; s = await PayrollSettings.findById('payroll'); }
  }
  return s;
}

function statutoryNotes(s) {
  const n = [];
  n.push(s.pf.enabled ? `PF (employee share) ${s.pf.ratePct}% of earned basic, basic capped at ₹${s.pf.wageCeiling.toLocaleString('en-IN')}.${s.pf.verified ? '' : ' Needs statutory verification.'}` : 'PF is switched off in payroll settings.');
  const states = s.pt.slabs ? [...s.pt.slabs.keys()] : [];
  n.push(`Professional tax by state slabs (${states.join(', ') || 'none set'}).${s.pt.verified ? '' : ' Needs statutory verification.'}`);
  n.push('TDS (income tax) is not calculated: only amounts HR enters for the month are deducted.');
  n.push('Not calculated: ESI, employer PF and pension, overtime, statutory bonus and gratuity.');
  return n;
}

const daysIn = month => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
const iso = d => (d ? new Date(d).toISOString().slice(0, 10) : '');
const overlap = (a1, a2, b1, b2) => { const s = a1 > b1 ? a1 : b1, e = a2 < b2 ? a2 : b2; return s > e ? 0 : Math.round((Date.parse(e) - Date.parse(s)) / 86400000) + 1; };
const ptFor = (s, state, gross) => {
  const slabs = state && s.pt.slabs && s.pt.slabs.get(state);
  if (!slabs) return null;
  const sl = slabs.find(x => x.upTo === null || gross <= x.upTo);
  return sl ? sl.amount : 0;
};

/** Monthly gross for an employee in a month, or null when there is no salary information. */
async function monthlyGross(emp, month) {
  const rev = await SalaryRevision.findOne({ employee: emp._id, effectiveMonth: { $lte: month } }).sort({ effectiveMonth: -1 }).lean();
  if (rev && rev.monthlyGross > 0) return { amount: rev.monthlyGross, source: `salary revision from ${rev.effectiveMonth}` };
  if (emp.ctc > 0) return { amount: Math.round(emp.ctc / 12), source: 'annual CTC ÷ 12' };
  return null;
}

/** EMIs already recovered by paid payroll before a month, per loan. */
async function recovered(loanIds, beforeMonth) {
  const rows = await PayrollEntry.aggregate([
    { $match: { month: { $lt: beforeMonth }, 'deductions.loan': { $in: loanIds } } },
    { $unwind: '$deductions' }, { $match: { 'deductions.loan': { $in: loanIds } } },
    { $group: { _id: '$deductions.loan', amt: { $sum: '$deductions.amount' } } },
  ]);
  return new Map(rows.map(r => [String(r._id), r.amt]));
}

/**
 * Pay for every active employee for the run's month. Returns { entries, excluded, totals, notes }.
 * Entries are plain objects in the PayrollEntry shape (not saved here).
 */
async function computeRun(run) {
  const s = await getSettings(), month = run.month, D = daysIn(month), first = `${month}-01`, last = `${month}-${String(D).padStart(2, '0')}`;
  const emps = await Employee.find({ isActive: true, dateOfJoining: { $lte: new Date(last + 'T23:59:59Z') }, $or: [{ status: { $ne: 'Exited' } }, { exitedAt: { $gte: new Date(first) } }] }).sort({ name: 1 });
  const states = await SC.officeStates();
  const ids = emps.map(e => e._id);
  const [leaves, claims, loans] = await Promise.all([
    LeaveRequest.find({ employee: { $in: ids }, type: 'Loss of pay', status: 'Approved', from: { $lte: last }, to: { $gte: first } }).lean(),
    Reimbursement.find({ employee: { $in: ids }, status: 'Paid', 'payment.payrollMonth': month }).lean(),
    Loan.find({ employee: { $in: ids }, status: 'Active', startMonth: { $lte: month } }).lean(),
  ]);
  const rec = await recovered(loans.map(l => l._id), month);
  // leave encashment from the previous year's close is paid in January
  const ye = month.endsWith('-01') ? await LeaveYearEnd.findOne({ year: +month.slice(0, 4) - 1 }).lean() : null;
  const entries = [], excluded = [];
  for (const e of emps) {
    const g = await monthlyGross(e, month);
    if (!g) { excluded.push({ employee: e._id, name: e.name, employeeId: e.employeeId, reason: 'No salary information: add the annual CTC or a salary revision' }); continue; }
    const notes = [`Monthly gross from ${g.source}.`];
    const doj = iso(e.dateOfJoining), exit = e.status === 'Exited' && e.exitedAt ? iso(e.exitedAt) : '';
    const notJoined = doj > first ? overlap(first, last, first, prevDay(doj)) : 0;
    const afterExit = exit && exit < last ? overlap(first, last, nextDay(exit), last) : 0;
    const lopLeave = leaves.filter(l => l.employee.equals(e._id)).reduce((a, l) => a + (l.halfDay ? 0.5 : overlap(first, last, l.from, l.to)), 0);
    const adj = run.adjustments.filter(a => a.employee.equals(e._id));
    const lopManual = adj.filter(a => a.type === 'Loss of pay (days)').reduce((a, x) => a + x.amount, 0);
    const lopDays = Math.min(D, notJoined + afterExit + lopLeave + lopManual);
    if (notJoined) notes.push(`${notJoined} day(s) before joining unpaid.`);
    if (afterExit) notes.push(`${afterExit} day(s) after the last working day unpaid.`);
    // structure
    const st = e.salaryStructure && e.salaryStructure.basicPct ? { basicPct: e.salaryStructure.basicPct, hraPct: e.salaryStructure.hraPct || 0, conveyance: e.salaryStructure.conv || 0 } : s.structure;
    const G = g.amount, basic = Math.round(G * st.basicPct / 100), hra = Math.round(G * st.hraPct / 100), conv = Math.max(0, Math.min(st.conveyance, G - basic - hra)), special = Math.max(0, G - basic - hra - conv);
    const earnings = [{ label: 'Basic', amount: basic, kind: 'basic' }, { label: 'HRA', amount: hra, kind: 'allowance' }, { label: 'Conveyance', amount: conv, kind: 'allowance' }, { label: 'Special allowance', amount: special, kind: 'allowance' }].filter(x => x.amount > 0);
    adj.filter(a => ['Sales incentive', 'Performance bonus', 'Spot bonus', 'Arrears'].includes(a.type)).forEach(a => earnings.push({ label: a.type + (a.note ? ` (${a.note})` : ''), amount: Math.round(a.amount), kind: 'variable' }));
    const encRow = ye && ye.rows.find(r => r.employee.equals(e._id) && r.encash > 0);
    if (encRow) { earnings.push({ label: `Leave encashment (${encRow.encash} days)`, amount: Math.round(basic / 26 * encRow.encash), kind: 'variable' }); notes.push(`Leave encashment from the ${ye.year} close: ${encRow.encash} days at basic ÷ 26.`); }
    const factor = (D - lopDays) / D;
    const lop = Math.round(G / D * lopDays);
    const variable = earnings.filter(x => x.kind === 'variable').reduce((a, x) => a + x.amount, 0);
    const grossEarned = G - lop + variable;
    const reimb = claims.filter(c => c.employee.equals(e._id)).reduce((a, c) => a + c.amount, 0);
    if (reimb) earnings.push({ label: 'Reimbursements (claims)', amount: Math.round(reimb), kind: 'reimbursement' });
    const deductions = [];
    if (lop) deductions.push({ label: `Loss of pay (${lopDays} day${lopDays === 1 ? '' : 's'})`, amount: lop, kind: 'lop' });
    if (s.pf.enabled) { const pf = Math.round(Math.min(basic * factor, s.pf.wageCeiling) * s.pf.ratePct / 100); if (pf) deductions.push({ label: 'Provident fund', amount: pf, kind: 'pf' }); }
    const state = SC.stateOf(states, e.office), pt = ptFor(s, state, grossEarned);
    if (pt === null) notes.push(`No professional tax slabs for ${state || 'this office'}; none deducted.`); else if (pt) deductions.push({ label: 'Professional tax', amount: pt, kind: 'pt' });
    const tds = adj.filter(a => a.type === 'TDS (entered by HR)').reduce((a, x) => a + x.amount, 0);
    if (tds) deductions.push({ label: 'Income tax (TDS, entered by HR)', amount: Math.round(tds), kind: 'tds' }); else notes.push('No TDS entered for this month.');
    for (const l of loans.filter(x => x.employee.equals(e._id))) {
      const bal = l.amount - (rec.get(String(l._id)) || 0);
      if (bal > 0) deductions.push({ label: `${l.type} EMI (${l.loanId})`, amount: Math.min(l.emi, bal), kind: 'loan', loan: l._id });
    }
    const totalDed = deductions.reduce((a, x) => a + x.amount, 0);
    const gross = earnings.filter(x => x.kind !== 'reimbursement').reduce((a, x) => a + x.amount, 0);
    const net = gross + Math.round(reimb) - totalDed;
    if (net < 0) notes.push('Deductions are more than the pay: reduce the EMI or other deductions before HR review.');
    entries.push({
      month, employee: e._id, employeeId: e.employeeId, name: e.name, designation: e.designation, department: e.department, office: e.office, state, dateOfJoining: doj,
      daysInMonth: D, paidDays: D - lopDays, lopDays, monthlyGross: G, earnings, deductions, gross, reimbursements: Math.round(reimb), totalDeductions: totalDed, net, notes,
    });
  }
  const sum = k => entries.reduce((a, x) => a + x.deductions.filter(d => d.kind === k).reduce((b, d) => b + d.amount, 0), 0);
  const totals = { employees: entries.length, gross: entries.reduce((a, x) => a + x.gross, 0), reimbursements: entries.reduce((a, x) => a + x.reimbursements, 0), pf: sum('pf'), pt: sum('pt'), tds: sum('tds'), lop: sum('lop'), loans: sum('loan'), net: entries.reduce((a, x) => a + x.net, 0) };
  return { entries, excluded, totals, notes: statutoryNotes(s) };
}
function prevDay(d) { return new Date(Date.parse(d + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10); }
function nextDay(d) { return new Date(Date.parse(d + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10); }

/** Finance journal (debits = credits) from entries. */
function journal(entries) {
  const sum = k => entries.reduce((a, x) => a + x.deductions.filter(d => d.kind === k).reduce((b, d) => b + d.amount, 0), 0);
  const gross = entries.reduce((a, x) => a + x.gross, 0), reimb = entries.reduce((a, x) => a + x.reimbursements, 0), net = entries.reduce((a, x) => a + x.net, 0);
  return [
    // loss of pay is a deduction line on the payslip, so the expense is gross minus LOP
    ['Salaries and wages', gross - sum('lop'), 0], ['Employee reimbursements', reimb, 0],
    ['PF payable (employee share)', 0, sum('pf')], ['Professional tax payable', 0, sum('pt')], ['TDS payable', 0, sum('tds')],
    ['Staff loans and advances (recovery)', 0, sum('loan')], ['Net salary payable', 0, net],
  ];
}

/** Remaining balance of each loan after every paid or frozen payroll. */
async function loanBalances(loans) {
  const rec = await recovered(loans.map(l => l._id), '9999-12');
  return new Map(loans.map(l => [String(l._id), Math.max(0, l.amount - (rec.get(String(l._id)) || 0))]));
}

module.exports = { getSettings, statutoryNotes, computeRun, journal, monthlyGross, loanBalances, daysIn, DEFAULT_PT };
