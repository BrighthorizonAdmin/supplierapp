/**
 * Payroll, payslips, loans and payroll settings.
 *
 *   HR     start a month, lock attendance, add incentives/bonus/LOP/TDS, complete HR review, loans, payslips, register
 *   ADMIN  everything HR can do, plus Finance approval, marking salaries paid, the bank file and payroll settings
 *   Everyone (incl. MANAGER, EMPLOYEE)  their own payslips once salaries for the month are marked paid
 *
 * Pay is calculated only here (services/payrollCalc.js). At "Complete HR review" every employee's figures are frozen into
 * payroll_entries; later steps and later salary changes never alter them.
 */
const PayrollRun = require('../models/PayrollRun');
const PayrollEntry = require('../models/PayrollEntry');
const PayrollSettings = require('../models/PayrollSettings');
const Employee = require('../models/Employee');
const Loan = require('../models/Loan');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const inbox = require('../services/inbox');
const P = require('../services/payrollCalc');
const { isHR, selfEmployee } = require('../services/employeeAccess');
const { withTransaction } = require('../services/txn');
const { decrypt } = require('../utils/fieldCrypto');
const { STATES } = require('../config/schedule');
const { ADJ_TYPES } = PayrollRun;

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const STEPS = [['Lock attendance', 'Attendance locked'], ['Confirm incentives and bonuses', 'Incentives and bonuses confirmed'], ['Complete HR review', 'HR review done'], ['Approve as Finance', 'Finance approved'], ['Mark salaries paid', 'Salaries paid']];
const MONTH_RX = /^\d{4}-(0[1-9]|1[0-2])$/;
const thisMonth = () => T.today().slice(0, 7);
const addMonth = (m, n) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const inr = n => '₹' + Math.round(Number(n)).toLocaleString('en-IN');
const csv = rows => rows.map(r => r.map(v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n') + '\r\n';
const sendCsv = (res, name, rows) => { res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'X-Content-Type-Options': 'nosniff' }); res.send('﻿' + csv(rows)); };

const entryOut = e => ({
  employeeId: e.employeeId, name: e.name, designation: e.designation, department: e.department, office: e.office, state: e.state,
  daysInMonth: e.daysInMonth, paidDays: e.paidDays, lopDays: e.lopDays, monthlyGross: e.monthlyGross,
  earnings: e.earnings.map(x => ({ label: x.label, amount: x.amount, kind: x.kind })), deductions: e.deductions.map(x => ({ label: x.label, amount: x.amount, kind: x.kind })),
  gross: e.gross, reimbursements: e.reimbursements, totalDeductions: e.totalDeductions, net: e.net, notes: e.notes || [],
});

async function loadRun(req, res) {
  const m = String(req.params.month || '');
  const r = MONTH_RX.test(m) ? await PayrollRun.findOne({ month: m }) : null;
  if (!r) { T.fail(res, 404, 'No payroll for that month'); return null; }
  return r;
}

/** The run with its figures: calculated live until HR review, then the frozen entries. */
async function runDetail(r, req) {
  let entries, excluded, totals, notes;
  const settings = await P.getSettings();
  if (r.step >= 3) {
    entries = await PayrollEntry.find({ run: r._id }).sort({ name: 1 }).lean();
    excluded = r.excluded || []; totals = r.totals; notes = P.statutoryNotes(settings);
  } else ({ entries, excluded, totals, notes } = await P.computeRun(r));
  const dir = await T.directory(r.adjustments.map(a => a.employee));
  const admin = req.role === 'ADMIN';
  const next = r.step < 5 ? { step: r.step, label: STEPS[r.step][0], allowed: r.step < 3 || admin, waitingFor: r.step >= 3 && !admin ? 'Admin (Finance)' : '' } : null;
  return {
    month: r.month, step: r.step, status: r.step >= 5 ? 'Paid' : r.step >= 3 ? 'Frozen' : 'Open', frozen: r.step >= 3, canAdjust: r.step <= 2, paidOn: r.paidOn || '',
    steps: STEPS.map(([todo, done], i) => ({ step: i, todo, done, completed: i < r.step, ...(r.steps.find(x => x.step === i) ? { by: r.steps.find(x => x.step === i).by, at: r.steps.find(x => x.step === i).at } : {}) })),
    next, adjustments: r.adjustments.map(a => ({ id: String(a._id), ...T.person(dir.get(String(a.employee))), type: a.type, amount: a.amount, note: a.note || '', by: a.by })),
    entries: entries.map(entryOut), excluded: (excluded || []).map(x => ({ name: x.name, employeeId: x.employeeId, reason: x.reason })), totals, journal: P.journal(entries), statutoryNotes: notes,
    settingsVerified: { pf: settings.pf.verified, pt: settings.pt.verified },
  };
}

