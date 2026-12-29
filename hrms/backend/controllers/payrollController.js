/**
 * Payroll, payslips, loans and payroll settings.
 *
 *   HR     start a month, lock attendance, add incentives/bonus/LOP/TDS, complete HR review, loans, payslips, register
 *   ADMIN  everything HR can do, plus Finance approval, marking salaries paid, bank formats and payroll settings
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
// HR-074 (decided 16 Dec 2026): once "Incentives and bonuses confirmed" (step 2) is done these are locked; LOP days and TDS stay open until HR review
const BONUS_TYPES = ['Sales incentive', 'Performance bonus', 'Spot bonus', 'Arrears'];
const BONUS_LOCKED = 'Incentives and bonuses are already confirmed for this payroll. Only loss-of-pay days and TDS can still change until HR review.';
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
    month: r.month, step: r.step, status: r.step >= 5 ? 'Paid' : r.step >= 3 ? 'Frozen' : 'Open', frozen: r.step >= 3, canAdjust: r.step <= 2, bonusLocked: r.step >= 2, paidOn: r.paidOn || '',
    steps: STEPS.map(([todo, done], i) => ({ step: i, todo, done, completed: i < r.step, ...(r.steps.find(x => x.step === i) ? { by: r.steps.find(x => x.step === i).by, at: r.steps.find(x => x.step === i).at } : {}) })),
    next, adjustments: r.adjustments.map(a => ({ id: String(a._id), ...T.person(dir.get(String(a.employee))), type: a.type, amount: a.amount, note: a.note || '', by: a.by, source: a.source || '' })),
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

/**
 * GET /api/payroll/runs/:month/variance?threshold=10 (HR, Admin) – HR-077: each person's gross and net against the previous month.
 * Flags a change of threshold % or more (1–100, default 5, as the payroll screen used), people new this month and people paid last month but not now.
 */
exports.variance = async (req, res) => {
  const r = await loadRun(req, res); if (!r) return;
  const th = req.query.threshold === undefined ? 5 : Number(req.query.threshold);
  if (!(th >= 1 && th <= 100)) return T.bad(res, [['threshold', 'Threshold: 1 to 100 per cent']]);
  const [y, m] = r.month.split('-').map(Number), prevMonth = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  const prevRun = await PayrollRun.findOne({ month: prevMonth });
  if (!prevRun) return ok(res, { month: r.month, previous: prevMonth, threshold: th, available: false, message: `No payroll for ${prevMonth} to compare with.`, items: [], flagged: 0 });
  const [cur, prev] = await Promise.all([runDetail(r, req), runDetail(prevRun, req)]);
  const pm = new Map(prev.entries.map(e => [e.employeeId, e])), cm = new Map(cur.entries.map(e => [e.employeeId, e]));
  const pct = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null);
  const items = [];
  for (const e of cur.entries) {
    const p = pm.get(e.employeeId);
    if (!p) { items.push({ employeeId: e.employeeId, name: e.name, department: e.department, gross: e.gross, net: e.net, prevGross: null, prevNet: null, grossPct: null, netPct: null, lopDays: e.lopDays, prevLopDays: null, flagged: true, reasons: ['New this month'] }); continue; }
    const g = pct(e.gross, p.gross), n = pct(e.net, p.net), reasons = [];
    if (g !== null && Math.abs(g) >= th) reasons.push(`Gross ${g > 0 ? '+' : ''}${g}%`);
    if (n !== null && Math.abs(n) >= th) reasons.push(`Net ${n > 0 ? '+' : ''}${n}%`);
    if ((p.gross === 0) !== (e.gross === 0)) reasons.push(e.gross === 0 ? 'Nothing paid this month' : 'Paid again this month');
    if (reasons.length && (e.lopDays || 0) !== (p.lopDays || 0)) reasons.push(`LOP days ${p.lopDays || 0} → ${e.lopDays || 0}`);
    items.push({ employeeId: e.employeeId, name: e.name, department: e.department, gross: e.gross, net: e.net, prevGross: p.gross, prevNet: p.net, grossPct: g, netPct: n, lopDays: e.lopDays, prevLopDays: p.lopDays, flagged: reasons.length > 0, reasons });
  }
  for (const p of prev.entries) if (!cm.has(p.employeeId)) items.push({ employeeId: p.employeeId, name: p.name, department: p.department, gross: null, net: null, prevGross: p.gross, prevNet: p.net, grossPct: null, netPct: null, lopDays: null, prevLopDays: p.lopDays, flagged: true, reasons: ['Paid last month, not in this payroll'] });
  items.sort((a, b) => (b.flagged - a.flagged) || Math.abs(b.netPct || 0) - Math.abs(a.netPct || 0) || a.name.localeCompare(b.name));
  const tg = cur.entries.reduce((s, e) => s + (e.gross || 0), 0), pg = prev.entries.reduce((s, e) => s + (e.gross || 0), 0);
  const tn = cur.entries.reduce((s, e) => s + (e.net || 0), 0), pn = prev.entries.reduce((s, e) => s + (e.net || 0), 0);
  ok(res, { month: r.month, previous: prevMonth, threshold: th, available: true, flagged: items.filter(i => i.flagged).length,
    totals: { gross: tg, prevGross: pg, grossPct: pct(tg, pg), net: tn, prevNet: pn, netPct: pct(tn, pn), people: cur.entries.length, prevPeople: prev.entries.length }, items });
};

