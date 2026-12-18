/**
 * HR-073: unit tests for the statutory and pay calculations. Run with: npm test
 * Uses Node's built-in test runner (no extra package) and no database: the models are replaced with fixed records.
 * Expected amounts are worked out by hand from the rules in models/PayrollSettings.js. They check the arithmetic, not that a
 * rate is the one in force today: that is what the `verified` flags in payroll settings are for.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const M = n => require('../models/' + n);
const SC = require('../services/schedule');
const P = require('../services/payrollCalc');

const PT = [{ upTo: 15000, amount: 0 }, { upTo: 20000, amount: 150 }, { upTo: null, amount: 200 }];
const answer = rows => { const q = { sort: () => q, lean: () => q, then: (a, b) => Promise.resolve(rows).then(a, b) }; return q; };
const allDays = (a, b) => { const out = []; for (let d = new Date(a + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= b; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10)); return out; };
const id = () => new mongoose.Types.ObjectId();

/** Runs a month for one person. `o`: gross, month, step, adj, lopLeaveDays, absent, overtime, loan, recovered, revisions, doj, state, settings. */
async function pay(o = {}) {
  const month = o.month || '2027-04', settings = new (M('PayrollSettings'))({ _id: 'payroll', pt: { slabs: new Map([['Telangana', PT]]) }, ...(o.settings || {}) });
  const e = new (M('Employee'))({ employeeId: 'BV-1001', name: 'Test', status: 'Active', office: 'Hyderabad', grade: 'E1', ctc: (o.gross ?? 30000) * 12, dateOfJoining: new Date((o.doj || '2020-01-01') + 'T00:00:00Z'), ...(o.emp || {}) });
  const revs = (o.revisions || []).slice().sort((a, b) => b.effectiveMonth.localeCompare(a.effectiveMonth)), loan = o.loan && { _id: id(), employee: e._id, ...o.loan };
  M('PayrollSettings').findById = async () => settings;
  M('Employee').find = () => answer([e]);
  M('SalaryRevision').findOne = f => answer(revs.find(r => r.effectiveMonth <= f.effectiveMonth.$lte) || null);
  M('SalaryRevision').find = f => answer(revs.filter(r => r.effectiveMonth <= f.effectiveMonth.$lte)); // HR-080: every revision up to the month
  M('LeaveRequest').find = f => answer(f.type === 'Loss of pay' && o.lopLeaveDays ? [{ employee: e._id, from: month + '-05', to: month + '-07' }] : []);
  M('Reimbursement').find = () => answer(o.claim ? [{ employee: e._id, amount: o.claim }] : []);
  M('Loan').find = () => answer(loan ? [loan] : []);
  M('PayrollEntry').aggregate = async () => (loan && o.recovered ? [{ _id: loan._id, amt: o.recovered }] : []);
  M('LeaveYearEnd').findOne = () => answer(null);
  M('Attendance').find = () => answer((o.absent || []).map(([date, status]) => ({ employee: e._id, date, status })));
  M('AttendanceCorrection').find = () => answer([]);
  M('Overtime').find = () => answer(o.overtime ? [{ employee: e._id, hours: o.overtime }] : []);
  M('EmployeeExit').find = f => answer(o.exitLwd && o.exitLwd <= f.lastWorkingDay.$lte ? [{ employee: e._id, exitId: 'EX1', lastWorkingDay: o.exitLwd }] : []); // HR-087
  SC.officeStates = async () => new Map(); SC.stateOf = () => (o.state === undefined ? 'Telangana' : o.state);
  SC.leaveDays = async () => o.lopLeaveDays || 0;
  SC.workingDates = async (x, a, b) => allDays(a, b).filter(d => new Date(d + 'T00:00:00Z').getUTCDay() !== 0); // Sundays off
  const run = await P.computeRun({ month, step: o.step ?? 1, adjustments: (o.adj || []).map(([type, amount]) => ({ employee: e._id, type, amount })), holds: [] });
  const x = run.entries[0], d = k => (x ? x.deductions.filter(i => i.kind === k).reduce((a, i) => a + i.amount, 0) : undefined), n = l => (x.earnings.find(i => i.label.startsWith(l)) || { amount: 0 }).amount;
  return { run, x, d, n };
}