/* ───────────── runs ───────────── */

/** GET /api/payroll/runs (HR, Admin) – every month, newest first, with totals */
exports.listRuns = async (req, res) => {
  const runs = await PayrollRun.find().sort({ month: -1 }).lean();
  const items = [];
  for (const r of runs) {
    const totals = r.step >= 3 ? r.totals : (await P.computeRun(await PayrollRun.findById(r._id))).totals;
    items.push({ month: r.month, step: r.step, status: r.step >= 5 ? 'Paid' : r.step >= 3 ? 'Frozen' : 'Open', paidOn: r.paidOn || '', totals });
  }
  ok(res, { items, nextMonth: runs.length ? addMonth(runs[0].month, 1) : thisMonth() });
};

/** POST /api/payroll/runs (HR, Admin) { month } – one open month at a time, never before the last one */
exports.startRun = async (req, res) => {
  const month = String((req.body || {}).month || '');
  if (!MONTH_RX.test(month)) return T.bad(res, [['month', 'Month must look like 2026-12']]);
  if (month > addMonth(thisMonth(), 1)) return T.bad(res, [['month', 'Payroll can start at most one month ahead']]);
  const open = await PayrollRun.findOne({ step: { $lt: 5 } }, 'month').lean();
  if (open) return T.fail(res, 409, `Finish the ${open.month} payroll first.`);
  const latest = await PayrollRun.findOne({}, 'month').sort({ month: -1 }).lean();
  if (latest && month <= latest.month) return T.fail(res, 409, latest.month === month ? `${month} payroll already exists.` : `Payroll for ${latest.month} is done; the next month is ${addMonth(latest.month, 1)}.`);
  const by = await S.actorName(req);
  try { await PayrollRun.create({ month, startedBy: by }); } catch (e) { if (e.code === 11000) return T.fail(res, 409, `${month} payroll already exists.`); throw e; }
  await S.audit(req, 'Payroll', `Started ${month} payroll`, 'PAY-' + month);
  const r = await PayrollRun.findOne({ month });
  const d = await runDetail(r, req);
  ok(res, { message: `${month} payroll started: ${d.entries.length} employees${d.excluded.length ? `, ${d.excluded.length} left out without salary information` : ''}.`, item: d }, 201);
};

/** GET /api/payroll/runs/:month (HR, Admin) */
exports.getRun = async (req, res) => { const r = await loadRun(req, res); if (!r) return; ok(res, { item: await runDetail(r, req) }); };

/** POST /api/payroll/runs/:month/adjustments (HR, Admin) { employeeId, type, amount, note } – until HR review */
exports.addAdjustment = async (req, res) => {
  const r = await loadRun(req, res); if (!r) return;
  if (r.step > 2) return T.fail(res, 409, 'This payroll is frozen after HR review.');
  const b = req.body || {}, amount = Number(b.amount), errs = [];
  if (!ADJ_TYPES.includes(b.type)) errs.push(['type', 'Choose a type']);
  const lop = b.type === 'Loss of pay (days)';
  if (lop ? !(amount >= 0.5 && amount <= 31 && amount * 2 === Math.round(amount * 2)) : !(amount >= 1 && amount <= 1000000)) errs.push(['amount', lop ? 'Loss of pay: 0.5 to 31 days, in half days' : 'Amount: ₹1 to ₹10,00,000']);
  if (errs.length) return T.bad(res, errs);
  const emp = await S.findEmployee(req, res, b.employeeId); if (!emp) return;
  if (!(await P.monthlyGross(emp, r.month))) return T.fail(res, 409, `${emp.name} has no salary information, so is not in this payroll.`);
  const by = await S.actorName(req);
  const done = await PayrollRun.findOneAndUpdate({ _id: r._id, step: { $lte: 2 } }, { $push: { adjustments: { employee: emp._id, type: b.type, amount: lop ? amount : Math.round(amount), note: T.clean(b.note, 200), by } } }, { new: true });
  if (!done) return T.fail(res, 409, 'This payroll was frozen just now.');
  await S.audit(req, 'Payroll', `${r.month}: ${b.type.toLowerCase()} for ${emp.name} · ${lop ? amount + ' day(s)' : inr(amount)}`, 'PAY-' + r.month);
  ok(res, { message: 'Added to payroll' }, 201);
};