/** POST /api/payroll/runs/:month/adjustments (HR, Admin) { employeeId, type, amount, note } – until HR review */
exports.addAdjustment = async (req, res) => {
  const r = await loadRun(req, res); if (!r) return;
  if (r.step > 2) return T.fail(res, 409, 'This payroll is frozen after HR review.');
  const b = req.body || {}, amount = Number(b.amount), errs = [];
  if (!ADJ_TYPES.includes(b.type)) errs.push(['type', 'Choose a type']);
  else if (r.step >= 2 && BONUS_TYPES.includes(b.type)) return T.fail(res, 409, BONUS_LOCKED);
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
  if (r.step >= 2 && BONUS_TYPES.includes(a.type)) return T.fail(res, 409, BONUS_LOCKED);
  await PayrollRun.updateOne({ _id: r._id, step: { $lte: 2 } }, { $pull: { adjustments: { _id: a._id } } });
  await S.audit(req, 'Payroll', `${r.month}: removed ${a.type.toLowerCase()}`, 'PAY-' + r.month);
  ok(res, { message: 'Removed' });
};

/* ───────────── HR-085: TDS suggested from the tax projection; HR accepts (an ordinary "TDS (entered by HR)" line) ───────────── */

const TDS = 'TDS (entered by HR)';
async function tdsYear(month) { const X = require('./taxController'), y = await X.yearOf(X.fyOf(month + '-01')); return { X, y, active: X.tdsActive(y) }; }
const tdsOff = (y, month) => !y ? `There are no tax rules for the year of ${month}.` : y.status !== 'Verified' ? `The ${y.fy} tax rules are not confirmed by the CA yet, so payroll does not suggest TDS. TDS stays as HR enters it.` : `TDS suggestions are switched off for ${y.fy} (Admin switches them on under Income tax › Tax rules). TDS stays as HR enters it.`;
async function suggestionsFor(r, X, y, only) {
  const { entries } = await P.computeRun(r), out = [];
  for (const e of entries) {
    if (only && !only.has(e.employeeId)) continue;
    const emp = await Employee.findById(e.employee); if (!emp) continue;
    const p = await X.projectionFor(y, emp, r.month); if (p.noSalary) continue;
    const adj = r.adjustments.filter(a => a.type === TDS && a.employee.equals(emp._id)), entered = adj.reduce((t, a) => t + a.amount, 0);
    out.push({ emp, employeeId: emp.employeeId, name: emp.name, suggested: p.suggested, entered, manual: adj.some(a => a.source !== 'projection'), differs: p.suggested !== entered, regime: p.regime, basis: p.basis, tax: p.tax, tdsSoFar: p.tdsSoFar, previousEmployerTds: p.previousEmployerTds, monthsLeft: p.monthsLeft, projectedGross: p.projectedGross, notes: p.notes });
  }
  return out;
}

/** GET /api/payroll/runs/:month/tds-suggestions (HR, Admin) – the projection's TDS for everyone in the run, next to what is entered */
exports.tdsSuggestions = async (req, res) => {
  const r = await loadRun(req, res); if (!r) return;
  const { X, y, active } = await tdsYear(r.month);
  if (!active) return ok(res, { active: false, reason: tdsOff(y, r.month), items: [] });
  if (r.step > 2) return ok(res, { active: true, frozen: true, reason: 'This payroll is frozen after HR review; TDS can no longer change.', items: [] });
  const items = await suggestionsFor(r, X, y);
  ok(res, { active: true, fy: y.fy, rulesVersion: y.version, items: items.map(({ emp, ...x }) => x) });
};

