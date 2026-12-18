/**
 * HR-085: monthly TDS projection and the year's salary / tax statement (Form 16 Part B; Form 130 from tax year 2026-27).
 *
 * Decided 16 Dec 2026 (Hitisha): monthly TDS = (yearly tax − TDS already deducted, incl. a previous employer's) ÷ months left
 * (this month included). Yearly income = salary already paid in the year (frozen payslips) + the months still to come at the
 * current gross. A month before this one with no payslip (e.g. before this system started) is projected at the current gross
 * and named in the notes. Payroll only SUGGESTS the figure; HR accepts it (an ordinary "TDS (entered by HR)" adjustment).
 * Works only with a year's rules once they are CA-confirmed (HR-084) and Admin has switched payroll TDS on.
 */
const PayrollRun = require('../models/PayrollRun');
const PayrollEntry = require('../models/PayrollEntry');
const R = require('./taxRules');
const P = require('./payrollCalc');

const monthsOf = fy => { const y = +fy.slice(0, 4); return Array.from({ length: 12 }, (_, i) => { const m = (i + 3) % 12 + 1, yy = i < 9 ? y : y + 1; return `${yy}-${String(m).padStart(2, '0')}`; }); };
const sumKind = (e, list, kind) => (e[list] || []).filter(x => x.kind === kind).reduce((a, x) => a + x.amount, 0);
const earnLabel = (e, label) => (e.earnings || []).filter(x => x.label === label).reduce((a, x) => a + x.amount, 0);

/** This month's pay split (gross, basic, HRA, PT) for an employee, or null without salary information. */
async function monthlyPay(emp, month) {
  const g = await P.monthlyGross(emp, month); if (!g) return null;
  const s = await P.getSettings(), own = !!(emp.salaryStructure && emp.salaryStructure.basicPct), st = own ? emp.salaryStructure : s.structure;
  const G = g.amount, basic = Math.round(G * st.basicPct / 100), hra = Math.round((own ? basic : G) * (st.hraPct || 0) / 100);
  const SC = require('./schedule'), state = SC.stateOf(await SC.officeStates(), emp.office), slabs = state && s.pt.slabs && s.pt.slabs.get(state);
  return { gross: G, basic, hra, pt: slabs ? ((slabs.find(x => x.upTo === null || G <= x.upTo) || {}).amount || 0) : 0 };
}

/** The frozen payslips (step ≥ 3) of the employee in these months, by month. */
async function payslips(emp, months) {
  const runs = await PayrollRun.find({ month: { $in: months }, step: { $gte: 3 } }, '_id month').lean();
  const es = await PayrollEntry.find({ employee: emp._id, run: { $in: runs.map(r => r._id) } }).lean();
  return new Map(es.map(e => [e.month, e]));
}
// proofs of a lean TaxDeclaration (a plain object, or a Map on a document) as { key: { status } }
const proofsOf = d => { const p = (d && d.proofs) || {}; return Object.fromEntries((p instanceof Map ? [...p] : Object.entries(p)).map(([k, v]) => [k, { status: v && v.status }])); };
const earned = e => { const f = e.daysInMonth ? e.paidDays / e.daysInMonth : 1; return { gross: e.gross - sumKind(e, 'deductions', 'lop'), basic: Math.round(earnLabel(e, 'Basic') * f), hra: Math.round(earnLabel(e, 'HRA') * f), pt: sumKind(e, 'deductions', 'pt'), tds: sumKind(e, 'deductions', 'tds') }; };

/**
 * Projection for `month` (in the year of `y`). d: the employee's TaxDeclaration (lean) or null; basis "final" once the proof window
 * has closed (only verified proofs count), otherwise "declared".
 */
async function project(y, emp, d, month, today) {
  const decl = (d && d.declarations) || {}, proofs = proofsOf(d);
  const months = monthsOf(y.fy), idx = months.indexOf(month); if (idx < 0) throw new Error(`${month} is not in ${y.fy}`);
  const doj = emp.dateOfJoining ? new Date(emp.dateOfJoining).toISOString().slice(0, 7) : '0000-00', cur = await monthlyPay(emp, month);
  if (!cur) return { noSalary: true };
  const slips = await payslips(emp, months.slice(0, idx)), notes = [];
  const pay = { gross: 0, basic: 0, hra: 0, pt: 0, city: emp.office || '' }; let tdsSoFar = 0; const missing = [];
  for (const m of months.slice(0, idx)) {
    if (m < doj) continue;
    const e = slips.get(m);
    if (e) { const x = earned(e); pay.gross += x.gross; pay.basic += x.basic; pay.hra += x.hra; pay.pt += x.pt; tdsSoFar += x.tds; }
    else { missing.push(m); pay.gross += cur.gross; pay.basic += cur.basic; pay.hra += cur.hra; pay.pt += cur.pt; }
  }
  const left = months.slice(idx).filter(m => m >= doj);
  for (let i = 0; i < left.length; i++) { pay.gross += cur.gross; pay.basic += cur.basic; pay.hra += cur.hra; pay.pt += cur.pt; }
  if (missing.length) notes.push(`No payroll record for ${missing.join(', ')}: projected at the current monthly gross of ₹${cur.gross.toLocaleString('en-IN')}.`);
  const proofClosed = !!(y.window && y.window.proofClosesOn && y.window.proofClosesOn < today);
  const basis = proofClosed ? 'final' : 'declared', useDecl = proofClosed ? R.provenOnly(y.rules, decl, proofs) : decl;
  const regime = (d && d.regime) || y.rules.defaultRegime;
  const t = R.taxFor(y.rules, regime, pay, { dob: emp.personal && emp.personal.dob }, useDecl);
  const due = Math.max(0, t.tax - tdsSoFar - t.previousEmployerTds), suggested = left.length ? Math.round(due / left.length) : 0;
  return { month, regime, basis, projectedGross: Math.round(pay.gross), taxable: t.taxable, tax: t.tax, tdsSoFar, previousEmployerTds: t.previousEmployerTds, monthsLeft: left.length, suggested, notes, lines: t.lines };
}

/** The year's statement from the frozen payslips only (after the year ends): Form 16 Part B / Form 130 figures. */
async function statement(y, emp, d) {
  const decl = (d && d.declarations) || {}, proofs = proofsOf(d);
  const months = monthsOf(y.fy), slips = await payslips(emp, months);
  const pay = { gross: 0, basic: 0, hra: 0, pt: 0, city: emp.office || '' }; let tds = 0; const perMonth = [];
  for (const m of months) { const e = slips.get(m); if (!e) continue; const x = earned(e); pay.gross += x.gross; pay.basic += x.basic; pay.hra += x.hra; pay.pt += x.pt; tds += x.tds; perMonth.push({ month: m, gross: x.gross, tds: x.tds }); }
  const regime = (d && d.regime) || y.rules.defaultRegime, proven = R.provenOnly(y.rules, decl, proofs);
  const t = R.taxFor(y.rules, regime, pay, { dob: emp.personal && emp.personal.dob }, proven);
  return { fy: y.fy, act: y.act, regime, pay, tdsByEmployer: tds, previousEmployerTds: t.previousEmployerTds, tax: t, balance: t.tax - tds - t.previousEmployerTds, perMonth };
}

module.exports = { monthsOf, project, statement, monthlyPay };