/** DELETE /api/payroll/runs/:month/adjustments/:adjId (HR, Admin) – until HR review */
exports.removeAdjustment = async (req, res) => {
  const r = await loadRun(req, res); if (!r) return;
  if (r.step > 2) return T.fail(res, 409, 'This payroll is frozen after HR review.');
  const a = r.adjustments.id(String(req.params.adjId || ''));
  if (!a) return T.fail(res, 404, 'Not found');
  await PayrollRun.updateOne({ _id: r._id, step: { $lte: 2 } }, { $pull: { adjustments: { _id: a._id } } });
  await S.audit(req, 'Payroll', `${r.month}: removed ${a.type.toLowerCase()}`, 'PAY-' + r.month);
  ok(res, { message: 'Removed' });
};

/**
 * POST /api/payroll/runs/:month/advance { from } – moves the run one step. `from` must be the current step, so a double
 * click or a stale screen never processes a step twice. Steps 4 and 5 (Finance approval, paid) are Admin only.
 */
exports.advance = async (req, res) => {
  const r = await loadRun(req, res); if (!r) return;
  const from = Number((req.body || {}).from);
  if (from !== r.step) return T.fail(res, 409, `${r.month} payroll has already moved on. Refresh to see it.`);
  if (r.step >= 5) return T.fail(res, 409, `${r.month} salaries are already paid.`);
  if (r.step >= 3 && req.role !== 'ADMIN') return T.fail(res, 403, 'Finance approval and payment are done by Admin.');
  const by = await S.actorName(req), stepLog = { step: r.step, label: STEPS[r.step][1], by, byId: req.user._id, at: new Date() };
  if (r.step === 2) {
    // HR review: freeze every employee's figures
    const { entries, excluded, totals } = await P.computeRun(r);
    if (!entries.length) return T.fail(res, 409, `Nobody can be paid: ${excluded.length} employee(s) have no salary information. Add their CTC or a salary revision first.`);
    const neg = entries.filter(e => e.net < 0);
    if (neg.length) return T.fail(res, 409, `Deductions are more than the pay for ${neg.map(e => e.name).join(', ')}. Fix them before completing HR review.`);
    const done = await withTransaction(async session => {
      const opt = session ? { session } : {};
      const claimed = await PayrollRun.findOneAndUpdate({ _id: r._id, step: 2 }, { $set: { step: 3, totals, excluded }, $push: { steps: stepLog } }, { new: true, ...opt });
      if (!claimed) return false;
      for (const e of entries) await PayrollEntry.updateOne({ run: r._id, employee: e.employee }, { $setOnInsert: { run: r._id, ...e } }, { upsert: true, ...opt });
      return true;
    });
    if (!done) return T.fail(res, 409, `${r.month} payroll has already moved on.`);
    await S.audit(req, 'Payroll', `${r.month}: HR review done; ${entries.length} payslips frozen (net ${inr(totals.net)})`, 'PAY-' + r.month);
    await inbox.toRoles(['ADMIN'], { icon: 'wallet', text: `${r.month} payroll is waiting for Finance approval`, link: 'hr-payroll' }, { except: req.user._id });
    return ok(res, { message: `HR review done: ${entries.length} employees, net ${inr(totals.net)}. Waiting for Finance (Admin) approval.` });
  }
  const set = { step: r.step + 1 };
  if (r.step === 4) set.paidOn = T.today();
  const done = await PayrollRun.findOneAndUpdate({ _id: r._id, step: r.step }, { $set: set, $push: { steps: stepLog } }, { new: true });
  if (!done) return T.fail(res, 409, `${r.month} payroll has already moved on.`);
  if (r.step === 4) {
    // loans recovered in full are closed
    const loans = await Loan.find({ status: 'Active' }).lean(), bal = await P.loanBalances(loans);
    const closed = loans.filter(l => bal.get(String(l._id)) === 0).map(l => l._id);
    if (closed.length) await Loan.updateMany({ _id: { $in: closed } }, { $set: { status: 'Closed' } });
  }
  await S.audit(req, 'Payroll', `${r.month}: ${STEPS[r.step][1].toLowerCase()}`, 'PAY-' + r.month);
  if (r.step === 4) await inbox.toEmployees(await PayrollEntry.distinct('employee', { run: r._id }), { icon: 'wallet', text: `Your payslip for ${r.month} is ready`, link: 'hr-me' });
  ok(res, { message: `${r.month}: ${STEPS[r.step][1].toLowerCase()}${r.step === 4 ? '. Payslips are released to employees.' : ''}` });
};