/** POST /api/payroll/runs/:month/tds-suggestions/accept (HR, Admin) { employeeIds, replaceManual } – until HR review */
exports.acceptTds = async (req, res) => {
  const r = await loadRun(req, res); if (!r) return;
  if (r.step > 2) return T.fail(res, 409, 'This payroll is frozen after HR review.');
  const { X, y, active } = await tdsYear(r.month); if (!active) return T.fail(res, 409, tdsOff(y, r.month));
  const b = req.body || {}, ids = Array.isArray(b.employeeIds) ? b.employeeIds.map(String).filter(Boolean) : [];
  if (!ids.length) return T.bad(res, [['employeeIds', 'Choose the employees whose suggested TDS you accept']]);
  const items = await suggestionsFor(r, X, y, new Set(ids)), by = await S.actorName(req), done = [], skipped = ids.filter(i => !items.some(x => x.employeeId === i)).map(i => ({ employeeId: i, reason: 'Not in this payroll' }));
  for (const x of items) {
    if (x.manual && b.replaceManual !== true) { skipped.push({ employeeId: x.employeeId, reason: `HR already entered ${inr(x.entered)} by hand; tick “replace” to use the suggestion` }); continue; }
    if (!x.differs && !x.manual) { skipped.push({ employeeId: x.employeeId, reason: 'Already the suggested figure' }); continue; }
    const gone = await PayrollRun.updateOne({ _id: r._id, step: { $lte: 2 } }, { $pull: { adjustments: { employee: x.emp._id, type: TDS } } });
    if (!gone.matchedCount) return T.fail(res, 409, 'This payroll was frozen just now.');
    if (x.suggested >= 1) await PayrollRun.updateOne({ _id: r._id, step: { $lte: 2 } }, { $push: { adjustments: { employee: x.emp._id, type: TDS, amount: x.suggested, source: 'projection', by,
      note: `Tax projection ${y.fy} v${y.version} (${x.basis}): (${inr(x.tax)} − ${inr(x.tdsSoFar + x.previousEmployerTds)}) ÷ ${x.monthsLeft} month(s)`.slice(0, 200) } } });
    done.push(`${x.name} ${inr(x.suggested)}${x.entered ? ` (was ${inr(x.entered)})` : ''}`);
  }
  if (done.length) await S.audit(req, 'Payroll', `${r.month}: accepted the suggested TDS for ${done.length} employee(s): ${done.join(', ')}`.slice(0, 1000), 'PAY-' + r.month);
  ok(res, { message: done.length ? `Suggested TDS accepted for ${done.length} employee(s)${skipped.length ? `; ${skipped.length} skipped` : ''}` : 'Nothing changed', accepted: done.length, skipped });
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
  // HR-074 (decided 16 Dec 2026): Finance approval comes from someone other than the person who completed HR review
  if (r.step === 3) { const rev = (r.steps || []).find(x => x.step === 2); if (rev && rev.byId && rev.byId.equals(req.user._id)) return T.fail(res, 409, 'You completed HR review for this payroll, so another Admin gives Finance approval.'); }
  // HR-074 (decided 16 Dec 2026): salaries are marked paid only once a live salary file covers everyone being paid (people on hold excepted)
  if (r.step === 4) {
    const { SalaryExport, SalaryExportLine } = require('../models/SalaryExport');
    const ready = await SalaryExport.find({ run: r._id, status: 'Ready' }, 'exportId').lean();
    const covered = new Set((await SalaryExportLine.find({ run: r._id, active: true, exportId: { $in: ready.map(x => x.exportId) } }, 'employee').lean()).map(l => String(l.employee)));
    const held = heldNow(r), due = (await PayrollEntry.find({ run: r._id, net: { $gt: 0 } }, 'employee name').lean()).filter(e => !held.has(String(e.employee)));
    // HR-075 (decided 16 Dec 2026): a live file that still pays someone now on hold is cancelled and made again first
    const heldIn = (await SalaryExportLine.find({ run: r._id, active: true, exportId: { $in: ready.map(x => x.exportId) } }, 'employee name exportId').lean()).filter(l => held.has(String(l.employee)));
    if (heldIn.length) return T.fail(res, 409, `Salary file ${[...new Set(heldIn.map(l => l.exportId))].join(', ')} still pays ${heldIn.map(l => l.name).join(', ')}, whose salary is now on hold. Admin cancels that file and a new one is made before salaries are marked paid.`);
    const missing = due.filter(e => !covered.has(String(e.employee)));
    if (missing.length) return T.fail(res, 409, ready.length ? `The salary file does not cover ${missing.length} employee(s): ${missing.slice(0, 10).map(e => e.name).join(', ')}${missing.length > 10 ? ' …' : ''}. Generate a file for them (or put them on hold) first.` : 'Generate the bank salary file for this payroll before marking salaries paid.');
  }
  const by = await S.actorName(req), stepLog = { step: r.step, label: STEPS[r.step][1], by, byId: req.user._id, at: new Date() };
  if (r.step === 2) {
    // HR review: freeze every employee's figures
    const { entries, excluded, totals } = await P.computeRun(r);
    if (!entries.length) return T.fail(res, 409, `Nobody can be paid: ${excluded.length} employee(s) have no salary information. Add their CTC or a salary revision first.`);
    const neg = entries.filter(e => e.net < 0);
    if (neg.length) return T.fail(res, 409, `Deductions are more than the pay for ${neg.map(e => e.name).join(', ')}. Fix them before completing HR review.`);
    // HR-092 (decided 16 Dec 2026): nobody is paid without professional tax unless an exception with a reason is recorded
    const noPt = entries.filter(e => e.ptMissing);
    if (noPt.length) return T.fail(res, 409, `No professional tax for ${noPt.slice(0, 10).map(e => `${e.name} (${e.ptMissing})`).join(', ')}${noPt.length > 10 ? ' …' : ''}. Fix the office or its state, add the state's slabs, or record a PT exception with the reason (Settings › Payroll) before completing HR review.`, { noPt: noPt.map(e => ({ employeeId: e.employeeId, name: e.name, why: e.ptMissing })) });
    const done = await withTransaction(async session => {
      const opt = session ? { session } : {};
      const claimed = await PayrollRun.findOneAndUpdate({ _id: r._id, step: 2 }, { $set: { step: 3, totals, excluded }, $push: { steps: stepLog } }, { new: true, ...opt });
      if (!claimed) return false;
      for (const e of entries) await PayrollEntry.updateOne({ run: r._id, employee: e.employee }, { $setOnInsert: { run: r._id, ...e } }, { upsert: true, ...opt });
      return true;
    });
    if (!done) return T.fail(res, 409, `${r.month} payroll has already moved on.`);
    await S.audit(req, 'Payroll', `${r.month}: HR review done; ${entries.length} payslips frozen (net ${inr(totals.net)})`, 'PAY-' + r.month);
    await inbox.toRoles(['ADMIN'], { email: 'payroll_approval', icon: 'wallet', text: `${r.month} payroll is waiting for Finance approval`, link: 'hr-payroll' }, { except: req.user._id });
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
    // HR-089: claims added to this salary are paid now (not for anyone whose salary is on hold: they follow the release)
    const held = heldNow(done), paidTo = (await PayrollEntry.distinct('employee', { run: r._id })).filter(id => !held.has(String(id)));
    await require('./claimController').markPaidWithPayroll(r.month, paidTo, await S.actorName(req));
  }
  await S.audit(req, 'Payroll', `${r.month}: ${STEPS[r.step][1].toLowerCase()}`, 'PAY-' + r.month);
  if (r.step === 4) await inbox.toEmployees(await PayrollEntry.distinct('employee', { run: r._id }), { email: 'payslip_ready', icon: 'wallet', text: `Your payslip for ${r.month} is ready`, link: 'hr-me' });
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
  await inbox.toEmployees([emp._id], { email: 'salary_hold', icon: 'wallet', text: `Your ${r.month} salary is on hold. HR will contact you.`, link: 'hr-me' });
  ok(res, { message: `${emp.name}'s salary is on hold${r.step >= 4 ? '. If a salary file was already made, Admin cancels it and a new one is made.' : ''}` }, 201);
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
  if (after) await require('./claimController').markPaidWithPayroll(r.month, [emp._id], by); // HR-089: paid with the released salary
  await S.audit(req, 'Payroll', `${r.month}: released the held salary of ${emp.name}${after ? ' (after payment: goes into a new salary file)' : ''}: ${reason}`, 'PAY-' + r.month);
  await inbox.toEmployees([emp._id], { email: 'salary_released', icon: 'wallet', text: `Your ${r.month} salary has been released`, link: 'hr-me' });
  ok(res, { message: `${emp.name}'s salary released${after ? '. Make a new salary file to pay it.' : ' and will be paid with this month.'}` });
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
/** The payslip a request may see, or null after sending the error. Used for the page and for the PDF. */
async function loadPayslip(req, res, asPdf) {
  const month = String(req.params.month || ''), r = MONTH_RX.test(month) ? await PayrollRun.findOne({ month }) : null;
  const emp = await S.findEmployee(req, res, req.params.employeeId); if (!emp) return null;
  const hr = isHR(req), me = await selfEmployee(req), own = me && me._id.equals(emp._id);
  // someone who may not see it gets the same answer as for a payslip that does not exist
  if (!r || (!hr && (!own || r.step < 5))) { T.fail(res, 404, 'No payslip for that month'); return null; }
  let e = await PayrollEntry.findOne({ run: r._id, employee: emp._id }).lean(), draft = false;
  if (!e && hr && r.step < 3) { e = (await P.computeRun(r)).entries.find(x => x.employee.equals(emp._id)); draft = true; }
  if (!e) { T.fail(res, 404, `${emp.name} is not in the ${month} payroll.`); return null; }
  if (hr && !own) await S.audit(req, 'Payroll', `${asPdf ? 'Downloaded' : 'Opened'} the ${month} payslip of ${emp.name}${asPdf ? ' (PDF)' : ''}`, emp.employeeId);
  return { item: { ...entryOut(e), company: (await P.getSettings()).company, month, paidOn: r.paidOn || '', status: heldNow(r).has(String(emp._id)) ? 'On hold' : r.step >= 5 ? 'Paid' : draft ? 'Draft' : 'Not yet released',
      bank: emp.bank ? { bankName: emp.bank.bankName || '', account: mask(emp.bank.accountNumber), uan: mask(emp.bank.uan) } : null, pan: mask(emp.personal && emp.personal.pan) },
  };
}

/** GET /api/payroll/payslips/:month/:employeeId – the employee once paid; HR and Admin any time */
exports.payslip = async (req, res) => { const x = await loadPayslip(req, res, false); if (x) ok(res, x); };

/** GET /api/payroll/payslips/:month/:employeeId/pdf – the same payslip as a PDF file (HRM-011) */
exports.payslipPdf = async (req, res) => {
  const x = await loadPayslip(req, res, true); if (!x) return;
  const pdf = await require('../services/payslipPdf').payslipPdf(x.item);
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="Payslip-${x.item.month}-${x.item.employeeId}.pdf"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }).send(pdf);
};