test('salary split, PF, professional tax and net for a plain month', async () => {
  const { x, d, n } = await pay({ gross: 30000 });
  assert.deepEqual([n('Basic'), n('HRA'), n('Conveyance'), n('Special')], [12000, 6000, 1600, 10400]);
  assert.equal(d('pf'), 1440); assert.equal(d('pt'), 200); assert.equal(d('esi'), 0); assert.equal(x.net, 28360);
});
test('PF is 12% of basic, with basic capped at the wage ceiling', async () => {
  assert.equal((await pay({ gross: 37500 })).d('pf'), 1800); // basic exactly 15,000
  assert.equal((await pay({ gross: 90000 })).d('pf'), 1800); // basic 36,000, capped
  assert.equal((await pay({ gross: 30000, settings: { pf: { enabled: false } } })).d('pf'), 0);
});
test('loss of pay: days in the month, 26 days and working days; PF follows the earned basic', async () => {
  const a = await pay({ gross: 30000, adj: [['Loss of pay (days)', 3]] });
  assert.equal(a.d('lop'), 3000); assert.equal(a.d('pf'), 1296); assert.equal(a.x.net, 25504); assert.equal(a.x.paidDays, 27);
  assert.equal((await pay({ gross: 30000, adj: [['Loss of pay (days)', 3]], settings: { lopBasis: '26 days' } })).d('lop'), 3462);
  assert.equal((await pay({ gross: 31000, month: '2027-03', adj: [['Loss of pay (days)', 3]], settings: { lopBasis: 'Working days' } })).d('lop'), 3444); // 27 working days
  assert.equal((await pay({ gross: 28000, month: '2027-02', adj: [['Loss of pay (days)', 1]] })).d('lop'), 1000);
  assert.equal((await pay({ gross: 30000, lopLeaveDays: 2 })).d('lop'), 2000);
});
test('a whole month of loss of pay leaves no pay and no PF, ESI or professional tax', async () => {
  const { x, d } = await pay({ gross: 18000, adj: [['Loss of pay (days)', 45]] });
  assert.equal(x.net, 0); assert.equal(d('pf'), 0); assert.equal(d('esi'), 0); assert.equal(d('pt'), 0);
});
test('absences cost pay only after attendance is locked; half days are half; weekly offs are not counted', async () => {
  const absent = [['2027-04-06', 'Absent'], ['2027-04-07', 'Half day'], ['2027-04-04', 'Absent']]; // the 4th is a Sunday
  assert.equal((await pay({ gross: 30000, absent, step: 0 })).d('lop'), 0);
  assert.equal((await pay({ gross: 30000, absent, step: 1 })).d('lop'), 1500);
});
test('joining in the middle of the month pays from the joining day', async () => {
  const { x, d } = await pay({ gross: 30000, doj: '2027-04-16' }); assert.equal(d('lop'), 15000); assert.equal(x.paidDays, 15);
});
test('ESI: shares, rounding up, the ceiling and the low-wage exemption', async () => {
  const a = await pay({ gross: 20000 }); assert.equal(a.d('esi'), 150); assert.equal(a.x.employer.esi, 650); assert.equal(a.x.net, 18740);
  assert.equal((await pay({ gross: 20001 })).d('esi'), 151);
  assert.equal((await pay({ gross: 21000 })).d('esi'), 158); // 157.50, at the ceiling: covered
  assert.equal((await pay({ gross: 21001 })).d('esi'), 0);
  const low = await pay({ gross: 5000 }); assert.equal(low.d('esi'), 0); assert.equal(low.x.employer.esi, 163);
});
test('ESI cover lasts to the end of the contribution period after a raise, and stops in the next one', async () => {
  const revisions = [{ effectiveMonth: '2027-01', monthlyGross: 20000 }, { effectiveMonth: '2027-06', monthlyGross: 25000 }];
  assert.equal((await pay({ month: '2027-07', revisions })).d('esi'), 188);
  assert.equal((await pay({ month: '2027-10', revisions })).d('esi'), 0);
});
test('ESI contribution periods: April to September, October to March', () => {
  assert.deepEqual(['2027-03', '2027-04', '2027-09', '2027-10', '2028-01'].map(P.esiPeriodStart), ['2026-10', '2027-04', '2027-04', '2027-10', '2027-10']);
});
test('professional tax slabs at their edges, and a state without slabs', async () => {
  const pt = async gross => (await pay({ gross })).d('pt');
  assert.deepEqual([await pt(15000), await pt(15001), await pt(20000), await pt(20001)], [0, 150, 150, 200]);
  const k = await pay({ gross: 30000, state: 'Kerala' }); assert.equal(k.d('pt'), 0); assert.ok(k.x.notes.some(n => /No professional tax: no professional tax slabs for Kerala/.test(n))); assert.equal(k.x.ptMissing, 'no professional tax slabs for Kerala'); // HR-092: flagged for HR review
});
test('overtime: gross or basic hourly rate × 2, and excluded grades', async () => {
  assert.equal((await pay({ gross: 31200, overtime: 10 })).n('Overtime'), 3000); // 31,200 ÷ 26 ÷ 8 = 150 an hour
  assert.equal((await pay({ gross: 31200, overtime: 10, settings: { overtime: { base: 'Basic' } } })).n('Overtime'), 1200);
  assert.equal((await pay({ gross: 31200, overtime: 10, settings: { overtime: { excludeGrades: ['E1'] } } })).n('Overtime'), 0);
});
test('a raise in the middle of the month is paid by calendar days', async () => {
  const revisions = [{ effectiveMonth: '2027-01', monthlyGross: 50000 }, { effectiveMonth: '2027-04', effectiveDate: '2027-04-16', monthlyGross: 59300 }];
  assert.equal((await pay({ revisions })).x.monthlyGross, 54650);
  assert.equal((await pay({ month: '2027-03', revisions })).x.monthlyGross, 50000); assert.equal((await pay({ month: '2027-05', revisions })).x.monthlyGross, 59300);
  const g = { amount: 45000, prorated: true, old: 30000, oldDays: 15, rate: 60000 };
  assert.deepEqual([P.upTo(g, '2027-04', 10), P.upTo(g, '2027-04', 20)], [{ salary: 10000, rate: 30000 }, { salary: 25000, rate: 60000 }]);
});
test('loans stop at the remaining balance; TDS is only what HR enters; claims are paid but not taxed', async () => {
  const a = await pay({ gross: 30000, loan: { loanId: 'L1', type: 'Advance', amount: 10000, emi: 1000 }, recovered: 9500, adj: [['TDS (entered by HR)', 700]], claim: 1234 });
  assert.equal(a.d('loan'), 500); assert.equal(a.d('tds'), 700); assert.equal(a.d('pt'), 200); assert.equal(a.x.net, 30000 + 1234 - 1440 - 200 - 500 - 700);
  assert.equal((await pay({ gross: 30000, loan: { loanId: 'L1', type: 'Advance', amount: 10000, emi: 1000 }, recovered: 10000 })).d('loan'), 0);
});
test('the finance journal balances', async () => {
  const { run } = await pay({ gross: 20000, adj: [['Loss of pay (days)', 1.5], ['TDS (entered by HR)', 250]], claim: 900, overtime: 3, loan: { loanId: 'L1', type: 'Loan', amount: 5000, emi: 500 } });
  const j = P.journal(run.entries); assert.equal(j.reduce((a, r) => a + r[1], 0), j.reduce((a, r) => a + r[2], 0));
});
test('someone without a salary is left out with a reason, never paid ₹0', async () => {
  const { run } = await pay({ gross: 0 }); assert.equal(run.entries.length, 0); assert.match(run.excluded[0].reason, /No salary information/);
});
test('gratuity: 15/26 of basic a year, over six months counts as a year, five-year minimum and the cap', () => {
  const s = { structure: { basicPct: 40 }, gratuity: { enabled: true, minYears: 5, daysPerYear: 15, divisor: 26, cap: 2000000 } }, g = (doj, last, gross = 65000, set = s) => P.gratuityFor(set, { dateOfJoining: new Date(doj) }, last, gross);
  const a = g('2019-03-10', '2027-01-20'); assert.equal(a.counted, 8); assert.equal(a.amount, 120000); // basic 26,000 × 15/26 × 8
  assert.equal(g('2021-08-15', '2027-01-20').counted, 5);
  const no = g('2022-02-01', '2027-01-20'); assert.equal(no.eligible, false); assert.equal(no.amount, 0);
  assert.equal(g('2022-01-20', '2027-01-19').eligible, true); // exactly five years
  assert.equal(g('1990-01-01', '2027-01-20', 5000000).amount, 2000000);
  assert.equal(g('2010-01-01', '2027-01-20', 65000, { ...s, gratuity: { ...s.gratuity, enabled: false } }).amount, 0);
});

// HR-087 (decided 16 Dec 2026): from the month of the last working day the leaver is paid in the full and final settlement
test('a leaver is left out of the payroll of the last working day\'s month (paid in the F&F), not of the month before', async () => {
  const last = await pay({ gross: 30000, exitLwd: '2027-04-10' });
  assert.equal(last.x, undefined); assert.match(last.run.excluded[0].reason, /Last working day 2027-04-10: paid in the full and final settlement \(EX1\)/);
  const before = await pay({ gross: 30000, exitLwd: '2027-05-10' });
  assert.equal(before.x.net, 28360);
});

// HR-092 (decided 16 Dec 2026): a recorded exception means no PT and no flag
test('a professional tax exception with a reason: no PT, noted, not flagged for HR review', async () => {
  const k = await pay({ gross: 30000, state: 'Kerala', emp: { ptExempt: { reason: 'Exempt by law', by: 'HR' } } });
  assert.equal(k.d('pt'), 0); assert.equal(k.x.ptMissing, undefined); assert.ok(k.x.notes.some(n => /exception recorded by HR \(Exempt by law\)/.test(n)));
});