/** GET /api/payroll/runs/:month/bank-file (Admin, after Finance approval) – CSV with full account numbers */
exports.bankFile = async (req, res) => {
  const r = await loadRun(req, res); if (!r) return;
  if (r.step < 4) return T.fail(res, 409, 'The bank file is available after Finance approval.');
  const entries = await PayrollEntry.find({ run: r._id }).sort({ name: 1 }).lean();
  const emps = new Map((await Employee.find({ _id: { $in: entries.map(e => e.employee) } }, 'bank').lean()).map(e => [String(e._id), e.bank || {}]));
  const rows = entries.map(e => { const b = emps.get(String(e.employee)) || {}; const acc = b.accountNumber ? decrypt(b.accountNumber) : ''; return [e.employeeId, e.name, b.accountHolder || e.name, acc || 'MISSING', b.ifsc || 'MISSING', b.bankName || '', e.net]; });
  const missing = rows.filter(x => x[3] === 'MISSING' || x[4] === 'MISSING').length;
  await S.audit(req, 'Payroll', `${r.month}: downloaded the bank file (${rows.length} rows${missing ? `, ${missing} without bank details` : ''})`, 'PAY-' + r.month);
  sendCsv(res, `bank-transfer-${r.month}.csv`, [['Employee ID', 'Name', 'Account holder', 'Account number', 'IFSC', 'Bank', 'Net pay (INR)'], ...rows]);
};

/** GET /api/payroll/runs/:month/register (HR, Admin) – CSV of every employee's figures */
exports.register = async (req, res) => {
  const r = await loadRun(req, res); if (!r) return;
  const d = await runDetail(r, req), k = (e, kind) => e.deductions.filter(x => x.kind === kind).reduce((a, x) => a + x.amount, 0);
  await S.audit(req, 'Payroll', `${r.month}: downloaded the payroll register`, 'PAY-' + r.month);
  sendCsv(res, `payroll-register-${r.month}${d.frozen ? '' : '-draft'}.csv`, [['Employee ID', 'Name', 'Department', 'Paid days', 'LOP days', 'Gross', 'Reimbursements', 'PF', 'PT', 'TDS', 'LOP', 'Loan EMI', 'Net'],
    ...d.entries.map(e => [e.employeeId, e.name, e.department, e.paidDays, e.lopDays, e.gross, e.reimbursements, k(e, 'pf'), k(e, 'pt'), k(e, 'tds'), k(e, 'lop'), k(e, 'loan'), e.net])]);
};

/* ───────────── payslips ───────────── */

const mask = v => { const s = v ? decrypt(v) || '' : ''; return s ? '•••• ' + s.slice(-4) : ''; };

/** GET /api/payroll/payslips/mine – months whose salaries are paid (everyone) */
exports.myPayslips = async (req, res) => {
  const me = await selfEmployee(req);
  if (!me) return ok(res, { items: [] });
  const paid = await PayrollRun.find({ step: 5 }, '_id month paidOn').lean();
  const entries = await PayrollEntry.find({ employee: me._id, run: { $in: paid.map(p => p._id) } }, 'month net gross').sort({ month: -1 }).lean();
  ok(res, { employeeId: me.employeeId, items: entries.map(e => ({ month: e.month, net: e.net, gross: e.gross, paidOn: (paid.find(p => p.month === e.month) || {}).paidOn })) });
};