/* ───────────── loans ───────────── */

/** HR-076: HR does not record or change their own loan (Admin may). */
async function ownLoan(req, empId) { const me = await selfEmployee(req); return !!me && me._id.equals(empId) && req.role !== 'ADMIN'; }
/** HR-076: the EMIs of a person's other active loans with a balance, in a month. */
async function otherEmis(empId, month, exceptId) {
  const ls = await Loan.find({ employee: empId, status: 'Active', ...(exceptId ? { _id: { $ne: exceptId } } : {}) }).lean(), bal = await P.loanBalances(ls);
  return ls.filter(l => bal.get(String(l._id)) > 0).reduce((a, l) => a + Math.min(P.emiFor({ ...l, pauses: [] }, month < l.startMonth ? l.startMonth : month), bal.get(String(l._id))), 0);
}
async function loadLoan(req, res) {
  const l = await Loan.findOne({ loanId: String(req.params.loanId || '').toUpperCase() });
  if (!l) { T.fail(res, 404, 'Loan not found'); return null; }
  if (await ownLoan(req, l.employee)) { T.fail(res, 403, 'You cannot record or change your own loan. Another HR user or Admin can.'); return null; }
  if (l.status !== 'Active') { T.fail(res, 409, 'This loan is already closed.'); return null; }
  return l;
}
/** A future month that payroll has not frozen yet, or an error message. */
async function openMonth(m) {
  if (!MONTH_RX.test(String(m || ''))) return 'Month must look like 2027-02';
  if (m < thisMonth()) return 'Choose this month or a later one';
  if (await PayrollRun.exists({ month: m, step: { $gte: 3 } })) return `${m} payroll is already frozen; choose a later month`;
  return '';
}

