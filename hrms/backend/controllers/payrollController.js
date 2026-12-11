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
  employerEsi: e.employer ? e.employer.esi || 0 : 0, absenceDates: e.absenceDates || [], overtimeHours: e.overtimeHours || 0,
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
  const dir = await T.directory(r.adjustments.map(a => a.employee)), holdDir = await T.directory((r.holds || []).map(h => h.employee));
  const admin = req.role === 'ADMIN';
  const next = r.step < 5 ? { step: r.step, label: STEPS[r.step][0], allowed: r.step < 3 || admin, waitingFor: r.step >= 3 && !admin ? 'Admin (Finance)' : '' } : null;
  return {
    month: r.month, step: r.step, status: r.step >= 5 ? 'Paid' : r.step >= 3 ? 'Frozen' : 'Open', frozen: r.step >= 3, canAdjust: r.step <= 2, paidOn: r.paidOn || '',
    steps: STEPS.map(([todo, done], i) => ({ step: i, todo, done, completed: i < r.step, ...(r.steps.find(x => x.step === i) ? { by: r.steps.find(x => x.step === i).by, at: r.steps.find(x => x.step === i).at } : {}) })),
    next, adjustments: r.adjustments.map(a => ({ id: String(a._id), ...T.person(dir.get(String(a.employee))), type: a.type, amount: a.amount, note: a.note || '', by: a.by })),
    holds: (r.holds || []).map(h => ({ ...T.person(holdDir.get(String(h.employee))), reason: h.reason || '', by: h.by || '', at: h.at, released: !!h.releasedAt, releasedAt: h.releasedAt || null, releasedBy: h.releasedBy || '', releaseReason: h.releaseReason || '', afterPayment: !!h.releasedAfterPayment })),
    entries: entries.map(e => ({ ...entryOut(e), onHold: heldNow(r).has(String(e.employee)) })), excluded: (excluded || []).map(x => ({ name: x.name, employeeId: x.employeeId, reason: x.reason })), totals, journal: P.journal(entries), statutoryNotes: notes,
    settingsVerified: { pf: settings.pf.verified, pt: settings.pt.verified, overtime: !!(settings.overtime && settings.overtime.verified), esi: !!(settings.esi && settings.esi.verified) },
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

/* ───────────── salary hold ───────────── */

const heldNow = r => new Set((r.holds || []).filter(h => !h.releasedAt).map(h => String(h.employee)));

/** POST /api/payroll/runs/:month/holds (HR, Admin) { employeeId, reason } – until salaries are marked paid */
exports.hold = async (req, res) => {
  const r = await loadRun(req, res); if (!r) return;
  if (r.step >= 5) return T.fail(res, 409, `${r.month} salaries are already paid. A salary can be held only before payment.`);
  const b = req.body || {}, reason = T.clean(b.reason, 300);
  if (reason.length < 3) return T.bad(res, [['reason', 'Give the reason for holding the salary']]);
  const emp = await S.findEmployee(req, res, b.employeeId); if (!emp) return;
  const me = await selfEmployee(req);
  if (me && me._id.equals(emp._id)) return T.fail(res, 403, 'Someone else has to hold your own salary.');
  if (!(await P.monthlyGross(emp, r.month))) return T.fail(res, 409, `${emp.name} is not in the ${r.month} payroll.`);
  if (heldNow(r).has(String(emp._id))) return T.fail(res, 409, `${emp.name}'s salary is already on hold.`);
  const by = await S.actorName(req);
  const done = await PayrollRun.findOneAndUpdate({ _id: r._id, step: { $lt: 5 }, holds: { $not: { $elemMatch: { employee: emp._id, releasedAt: null } } } }, { $push: { holds: { employee: emp._id, reason, by, at: new Date() } } }, { new: true });
  if (!done) return T.fail(res, 409, 'The payroll moved on or the salary was held just now. Refresh.');
  await S.audit(req, 'Payroll', `${r.month}: held the salary of ${emp.name}: ${reason}`, 'PAY-' + r.month);
  await inbox.toEmployees([emp._id], { icon: 'wallet', text: `Your ${r.month} salary is on hold. HR will contact you.`, link: 'hr-me' });
  ok(res, { message: `${emp.name}'s salary is on hold${r.step >= 4 ? '. If the bank file was already downloaded, download it again.' : ''}` }, 201);
};

/** POST /api/payroll/runs/:month/holds/:employeeId/release (HR, Admin) { reason } */
exports.release = async (req, res) => {
  const r = await loadRun(req, res); if (!r) return;
  const emp = await S.findEmployee(req, res, req.params.employeeId); if (!emp) return;
  const reason = T.clean((req.body || {}).reason, 300);
  if (reason.length < 3) return T.bad(res, [['reason', 'Give the reason for releasing the salary']]);
  const me = await selfEmployee(req);
  if (me && me._id.equals(emp._id)) return T.fail(res, 403, 'Someone else has to release your own salary.');
  const by = await S.actorName(req), after = r.step >= 5;
  const done = await PayrollRun.findOneAndUpdate({ _id: r._id, holds: { $elemMatch: { employee: emp._id, releasedAt: null } } },
    { $set: { 'holds.$.releasedAt': new Date(), 'holds.$.releasedBy': by, 'holds.$.releaseReason': reason, 'holds.$.releasedAfterPayment': after } }, { new: true });
  if (!done) return T.fail(res, 409, `${emp.name}'s salary is not on hold.`);
  await S.audit(req, 'Payroll', `${r.month}: released the held salary of ${emp.name}${after ? ' (after payment: separate bank file)' : ''}: ${reason}`, 'PAY-' + r.month);
  await inbox.toEmployees([emp._id], { icon: 'wallet', text: `Your ${r.month} salary has been released`, link: 'hr-me' });
  ok(res, { message: `${emp.name}'s salary released${after ? '. It is in the "released salaries" bank file for this month.' : ' and will be paid with this month.'}` });
};

/**
 * GET /api/payroll/runs/:month/bank-file (Admin, after Finance approval) – CSV with full account numbers.
 * Held salaries are left out. ?released=1: the salaries released after this month was paid (to pay separately).
 */
exports.bankFile = async (req, res) => {
  const r = await loadRun(req, res); if (!r) return;
  if (r.step < 4) return T.fail(res, 409, 'The bank file is available after Finance approval.');
  const released = req.query.released === '1', held = heldNow(r);
  const lateIds = new Set((r.holds || []).filter(h => h.releasedAfterPayment).map(h => String(h.employee)));
  if (released && !lateIds.size) return T.fail(res, 404, 'No held salary of this month has been released after payment.');
  const entries = (await PayrollEntry.find({ run: r._id }).sort({ name: 1 }).lean()).filter(e => released ? lateIds.has(String(e.employee)) : !held.has(String(e.employee)) && !lateIds.has(String(e.employee)));
  const emps = new Map((await Employee.find({ _id: { $in: entries.map(e => e.employee) } }, 'bank').lean()).map(e => [String(e._id), e.bank || {}]));
  const rows = entries.map(e => { const b = emps.get(String(e.employee)) || {}; const acc = b.accountNumber ? decrypt(b.accountNumber) : ''; return [e.employeeId, e.name, b.accountHolder || e.name, acc || 'MISSING', b.ifsc || 'MISSING', b.bankName || '', e.net]; });
  const missing = rows.filter(x => x[3] === 'MISSING' || x[4] === 'MISSING').length;
  await S.audit(req, 'Payroll', `${r.month}: downloaded the ${released ? 'released salaries ' : ''}bank file (${rows.length} rows${missing ? `, ${missing} without bank details` : ''}${!released && held.size ? `, ${held.size} on hold left out` : ''})`, 'PAY-' + r.month);
  sendCsv(res, `bank-transfer-${r.month}${released ? '-released' : ''}.csv`, [['Employee ID', 'Name', 'Account holder', 'Account number', 'IFSC', 'Bank', 'Net pay (INR)'], ...rows]);
};

/** GET /api/payroll/runs/:month/register (HR, Admin) – CSV of every employee's figures */
exports.register = async (req, res) => {
  const r = await loadRun(req, res); if (!r) return;
  const d = await runDetail(r, req), k = (e, kind) => e.deductions.filter(x => x.kind === kind).reduce((a, x) => a + x.amount, 0);
  await S.audit(req, 'Payroll', `${r.month}: downloaded the payroll register`, 'PAY-' + r.month);
  sendCsv(res, `payroll-register-${r.month}${d.frozen ? '' : '-draft'}.csv`, [['Employee ID', 'Name', 'Department', 'On hold', 'Paid days', 'LOP days', 'Absence dates', 'Overtime', 'Gross', 'Reimbursements', 'PF', 'ESI', 'PT', 'TDS', 'LOP', 'Loan EMI', 'Net', 'Employer ESI'],
    ...d.entries.map(e => [e.employeeId, e.name, e.department, e.onHold ? 'Yes' : '', e.paidDays, e.lopDays, (e.absenceDates || []).join(' '), e.earnings.filter(x => x.kind === 'overtime').reduce((a, x) => a + x.amount, 0), e.gross, e.reimbursements, k(e, 'pf'), k(e, 'esi'), k(e, 'pt'), k(e, 'tds'), k(e, 'lop'), k(e, 'loan'), e.net, e.employer ? e.employer.esi : 0])]);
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
    item: { ...entryOut(e), month, paidOn: r.paidOn || '', status: heldNow(r).has(String(emp._id)) ? 'On hold' : r.step >= 5 ? 'Paid' : draft ? 'Draft' : 'Not yet released',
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
  return { structure: s.structure, pf: s.pf, pt: { slabs: Object.fromEntries(s.pt.slabs || []), verified: s.pt.verified }, overtime: s.overtime, esi: s.esi, gratuity: s.gratuity, absenceLop: s.absenceLop !== false, lopBasis: s.lopBasis, updatedBy: s.updatedByName || '', updatedAt: s.updatedAt, statutoryNotes: P.statutoryNotes(s) };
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
  const bool = (v, key, set) => { if (v === undefined) return; if (typeof v !== 'boolean') errs.push([key, 'true or false']); else set(v); };
  if (b.overtime) {
    const o = b.overtime;
    bool(o.enabled, 'overtime.enabled', v => { s.overtime.enabled = v; });
    if (o.multiplier !== undefined) { if (!num(o.multiplier, 1, 4)) errs.push(['overtime.multiplier', 'Overtime rate: 1 to 4 times the hourly rate']); else s.overtime.multiplier = o.multiplier; }
    if (o.base !== undefined) { if (!['Gross', 'Basic'].includes(o.base)) errs.push(['overtime.base', 'Base: Gross or Basic']); else s.overtime.base = o.base; }
    if (o.daysDivisor !== undefined) { if (!(Number.isInteger(o.daysDivisor) && o.daysDivisor >= 20 && o.daysDivisor <= 31)) errs.push(['overtime.daysDivisor', 'Days divisor: 20 to 31']); else s.overtime.daysDivisor = o.daysDivisor; }
    if (o.hoursPerDay !== undefined) { if (!num(o.hoursPerDay, 4, 12)) errs.push(['overtime.hoursPerDay', 'Hours a day: 4 to 12']); else s.overtime.hoursPerDay = o.hoursPerDay; }
    if (o.excludeGrades !== undefined) { if (!(Array.isArray(o.excludeGrades) && o.excludeGrades.length <= 20 && o.excludeGrades.every(g => typeof g === 'string' && g.length <= 20))) errs.push(['overtime.excludeGrades', 'A list of grades']); else s.overtime.excludeGrades = o.excludeGrades.map(g => g.trim()).filter(Boolean); }
    bool(o.verified, 'overtime.verified', v => { s.overtime.verified = v; });
    changed.push('overtime');
  }
  if (b.esi) {
    const e = b.esi;
    bool(e.enabled, 'esi.enabled', v => { s.esi.enabled = v; });
    if (e.employeeRatePct !== undefined) { if (!num(e.employeeRatePct, 0, 10)) errs.push(['esi.employeeRatePct', 'Employee rate: 0 to 10%']); else s.esi.employeeRatePct = e.employeeRatePct; }
    if (e.employerRatePct !== undefined) { if (!num(e.employerRatePct, 0, 10)) errs.push(['esi.employerRatePct', 'Employer rate: 0 to 10%']); else s.esi.employerRatePct = e.employerRatePct; }
    if (e.wageCeiling !== undefined) { if (!num(e.wageCeiling, 0, 1000000)) errs.push(['esi.wageCeiling', 'Wage ceiling in rupees']); else s.esi.wageCeiling = e.wageCeiling; }
    if (e.lowWagePerDay !== undefined) { if (!num(e.lowWagePerDay, 0, 10000)) errs.push(['esi.lowWagePerDay', 'Daily wage in rupees']); else s.esi.lowWagePerDay = e.lowWagePerDay; }
    bool(e.verified, 'esi.verified', v => { s.esi.verified = v; });
    changed.push('ESI');
  }
  if (b.gratuity) {
    const g = b.gratuity;
    bool(g.enabled, 'gratuity.enabled', v => { s.gratuity.enabled = v; });
    for (const [k, lo, hi, msg] of [['minYears', 0, 10, 'Minimum service: 0 to 10 years'], ['daysPerYear', 0, 31, 'Days a year: 0 to 31'], ['divisor', 20, 31, 'Divisor: 20 to 31'], ['cap', 0, 100000000, 'Cap in rupees']]) {
      if (g[k] !== undefined) { if (!num(g[k], lo, hi)) errs.push([`gratuity.${k}`, msg]); else s.gratuity[k] = g[k]; }
    }
    bool(g.verified, 'gratuity.verified', v => { s.gratuity.verified = v; });
    changed.push('gratuity');
  }
  if (b.absenceLop !== undefined) { bool(b.absenceLop, 'absenceLop', v => { s.absenceLop = v; }); changed.push('absence loss of pay'); }
  if (errs.length) return T.bad(res, errs);
  if (!changed.length) return ok(res, { message: 'Nothing changed', item: settingsOut(s) });
  s.updatedBy = req.user._id; s.updatedByName = await S.actorName(req);
  await s.save();
  await S.audit(req, 'Payroll', `Changed payroll settings: ${changed.join(', ')}`, 'PAYSET');
  ok(res, { message: 'Payroll settings saved. They apply to payroll not yet frozen.', item: settingsOut(s) });
};