/** GET /api/payroll/payslips/:month/:employeeId – HR/Admin any (draft before HR review); everyone else their own, once paid */
exports.payslip = async (req, res) => {
  const month = String(req.params.month || ''), r = MONTH_RX.test(month) ? await PayrollRun.findOne({ month }) : null;
  const emp = await S.findEmployee(req, res, req.params.employeeId); if (!emp) return;
  const hr = isHR(req), me = await selfEmployee(req), own = me && me._id.equals(emp._id);
  // someone who may not see it gets the same answer as for a payslip that does not exist
  if (!r || (!hr && (!own || r.step < 5))) return T.fail(res, 404, 'No payslip for that month');
  let e = await PayrollEntry.findOne({ run: r._id, employee: emp._id }).lean(), draft = false;
  if (!e && hr && r.step < 3) { e = (await P.computeRun(r)).entries.find(x => x.employee.equals(emp._id)); draft = true; }
  if (!e) return T.fail(res, 404, `${emp.name} is not in the ${month} payroll.`);
  if (hr && !own) await S.audit(req, 'Payroll', `Opened the ${month} payslip of ${emp.name}`, emp.employeeId);
  ok(res, {
    item: { ...entryOut(e), month, paidOn: r.paidOn || '', status: r.step >= 5 ? 'Paid' : draft ? 'Draft' : 'Not yet released',
      bank: emp.bank ? { bankName: emp.bank.bankName || '', account: mask(emp.bank.accountNumber), uan: mask(emp.bank.uan) } : null, pan: mask(emp.personal && emp.personal.pan) },
  });
};

/* ───────────── loans ───────────── */

async function loansOut(rows) {
  const dir = await T.directory(rows.map(l => l.employee)), bal = await P.loanBalances(rows);
  return rows.map(l => ({ id: l.loanId, ...T.person(dir.get(String(l.employee))), type: l.type, amount: l.amount, emi: l.emi, startMonth: l.startMonth, purpose: l.purpose || '', status: l.status, balance: bal.get(String(l._id)) }));
}

/** GET /api/payroll/loans?status= (HR, Admin) */
exports.listLoans = async (req, res) => {
  const f = {}; if (req.query.status) f.status = T.clean(req.query.status, 10);
  ok(res, { items: await loansOut(await Loan.find(f).sort({ createdAt: -1 }).lean()) });
};

/** GET /api/payroll/loans/mine */
exports.myLoans = async (req, res) => {
  const me = await selfEmployee(req);
  ok(res, { items: me ? await loansOut(await Loan.find({ employee: me._id }).sort({ createdAt: -1 }).lean()) : [] });
};

/** POST /api/payroll/loans (HR, Admin) { employeeId, type, amount, emi, startMonth, purpose } */
exports.createLoan = async (req, res) => {
  const b = req.body || {}, amount = Math.round(Number(b.amount)), emi = Math.round(Number(b.emi)), errs = [];
  if (!['Salary advance', 'Personal loan'].includes(b.type)) errs.push(['type', 'Type must be Salary advance or Personal loan']);
  if (!(amount >= 1000 && amount <= 2000000)) errs.push(['amount', 'Amount: ₹1,000 to ₹20,00,000']);
  if (!(emi >= 1)) errs.push(['emi', 'Monthly EMI in rupees']); else if (emi > amount) errs.push(['emi', 'EMI cannot be more than the amount']);
  if (!MONTH_RX.test(String(b.startMonth || '')) || b.startMonth < thisMonth()) errs.push(['startMonth', 'First deduction: this month or later']);
  if (errs.length) return T.bad(res, errs);
  const emp = await S.findEmployee(req, res, b.employeeId); if (!emp) return;
  const g = await P.monthlyGross(emp, b.startMonth);
  if (!g) return T.fail(res, 409, `${emp.name} has no salary information, so an EMI cannot be deducted.`);
  if (emi > g.amount / 2) return T.bad(res, [['emi', `EMI can be at most half of the monthly gross (${inr(g.amount / 2)})`]]);
  const frozen = await PayrollRun.exists({ month: b.startMonth, step: { $gte: 3 } });
  if (frozen) return T.bad(res, [['startMonth', `${b.startMonth} payroll is already frozen; start from the next month`]]);
  const by = await S.actorName(req), loanId = 'LN' + (await Counter.next('loan', 100));
  await Loan.create({ loanId, employee: emp._id, type: b.type, amount, emi, startMonth: b.startMonth, purpose: T.clean(b.purpose, 200), createdBy: req.user._id, createdByName: by });
  await S.audit(req, 'Payroll', `${b.type} of ${inr(amount)} for ${emp.name}, EMI ${inr(emi)} from ${b.startMonth}`, loanId);
  ok(res, { message: `${b.type} recorded for ${emp.name}`, id: loanId }, 201);
};