/** PUT /api/payroll/loans/:loanId/emi (HR, Admin) { emi, fromMonth, reason } – HR-076 */
exports.changeEmi = async (req, res) => {
  const l = await loadLoan(req, res); if (!l) return;
  const b = req.body || {}, emi = Math.round(Number(b.emi)), reason = T.clean(b.reason, 300), errs = [];
  const me = await openMonth(b.fromMonth); if (me) errs.push(['fromMonth', me]);
  if (!(emi >= 1)) errs.push(['emi', 'Monthly EMI in rupees']); else if (emi > l.amount) errs.push(['emi', 'EMI cannot be more than the loan']);
  if (reason.length < 3) errs.push(['reason', 'Give the reason for the change']);
  if (errs.length) return T.bad(res, errs);
  const emp = await Employee.findById(l.employee), g = await P.monthlyGross(emp, b.fromMonth), others = await otherEmis(l.employee, b.fromMonth, l._id);
  if (!g) return T.fail(res, 409, `${emp.name} has no salary information for ${b.fromMonth}.`);
  if (emi + others > g.amount / 2) return T.bad(res, [['emi', `EMIs together can be at most half of the monthly gross (${inr(g.amount / 2)})${others ? `; other loans already take ${inr(others)}` : ''}`]]);
  const by = await S.actorName(req);
  await Loan.updateOne({ _id: l._id }, { $pull: { emiChanges: { fromMonth: b.fromMonth } } });
  await Loan.updateOne({ _id: l._id }, { $push: { emiChanges: { fromMonth: b.fromMonth, emi, reason, by, at: new Date() } } });
  await S.audit(req, 'Payroll', `${l.loanId}: EMI for ${emp.name} changed to ${inr(emi)} from ${b.fromMonth}: ${reason}`, l.loanId);
  await inbox.toEmployees([l.employee], { icon: 'wallet', text: `Your ${l.type.toLowerCase()} EMI is ${inr(emi)} from ${b.fromMonth}`, link: 'hr-me' });
  ok(res, { message: `EMI changed to ${inr(emi)} from ${b.fromMonth}` });
};

/** POST /api/payroll/loans/:loanId/pause (HR, Admin) { month, reason } – no EMI that month; the loan runs a month longer */
exports.pauseLoan = async (req, res) => {
  const l = await loadLoan(req, res); if (!l) return;
  const b = req.body || {}, reason = T.clean(b.reason, 300), errs = [];
  const me = await openMonth(b.month); if (me) errs.push(['month', me]);
  if (reason.length < 3) errs.push(['reason', 'Give the reason for skipping the EMI']);
  if (errs.length) return T.bad(res, errs);
  if ((l.pauses || []).some(x => x.month === b.month)) return T.fail(res, 409, `The ${b.month} EMI is already skipped.`);
  const by = await S.actorName(req), emp = await Employee.findById(l.employee, 'name');
  await Loan.updateOne({ _id: l._id }, { $push: { pauses: { month: b.month, reason, by, at: new Date() } } });
  await S.audit(req, 'Payroll', `${l.loanId}: no EMI for ${emp.name} in ${b.month}: ${reason}`, l.loanId);
  await inbox.toEmployees([l.employee], { icon: 'wallet', text: `No ${l.type.toLowerCase()} EMI is deducted in ${b.month}`, link: 'hr-me' });
  ok(res, { message: `No EMI in ${b.month}; the loan runs a month longer` });
};

/** POST /api/payroll/loans/:loanId/close (HR, Admin) { reason, date? } – repaid outside payroll: the balance is recorded as repaid */
exports.closeLoan = async (req, res) => {
  const l = await loadLoan(req, res); if (!l) return;
  const b = req.body || {}, reason = T.clean(b.reason, 300), date = b.date || T.today(), errs = [];
  if (reason.length < 3) errs.push(['reason', 'How was it repaid (e.g. cash, bank transfer)?']);
  if (!T.isoOk(date) || date > T.today()) errs.push(['date', 'Repaid on: today or earlier']);
  if (errs.length) return T.bad(res, errs);
  const bal = (await P.loanBalances([l.toObject()])).get(String(l._id));
  const by = await S.actorName(req), emp = await Employee.findById(l.employee, 'name');
  const done = await Loan.findOneAndUpdate({ _id: l._id, status: 'Active' }, { $set: { status: 'Closed' }, ...(bal > 0 ? { $push: { repayments: { amount: bal, date, reason, by, at: new Date() } } } : {}) });
  if (!done) return T.fail(res, 409, 'This loan was closed just now.');
  await S.audit(req, 'Payroll', `${l.loanId}: closed for ${emp.name}; ${inr(bal)} repaid outside payroll on ${date}: ${reason}`, l.loanId);
  await inbox.toEmployees([l.employee], { icon: 'wallet', text: `Your ${l.type.toLowerCase()} is closed${bal ? ` (${inr(bal)} repaid on ${date})` : ''}; no more EMIs`, link: 'hr-me' });
  ok(res, { message: `${l.loanId} closed${bal ? `: ${inr(bal)} recorded as repaid` : ''}` });
};

async function loansOut(rows) {
  const dir = await T.directory(rows.map(l => l.employee)), bal = await P.loanBalances(rows);
  const now = thisMonth();
  return rows.map(l => ({ id: l.loanId, ...T.person(dir.get(String(l.employee))), type: l.type, amount: l.amount, emi: P.emiFor({ ...l, pauses: [] }, now < l.startMonth ? l.startMonth : now), firstEmi: l.emi, startMonth: l.startMonth, purpose: l.purpose || '', status: l.status, balance: bal.get(String(l._id)),
    emiChanges: l.emiChanges || [], pauses: (l.pauses || []).map(x => ({ month: x.month, reason: x.reason, by: x.by })), repayments: l.repayments || [] }));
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
  if (await ownLoan(req, emp._id)) return T.fail(res, 403, 'You cannot record or change your own loan. Another HR user or Admin can.');
  const g = await P.monthlyGross(emp, b.startMonth);
  if (!g) return T.fail(res, 409, `${emp.name} has no salary information, so an EMI cannot be deducted.`);
  // HR-076 (decided 16 Dec 2026): all active EMIs of the person together stay within half the monthly gross
  const others = await otherEmis(emp._id, b.startMonth);
  if (emi + others > g.amount / 2) return T.bad(res, [['emi', others ? `EMIs together can be at most half of the monthly gross (${inr(g.amount / 2)}). ${emp.name} already repays ${inr(others)} a month, so at most ${inr(Math.max(0, g.amount / 2 - others))} is left.` : `EMI can be at most half of the monthly gross (${inr(g.amount / 2)})`]]);
  const frozen = await PayrollRun.exists({ month: b.startMonth, step: { $gte: 3 } });
  if (frozen) return T.bad(res, [['startMonth', `${b.startMonth} payroll is already frozen; start from the next month`]]);
  const by = await S.actorName(req), loanId = 'LN' + (await Counter.next('loan', 100));
  await Loan.create({ loanId, employee: emp._id, type: b.type, amount, emi, startMonth: b.startMonth, purpose: T.clean(b.purpose, 200), createdBy: req.user._id, createdByName: by });
  await S.audit(req, 'Payroll', `${b.type} of ${inr(amount)} for ${emp.name}, EMI ${inr(emi)} from ${b.startMonth}`, loanId);
  ok(res, { message: `${b.type} recorded for ${emp.name}`, id: loanId }, 201);
};

/* ───────────── settings ───────────── */

// the logo itself is served by GET /api/payroll/settings/logo; settings carry only whether there is one
function companyOut(c) {
  const o = c && c.toObject ? c.toObject() : { ...(c || {}) }, l = o.logo;
  delete o.logo;
  return { ...o, logo: l && l.data ? { type: l.type, name: l.name || '', at: l.at, by: l.by || '' } : null };
}
function settingsOut(s) {
  return { structure: s.structure, pf: s.pf, pt: { slabs: Object.fromEntries(s.pt.slabs || []), verified: s.pt.verified }, overtime: s.overtime, esi: s.esi, gratuity: s.gratuity, company: companyOut(s.company), absenceLop: s.absenceLop !== false, lopBasis: s.lopBasis, updatedBy: s.updatedByName || '', updatedAt: s.updatedAt, statutoryNotes: P.statutoryNotes(s) };
}

/** GET /api/payroll/settings (HR, Admin) */
exports.getSettings = async (req, res) => ok(res, { item: settingsOut(await P.getSettings()) });

/** PUT /api/payroll/settings (Admin) { structure?, pf?, pt? } – only frozen and paid payroll keep the old rules */
// HR-091 (decided 16 Dec 2026): settings are compared field by field; only real changes are saved and audited (old → new)
const SET_LABEL = { 'structure.basicPct': 'Basic %', 'structure.hraPct': 'HRA %', 'structure.conveyance': 'Conveyance', 'pf.enabled': 'PF on', 'pf.ratePct': 'PF rate %', 'pf.wageCeiling': 'PF wage ceiling', 'pf.verified': 'PF checked',
  'pt.verified': 'PT checked', 'overtime.enabled': 'Overtime on', 'overtime.multiplier': 'Overtime multiplier', 'overtime.base': 'Overtime base', 'overtime.daysDivisor': 'Overtime days divisor', 'overtime.hoursPerDay': 'Overtime hours a day', 'overtime.excludeGrades': 'Grades without overtime', 'overtime.verified': 'Overtime checked',
  'esi.enabled': 'ESI on', 'esi.employeeRatePct': 'ESI employee %', 'esi.employerRatePct': 'ESI employer %', 'esi.wageCeiling': 'ESI wage ceiling', 'esi.lowWagePerDay': 'ESI low daily wage', 'esi.verified': 'ESI checked',
  'gratuity.enabled': 'Gratuity on', 'gratuity.minYears': 'Gratuity minimum years', 'gratuity.daysPerYear': 'Gratuity days a year', 'gratuity.divisor': 'Gratuity divisor', 'gratuity.cap': 'Gratuity cap', 'gratuity.verified': 'Gratuity checked',
  lopBasis: 'Loss of pay basis', absenceLop: 'Absences as loss of pay', 'company.name': 'Company name', 'company.city': 'City', 'company.address': 'Address', 'company.gstin': 'GSTIN', 'company.pan': 'PAN', 'company.tan': 'TAN', 'company.signatoryName': 'Form 16 signatory', 'company.signatoryDesignation': 'Signatory designation', 'company.signatoryPlace': 'Signatory place', 'company.phone': 'Company phone', 'company.email': 'Company email' };
const MONEY = /wageCeiling|conveyance|cap|lowWagePerDay/;
const slabText = rows => (rows && rows.length ? rows.map(r => `${r.upTo === null ? 'above' : '≤' + inr(r.upTo)} ${inr(r.amount)}`).join('; ') : 'none');
function settingsFlat(s) {
  const o = s.toObject ? s.toObject() : s, out = {};
  for (const sec of ['structure', 'pf', 'overtime', 'esi', 'gratuity', 'company']) for (const [k, v] of Object.entries(o[sec] || {})) if (!['verifiedBy', 'verifiedAt', 'logo'].includes(k)) out[`${sec}.${k}`] = Array.isArray(v) ? v.join(', ') : v;
  out['pt.verified'] = o.pt && o.pt.verified; out.lopBasis = o.lopBasis; out.absenceLop = o.absenceLop !== false;
  const slabs = o.pt && o.pt.slabs ? (o.pt.slabs instanceof Map ? Object.fromEntries(o.pt.slabs) : o.pt.slabs) : {};
  for (const [st, rows] of Object.entries(slabs)) out[`pt.slabs.${st}`] = slabText(rows);
  return out;
}
const showVal = (k, v) => (v === undefined || v === null || v === '' ? '—' : typeof v === 'boolean' ? (v ? 'yes' : 'no') : MONEY.test(k) && typeof v === 'number' ? inr(v) : String(v));
// statutory / structure settings that change the figures of an open payroll
const LOCKED_IN_REVIEW = /^(structure|pf|pt|esi|overtime)\.|^lopBasis$|^absenceLop$/;