/* ───────────── settings ───────────── */

function settingsOut(s) {
  return { structure: s.structure, pf: s.pf, pt: { slabs: Object.fromEntries(s.pt.slabs || []), verified: s.pt.verified }, lopBasis: s.lopBasis, updatedBy: s.updatedByName || '', updatedAt: s.updatedAt, statutoryNotes: P.statutoryNotes(s) };
}

/** GET /api/payroll/settings (HR, Admin) */
exports.getSettings = async (req, res) => ok(res, { item: settingsOut(await P.getSettings()) });

/** PUT /api/payroll/settings (Admin) { structure?, pf?, pt? } – only frozen and paid payroll keep the old rules */
exports.updateSettings = async (req, res) => {
  const s = await P.getSettings(), b = req.body || {}, errs = [], changed = [];
  const num = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi;
  if (b.structure) {
    const st = b.structure;
    if (st.basicPct !== undefined) { if (!num(st.basicPct, 10, 100)) errs.push(['structure.basicPct', 'Basic: 10 to 100%']); else s.structure.basicPct = st.basicPct; }
    if (st.hraPct !== undefined) { if (!num(st.hraPct, 0, 60)) errs.push(['structure.hraPct', 'HRA: 0 to 60%']); else s.structure.hraPct = st.hraPct; }
    if (st.conveyance !== undefined) { if (!num(st.conveyance, 0, 100000)) errs.push(['structure.conveyance', 'Conveyance in rupees']); else s.structure.conveyance = st.conveyance; }
    if (s.structure.basicPct + s.structure.hraPct > 100) errs.push(['structure', 'Basic and HRA together cannot be more than 100%']);
    changed.push('salary structure');
  }
  if (b.pf) {
    const pf = b.pf;
    if (pf.enabled !== undefined) { if (typeof pf.enabled !== 'boolean') errs.push(['pf.enabled', 'true or false']); else s.pf.enabled = pf.enabled; }
    if (pf.ratePct !== undefined) { if (!num(pf.ratePct, 0, 20)) errs.push(['pf.ratePct', 'PF rate: 0 to 20%']); else s.pf.ratePct = pf.ratePct; }
    if (pf.wageCeiling !== undefined) { if (!num(pf.wageCeiling, 0, 1000000)) errs.push(['pf.wageCeiling', 'Wage ceiling in rupees']); else s.pf.wageCeiling = pf.wageCeiling; }
    if (pf.verified !== undefined) { if (typeof pf.verified !== 'boolean') errs.push(['pf.verified', 'true or false']); else s.pf.verified = pf.verified; }
    changed.push('PF');
  }
  if (b.pt) {
    if (b.pt.slabs) {
      for (const [state, slabs] of Object.entries(b.pt.slabs)) {
        if (!STATES.includes(state)) { errs.push(['pt.slabs', `Unknown state: ${state}`]); continue; }
        const okSlabs = Array.isArray(slabs) && slabs.length && slabs.length <= 10 && slabs.every((x, i) => num(x.amount, 0, 2500) && (x.upTo === null ? i === slabs.length - 1 : num(x.upTo, 0, 10000000) && (!i || x.upTo > slabs[i - 1].upTo)));
        if (!okSlabs) errs.push(['pt.slabs', `${state}: rising limits, the last one open (upTo null), amounts ₹0 to ₹2,500`]);
        else { if (!s.pt.slabs) s.pt.slabs = new Map(); s.pt.slabs.set(state, slabs.map(x => ({ upTo: x.upTo, amount: x.amount }))); }
      }
    }
    if (b.pt.verified !== undefined) { if (typeof b.pt.verified !== 'boolean') errs.push(['pt.verified', 'true or false']); else s.pt.verified = b.pt.verified; }
    changed.push('professional tax');
  }
  if (errs.length) return T.bad(res, errs);
  if (!changed.length) return ok(res, { message: 'Nothing changed', item: settingsOut(s) });
  s.updatedBy = req.user._id; s.updatedByName = await S.actorName(req);
  await s.save();
  await S.audit(req, 'Payroll', `Changed payroll settings: ${changed.join(', ')}`, 'PAYSET');
  ok(res, { message: 'Payroll settings saved. They apply to payroll not yet frozen.', item: settingsOut(s) });
};