exports.updateSettings = async (req, res) => {
  const s = await P.getSettings(), b = req.body || {}, errs = [], changed = [], before = settingsFlat(s);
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
    // HR-092: remove a state's slabs, only when no active office is in that state
    if (b.pt.remove !== undefined) {
      if (!Array.isArray(b.pt.remove) || b.pt.remove.some(x => typeof x !== 'string')) errs.push(['pt.remove', 'A list of states']);
      else for (const st of b.pt.remove) {
        if (!s.pt.slabs || !s.pt.slabs.has(st)) continue;
        const used = await require('../models/Office').find({ state: st, active: true }, 'name').lean();
        if (used.length) errs.push(['pt.remove', `${st} is the state of ${used.map(o => o.name).join(', ')}; its slabs cannot be removed`]); else s.pt.slabs.delete(st);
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
  if (b.lopBasis !== undefined) { if (!['Days in month', 'Working days', '26 days'].includes(b.lopBasis)) errs.push(['lopBasis', 'Loss of pay basis: Days in month, Working days or 26 days']); else if (b.lopBasis !== s.lopBasis) { s.lopBasis = b.lopBasis; changed.push('loss of pay basis'); } }
  if (b.company) {
    const c = b.company, cl = (v, n) => T.clean(v, n);
    if (c.name !== undefined) { if (cl(c.name, 120).length < 2) errs.push(['company.name', 'Company name']); else s.company.name = cl(c.name, 120); }
    for (const [k, n] of [['city', 80], ['address', 300], ['signatoryName', 100], ['signatoryDesignation', 100], ['signatoryPlace', 80]]) if (c[k] !== undefined) s.company[k] = cl(c[k], n);
    if (c.phone !== undefined) { const v = cl(c.phone, 30); if (v && !/^[+\d][\d ()-]{5,29}$/.test(v)) errs.push(['company.phone', 'Phone: digits, spaces, + ( ) and -']); else s.company.phone = v; }
    if (c.email !== undefined) { const v = cl(c.email, 120).toLowerCase(); if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) errs.push(['company.email', 'Email like hr@company.com']); else s.company.email = v; }
    if (c.gstin !== undefined) { const v = cl(c.gstin, 15).toUpperCase(); if (v && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v)) errs.push(['company.gstin', 'GSTIN is 15 characters, like 36ABCDE1234F1Z5']); else s.company.gstin = v; }
    if (c.pan !== undefined) { const v = cl(c.pan, 10).toUpperCase(); if (v && !/^[A-Z]{5}\d{4}[A-Z]$/.test(v)) errs.push(['company.pan', 'PAN is 10 characters, like ABCDE1234F']); else s.company.pan = v; }
    if (c.tan !== undefined) { const v = cl(c.tan, 10).toUpperCase(); if (v && !/^[A-Z]{4}\d{5}[A-Z]$/.test(v)) errs.push(['company.tan', 'TAN is 10 characters, like HYDA12345B']); else s.company.tan = v; }
    changed.push('company details');
  }
  if (b.absenceLop !== undefined) { bool(b.absenceLop, 'absenceLop', v => { s.absenceLop = v; }); changed.push('absence loss of pay'); }
  if (errs.length) return T.bad(res, errs);
  const after = settingsFlat(s), diff = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => String(before[k]) !== String(after[k]));
  if (!diff.length) return ok(res, { message: 'Nothing changed', item: settingsOut(await P.getSettings()) });
  // HR-091 (decided 16 Dec 2026): once a payroll is in HR review (incentives confirmed, review not done) its statutory and
  // structure settings are locked; company details can always change
  const review = await PayrollRun.findOne({ step: 2 }, 'month').lean(), lockedKeys = diff.filter(k => LOCKED_IN_REVIEW.test(k));
  if (review && lockedKeys.length) return T.fail(res, 409, `The ${review.month} payroll is in HR review, so ${lockedKeys.map(k => SET_LABEL[k] || k.replace('pt.slabs.', 'PT slabs ')).join(', ')} cannot change now. Complete HR review first (company details can still change).`);
  const by = await S.actorName(req);
  // who ticked "checked against the current rules", and when
  for (const sec of ['pf', 'pt', 'overtime', 'esi', 'gratuity']) if (diff.includes(`${sec}.verified`)) { s[sec].verifiedBy = s[sec].verified ? by : undefined; s[sec].verifiedAt = s[sec].verified ? new Date() : undefined; }
  s.updatedBy = req.user._id; s.updatedByName = by;
  await s.save();
  const words = diff.map(k => `${SET_LABEL[k] || k.replace('pt.slabs.', 'PT slabs ')}: ${showVal(k, before[k])} → ${showVal(k, after[k])}`);
  await S.audit(req, 'Payroll', `Changed payroll settings: ${words.join('; ')}`.slice(0, 2000), 'PAYSET');
  const open = lockedKeys.length ? await PayrollRun.findOne({ step: { $lt: 2 } }, 'month').lean() : null;
  ok(res, { message: `Payroll settings saved (${diff.length} change${diff.length === 1 ? '' : 's'}).${open ? ` They also apply to the open ${open.month} payroll.` : ' They apply to payroll not yet frozen.'}`, changes: words, item: settingsOut(s) });
};

/* ───────────── HR-092: who would get no professional tax, and recorded exceptions ───────────── */

/** Active people with no PT: office not in the list, office without a state, or a state without slabs (exceptions apart). */
async function ptGaps() {
  const SC = require('../services/schedule'), Office = require('../models/Office'), s = await P.getSettings(), have = s.pt && s.pt.slabs ? [...s.pt.slabs.keys()] : [];
  const offices = await Office.find({ active: true }, 'name nameKey state').lean(), byKey = new Map(offices.map(o => [o.nameKey, o]));
  const emps = await Employee.find({ isActive: true, status: { $ne: 'Exited' } }, 'employeeId name office ptExempt').lean(), people = [], exempt = [];
  for (const e of emps) {
    if (e.ptExempt && e.ptExempt.reason) { exempt.push({ employeeId: e.employeeId, name: e.name, office: e.office || '', reason: e.ptExempt.reason, by: e.ptExempt.by || '', at: e.ptExempt.at || null }); continue; }
    const o = byKey.get(String(e.office || '').trim().toLowerCase());
    const why = !o ? `office “${e.office || '—'}” is not in the office list` : !o.state ? `office ${o.name} has no state` : !have.includes(o.state) ? `no professional tax slabs for ${o.state}` : '';
    if (why) people.push({ employeeId: e.employeeId, name: e.name, office: e.office || '', why });
  }
  void SC;
  return { people, exempt, officesWithoutState: offices.filter(o => !o.state).map(o => o.name), statesWithoutSlabs: [...new Set(offices.filter(o => o.state && !have.includes(o.state)).map(o => o.state))] };
}
exports.ptGaps = ptGaps;

/** GET /api/payroll/pt-gaps (HR, Admin) */
exports.getPtGaps = async (req, res) => ok(res, await ptGaps());

/** PUT /api/payroll/pt-exemptions/:employeeId (HR, Admin) { exempt, reason } – no PT for this person, with the reason; never your own */
exports.setPtExemption = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.employeeId); if (!emp) return;
  const me = await selfEmployee(req); if (me && me._id.equals(emp._id)) return T.fail(res, 403, 'Someone else in HR records your own professional tax exception.');
  const b = req.body || {}, reason = T.clean(b.reason, 300);
  if (typeof b.exempt !== 'boolean') return T.bad(res, [['exempt', 'true or false']]);
  if (b.exempt && reason.length < 5) return T.bad(res, [['reason', 'Say why no professional tax is deducted (e.g. exempt by law, state without PT)']]);
  if (!b.exempt && !(emp.ptExempt && emp.ptExempt.reason)) return ok(res, { message: 'Nothing changed' });
  const by = await S.actorName(req), was = emp.ptExempt && emp.ptExempt.reason;
  await Employee.updateOne({ _id: emp._id }, b.exempt ? { $set: { ptExempt: { reason, by, at: new Date() } } } : { $unset: { ptExempt: 1 } });
  await S.audit(req, 'Payroll', b.exempt ? `Professional tax exception for ${emp.name}: ${reason}${was ? ` (was: ${was})` : ''}` : `Removed the professional tax exception of ${emp.name} (was: ${was})`, emp.employeeId);
  ok(res, { message: b.exempt ? `${emp.name}: no professional tax (${reason})` : `${emp.name}: professional tax deducted again` });
};

/* Company logo for the letterhead (experience / relieving letters, F&F statement). Admin uploads a PNG or JPG; without one the
   letters use the company mark from the offer letter. Stored with the company settings; every change is audited. */
const LOGO_MAX = 140 * 1024;
const logoType = b => (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? 'image/png' : b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg' : '');

/** GET /api/payroll/settings/logo (HR, Admin) – the uploaded logo, or 404 */
exports.getLogo = async (req, res) => {
  const l = ((await P.getSettings()).company || {}).logo;
  if (!l || !l.data || !l.data.length) return T.fail(res, 404, 'No logo uploaded; letters use the company mark.');
  res.set({ 'Content-Type': l.type || 'image/png', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }).send(Buffer.from(l.data));
};

/** PUT /api/payroll/settings/logo (Admin) { data: base64 PNG/JPG (a data: URL is fine), name } */
exports.setLogo = async (req, res) => {
  const b = req.body || {}, raw = String(b.data || '').replace(/^data:image\/[a-z]+;base64,/i, '');
  if (!raw || !/^[A-Za-z0-9+/=\s]+$/.test(raw)) return T.bad(res, [['data', 'Choose a PNG or JPG image']]);
  const buf = Buffer.from(raw, 'base64'), type = logoType(buf);
  if (!type) return T.bad(res, [['data', 'The logo must be a PNG or JPG image']]);
  if (buf.length > LOGO_MAX) return T.bad(res, [['data', `The logo must be ${LOGO_MAX / 1024} KB or smaller`]]);
  try { new (require('pdfkit'))().openImage(buf); } catch (e) { return T.bad(res, [['data', 'This image cannot be read; save it again as PNG or JPG']]); }
  const s = await P.getSettings(), by = await S.actorName(req);
  s.company.logo = { data: buf, type, name: T.clean(b.name, 120) || 'logo', at: new Date(), by };
  s.updatedBy = req.user._id; s.updatedByName = by; s.markModified('company.logo');
  await s.save();
  await S.audit(req, 'Payroll', `Uploaded the company logo used on letters (${type.slice(6).toUpperCase()}, ${Math.round(buf.length / 1024)} KB)`, 'Settings');
  ok(res, { message: 'Logo saved. New letters use it.', item: settingsOut(await P.getSettings()) });
};

/** DELETE /api/payroll/settings/logo (Admin) – letters go back to the company mark */
exports.removeLogo = async (req, res) => {
  const s = await P.getSettings();
  if (!s.company.logo || !s.company.logo.data) return ok(res, { message: 'No logo to remove', item: settingsOut(s) });
  s.company.logo = undefined; s.markModified('company.logo'); s.updatedBy = req.user._id; s.updatedByName = await S.actorName(req);
  await s.save();
  await S.audit(req, 'Payroll', 'Removed the company logo used on letters (letters use the company mark again)', 'Settings');
  ok(res, { message: 'Logo removed. Letters use the company mark.', item: settingsOut(await P.getSettings()) });
};
