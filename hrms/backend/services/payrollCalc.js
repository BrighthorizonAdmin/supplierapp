/**
 * Payroll calculation (server side only; the page never calculates pay).
 *
 * Monthly gross: the latest salary revision effective on or before the month, otherwise annual CTC ÷ 12. An employee with
 * neither is EXCLUDED from the run (no ₹0 payslip) and listed with the reason.
 *
 * What is calculated, and what still needs statutory verification (returned with every run as `statutoryNotes`):
 *   - Basic / HRA / conveyance / special allowance: company structure from settings (or the employee's own structure).
 *   - Loss of pay: gross ÷ days in the month × LOP days (approved "Loss of pay" leave, days before joining, HR-entered days,
 *     and, once attendance is locked, unauthorised absences: "Absent"/"Half day" on working days with no approved leave
 *     and no open correction; each date counted once).
 *   - Overtime: approved overtime hours of the month × base ÷ days divisor ÷ hours a day × multiplier (settings). VERIFY policy.
 *   - ESI: employee and employer shares on gross earned, for people covered in the contribution period (settings). VERIFY rates.
 *   - PF (employee share): rate × earned basic, basic capped at the wage ceiling. VERIFY applicability, rate and ceiling.
 *   - Professional tax: monthly slab of the office's state. VERIFY slabs; states without slabs get none (and a note).
 *   - TDS: NOT calculated. Only what HR enters for the month is deducted.
 *   - Not calculated at all: employer PF/EPS, statutory bonus, gratuity.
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
const Attendance = require('../models/Attendance');
const AttendanceCorrection = require('../models/AttendanceCorrection');
const Overtime = require('../models/Overtime');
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
  const ot = s.overtime || {}, esi = s.esi || {};
  n.push(ot.enabled ? `Overtime (working days only; weekly offs and holidays earn comp-off): approved hours × ${ot.base === 'Basic' ? 'basic' : 'monthly gross'} ÷ ${ot.daysDivisor} ÷ ${ot.hoursPerDay} h × ${ot.multiplier}${ot.excludeGrades && ot.excludeGrades.length ? ` (not for grades ${ot.excludeGrades.join(', ')})` : ''}.${ot.verified ? '' : ' Needs policy verification.'}` : 'Overtime pay is switched off in payroll settings.');
  n.push(esi.enabled ? `ESI: employee ${esi.employeeRatePct}%, employer ${esi.employerRatePct}% of gross earned, for gross up to ₹${Number(esi.wageCeiling).toLocaleString('en-IN')} at the start of the contribution period.${esi.verified ? '' : ' Needs statutory verification.'}` : 'ESI is switched off in payroll settings.');
  n.push(s.absenceLop !== false ? 'Unauthorised absences (Absent / Half day on working days without approved leave or an open correction) are loss of pay once attendance is locked.' : 'Absences are not turned into loss of pay (switched off).');
  n.push('Not calculated monthly: employer PF and pension, statutory bonus. Gratuity is worked out in the full and final settlement.');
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

/**
 * Monthly gross for an employee in a month, or null when there is no salary information.
 * HR-080 (decided 16 Dec 2026): every revision dated inside the month starts a new rate from its day; the month is paid by
 * calendar days at each rate (segments). The rate on the 1st is the one in force before the month (or the CTC).
 */
async function monthlyGross(emp, month) {
  const revs = await SalaryRevision.find({ employee: emp._id, effectiveMonth: { $lte: month }, monthlyGross: { $gt: 0 } }).lean();
  const dayOf = r => (r.effectiveDate && r.effectiveMonth === month ? +r.effectiveDate.slice(8, 10) : 1);
  const inMonth = revs.filter(r => r.effectiveMonth === month).sort((a, b) => dayOf(a) - dayOf(b));
  const before = revs.filter(r => r.effectiveMonth < month).sort((a, b) => (a.effectiveMonth + (a.effectiveDate || '')).localeCompare(b.effectiveMonth + (b.effectiveDate || ''))).pop();
  if (!inMonth.length) {
    if (before) return { amount: before.monthlyGross, source: `salary revision from ${before.effectiveMonth}` };
    if (emp.ctc > 0) return { amount: Math.round(emp.ctc / 12), source: 'annual CTC ÷ 12' };
    return null;
  }
  const D = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
  let cur = before ? before.monthlyGross : emp.ctc > 0 ? Math.round(emp.ctc / 12) : inMonth[0].previousGross > 0 ? inMonth[0].previousGross : 0, from = 1;
  const segs = [];
  for (const r of inMonth) { const d = dayOf(r); if (d > from && cur > 0) segs.push({ from, to: d - 1, rate: cur }); if (d > from && cur <= 0) from = d; cur = r.monthlyGross; from = Math.max(from, d); }
  segs.push({ from: segs.length ? from : 1, to: D, rate: cur });
  const last = inMonth[inMonth.length - 1], label = last.effectiveDate && dayOf(last) > 1 ? last.effectiveDate : last.effectiveMonth;
  if (segs.length === 1) return { amount: cur, source: `salary revision from ${label}` };
  const amount = Math.round(segs.reduce((a, x) => a + x.rate * (x.to - x.from + 1), 0) / D);
  return { amount, source: `salary revision from ${label}, pro-rated: ${segs.map(x => `${x.to - x.from + 1} day(s) at ₹${x.rate.toLocaleString('en-IN')}`).join(' and ')}`, prorated: true, segments: segs, old: segs[0].rate, oldDays: segs[0].to, rate: cur };
}
const prevMonth = m => { const y = +m.slice(0, 4), mm = +m.slice(5, 7); return mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}`; };

/** Salary for days 1..day of a month, and the full monthly rate in force on that day (HR-080: a mid-month revision counts from its date). */
function upTo(g, month, day) {
  const D = daysIn(month);
  if (!g.prorated) return { salary: Math.round(g.amount / D * day), rate: g.amount };
  const segs = g.segments || [{ from: 1, to: g.oldDays, rate: g.old }, { from: g.oldDays + 1, to: D, rate: g.rate }];
  const salary = Math.round(segs.reduce((a, x) => a + x.rate * Math.max(0, Math.min(day, x.to) - x.from + 1), 0) / D);
  return { salary, rate: (segs.find(x => x.from <= day && x.to >= day) || segs[segs.length - 1]).rate };
}

/** First month of the ESI contribution period (April–September, October–March) that contains `month`. */
function esiPeriodStart(month) {
  const y = +month.slice(0, 4), m = +month.slice(5, 7);
  if (m >= 4 && m <= 9) return `${y}-04`;
  return m >= 10 ? `${y}-10` : `${y - 1}-10`;
}

/**
 * Unauthorised absence per employee for the month: date → days (1 for Absent, 0.5 for Half day). Leaves out weekly offs,
 * holidays, days covered by approved leave (any type, so approved LOP leave is never counted twice), days with an open
 * correction, and days before joining or after exit.
 */
async function absencesFor(emps, first, last) {
  const ids = emps.map(e => e._id);
  const [att, leaves, open] = await Promise.all([
    Attendance.find({ employee: { $in: ids }, date: { $gte: first, $lte: last }, status: { $in: ['Absent', 'Half day'] } }, 'employee date status').lean(),
    LeaveRequest.find({ employee: { $in: ids }, status: 'Approved', from: { $lte: last }, to: { $gte: first } }, 'employee from to halfDay').lean(),
    AttendanceCorrection.find({ employee: { $in: ids }, date: { $gte: first, $lte: last }, status: { $in: ['Pending', 'Manager approved', 'Awaiting employee'] } }, 'employee date').lean(),
  ]);
  const out = new Map();
  for (const e of emps) {
    const k = String(e._id), mine = att.filter(a => String(a.employee) === k);
    if (!mine.length) continue;
    const doj = iso(e.dateOfJoining), exit = e.status === 'Exited' && e.exitedAt ? iso(e.exitedAt) : '';
    const work = new Set(await SC.workingDates(e, first, last));
    const onLeave = d => leaves.some(l => String(l.employee) === k && l.from <= d && l.to >= d);
    const corrected = d => open.some(c => String(c.employee) === k && c.date === d);
    const days = {};
    for (const a of mine) {
      if (!work.has(a.date) || onLeave(a.date) || corrected(a.date) || (doj && a.date < doj) || (exit && a.date > exit)) continue;
      days[a.date] = a.status === 'Half day' ? 0.5 : 1;
    }
    if (Object.keys(days).length) out.set(k, days);
  }
  return out;
}

/** HR-076: the EMI of a loan in a month (the latest change from that month or earlier); 0 in a paused month. */
const emiFor = (l, month) => ((l.pauses || []).some(p => p.month === month) ? 0 : ([...(l.emiChanges || [])].filter(x => x.fromMonth <= month).sort((a, b) => a.fromMonth.localeCompare(b.fromMonth)).pop() || { emi: l.emi }).emi);
const repaid = l => (l.repayments || []).reduce((a, x) => a + x.amount, 0);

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
  const ot = s.overtime || {}, esi = s.esi || {};
  // absences count only once the month's attendance is locked (payroll step 1), so unverified attendance never costs pay
  const absences = s.absenceLop !== false && run.step >= 1 ? await absencesFor(emps, first, last) : new Map();
  const otHours = new Map();
  if (ot.enabled) for (const o of await Overtime.find({ employee: { $in: ids }, status: 'Approved', compDays: { $in: [null, 0] }, date: { $gte: first, $lte: last } }, 'employee hours').lean()) otHours.set(String(o.employee), (otHours.get(String(o.employee)) || 0) + o.hours);
  const esiStart = esiPeriodStart(month);
  const [leaves, claims, loans] = await Promise.all([
    LeaveRequest.find({ employee: { $in: ids }, type: 'Loss of pay', status: 'Approved', from: { $lte: last }, to: { $gte: first } }).lean(),
    Reimbursement.find({ employee: { $in: ids }, status: { $in: ['Added to salary', 'Paid'] }, 'payment.payrollMonth': month }).lean(), // HR-089
    Loan.find({ employee: { $in: ids }, status: 'Active', startMonth: { $lte: month } }).lean(),
  ]);
  const rec = await recovered(loans.map(l => l._id), month);
  // leave encashment from the previous year's close is paid in January
  const ye = month.endsWith('-01') ? await LeaveYearEnd.findOne({ year: +month.slice(0, 4) - 1 }).lean() : null;
  const entries = [], excluded = [];
  // HR-087 (decided 16 Dec 2026): from the month of the last working day the leaver is paid in the full and final settlement
  const leavers = await require('./fnf').leaversFor(month, ids);
  for (const e of emps) {
    const lx = leavers.get(String(e._id));
    if (lx) { excluded.push({ employee: e._id, name: e.name, employeeId: e.employeeId, reason: `Last working day ${lx.lastWorkingDay}: paid in the full and final settlement (${lx.exitId})` }); continue; }
    const g = await monthlyGross(e, month);
    if (!g) { excluded.push({ employee: e._id, name: e.name, employeeId: e.employeeId, reason: 'No salary information: add the annual CTC or a salary revision' }); continue; }
    const notes = [`Monthly gross from ${g.source}.`];
    const doj = iso(e.dateOfJoining), exit = e.status === 'Exited' && e.exitedAt ? iso(e.exitedAt) : '';
    const notJoined = doj > first ? overlap(first, last, first, prevDay(doj)) : 0;
    const afterExit = exit && exit < last ? overlap(first, last, nextDay(exit), last) : 0;
    // approved LOP leave counts the same working days as the leave itself (weekly offs and holidays are not deducted)
    let lopLeave = 0; const lopIds = [], lopLeaveDates = [];
    for (const l of leaves.filter(x => x.employee.equals(e._id))) {
      const a = l.from > first ? l.from : first, b = l.to < last ? l.to : last, n = await SC.leaveDays(e, 'Loss of pay', a, b, l.halfDay); lopLeave += n; if (n) lopIds.push(l.requestId);
      // HR-080: which dates they are, so a month with a salary revision charges each day at its own rate
      if (n && g.segments) { const wd = await SC.workingDates(e, a, b); if (l.halfDay) lopLeaveDates.push([wd[0] || a, 0.5]); else wd.forEach(d => lopLeaveDates.push([d, 1])); }
    }
    const adj = run.adjustments.filter(a => a.employee.equals(e._id));
    const lopManual = adj.filter(a => a.type === 'Loss of pay (days)').reduce((a, x) => a + x.amount, 0);
    const absent = absences.get(String(e._id)) || {}, absentDays = Object.values(absent).reduce((a, x) => a + x, 0);
    const lopDays = Math.min(D, notJoined + afterExit + lopLeave + lopManual + absentDays);
    if (absentDays) notes.push(`${absentDays} day(s) of unauthorised absence: ${Object.keys(absent).sort().join(', ')}.`);
    if (lopManual && absentDays) notes.push('Check that the loss-of-pay days entered by HR do not repeat the absence dates above.');
    if (s.absenceLop !== false && run.step < 1) notes.push('Absences are added as loss of pay once attendance is locked.');
    if (notJoined) notes.push(`${notJoined} day(s) before joining unpaid.`);
    if (afterExit) notes.push(`${afterExit} day(s) after the last working day unpaid.`);
    // structure
    // a personal structure (Settings › Salary structure): HRA is a share of basic and named allowances are fixed monthly
    // amounts (HR-079); the company structure: HRA is a share of gross. Whatever is left is the special allowance.
    const own = !!(e.salaryStructure && e.salaryStructure.basicPct);
    const st = own ? { basicPct: e.salaryStructure.basicPct, hraPct: e.salaryStructure.hraPct || 0, conveyance: e.salaryStructure.conv || 0 } : s.structure;
    const G = g.amount, basic = Math.round(G * st.basicPct / 100), hra = Math.round((own ? basic : G) * st.hraPct / 100), conv = Math.max(0, Math.min(st.conveyance, G - basic - hra));
    let room = Math.max(0, G - basic - hra - conv);
    const extras = [];
    for (const [name, amt] of (own && Array.isArray(e.salaryStructure.allow) ? e.salaryStructure.allow : [])) {
      const want = Math.round(Number(amt) || 0), pay = Math.min(want, room);
      if (pay > 0) { extras.push({ label: String(name).slice(0, 60), amount: pay, kind: 'allowance' }); room -= pay; }
      if (pay < want) notes.push(`${name}: ₹${want.toLocaleString('en-IN')} a month does not fit in the gross; ₹${pay.toLocaleString('en-IN')} paid.`);
    }
    const special = room;
    const earnings = [{ label: 'Basic', amount: basic, kind: 'basic' }, { label: 'HRA', amount: hra, kind: 'allowance' }, { label: 'Conveyance', amount: conv, kind: 'allowance' }, ...extras, { label: 'Special allowance', amount: special, kind: 'allowance' }].filter(x => x.amount > 0);
    adj.filter(a => ['Sales incentive', 'Performance bonus', 'Spot bonus', 'Arrears'].includes(a.type)).forEach(a => earnings.push({ label: a.type + (a.note ? ` (${a.note})` : ''), amount: Math.round(a.amount), kind: 'variable' }));
    const encRow = ye && ye.rows.find(r => r.employee.equals(e._id) && r.encash > 0);
    if (encRow) { earnings.push({ label: `Leave encashment (${encRow.encash} days)`, amount: Math.round(basic / 26 * encRow.encash), kind: 'variable' }); notes.push(`Leave encashment from the ${ye.year} close: ${encRow.encash} days at basic ÷ 26.`); }
    const hrs = ot.enabled && !(ot.excludeGrades || []).includes(e.grade) ? otHours.get(String(e._id)) || 0 : 0;
    if (hrs) {
      const rate = (ot.base === 'Basic' ? basic : G) / ot.daysDivisor / ot.hoursPerDay * ot.multiplier;
      earnings.push({ label: `Overtime (${hrs} h)`, amount: Math.round(rate * hrs), kind: 'overtime' });
      notes.push(`Overtime: ${hrs} h at ₹${rate.toFixed(2)} an hour (${ot.multiplier}× the ${ot.base === 'Basic' ? 'basic' : 'gross'} hourly rate).`);
    }
    const factor = (D - lopDays) / D;
    // HR-091: the per-day divisor follows the settings (default: days in the month)
    const lopDiv = s.lopBasis === '26 days' ? 26 : s.lopBasis === 'Working days' ? ((await SC.workingDates(e, first, last)).length || D) : D;
    // HR-080 (16 Dec 2026): in a month with salary revisions each loss-of-pay day is charged at the gross in force on that date
    // (not the blended month rate); HR-entered days have no date and use the rate on the last day of the month (decided 16 Dec).
    // Without a revision nothing changes.
    let lop = Math.round(G / lopDiv * Math.min(lopDays, lopDiv)), basicEarned = basic * factor;
    if (g.segments && lopDays) {
      const rateOn = d => (g.segments.find(x => x.from <= d && x.to >= d) || g.segments[g.segments.length - 1]).rate, dn = iso => +iso.slice(8, 10);
      const days = [...lopLeaveDates, ...Object.entries(absent)];
      for (let d = 1; d <= notJoined; d++) days.push([`${month}-${String(d).padStart(2, '0')}`, 1]);
      for (let d = D - afterExit + 1; d <= D; d++) days.push([`${month}-${String(d).padStart(2, '0')}`, 1]);
      if (lopManual) days.push([last, lopManual]);
      const byRate = new Map(); let amt = 0, bas = 0;
      for (const [d, f] of days) { const r = rateOn(dn(d)); amt += f * r / lopDiv; bas += f * (r * st.basicPct / 100) / D; byRate.set(r, (byRate.get(r) || 0) + f); }
      lop = lopDays >= lopDiv ? G : Math.min(G, Math.round(amt));
      basicEarned = Math.max(0, basic - bas);
      notes.push(`Loss of pay day by day at the gross in force on each date: ${[...byRate].map(([r, f]) => `${f} day(s) at ₹${r.toLocaleString('en-IN')} ÷ ${lopDiv}`).join(', ')}${lopManual ? ` (the ${lopManual} day(s) entered by HR at the month-end rate)` : ''}.`);
    }
    if (lopDays && s.lopBasis && s.lopBasis !== 'Days in month') notes.push(`Loss of pay per day: gross ÷ ${lopDiv} (${s.lopBasis.toLowerCase()}).`);
    const variable = earnings.filter(x => x.kind === 'variable' || x.kind === 'overtime').reduce((a, x) => a + x.amount, 0);
    const grossEarned = G - lop + variable;
    const reimb = claims.filter(c => c.employee.equals(e._id)).reduce((a, c) => a + c.amount, 0);
    if (reimb) earnings.push({ label: 'Reimbursements (claims)', amount: Math.round(reimb), kind: 'reimbursement' });
    const deductions = [];
    if (lop) deductions.push({ label: `Loss of pay (${lopDays} day${lopDays === 1 ? '' : 's'})`, amount: lop, kind: 'lop' });
    if (s.pf.enabled) { const pf = Math.round(Math.min(basicEarned, s.pf.wageCeiling) * s.pf.ratePct / 100); if (pf) deductions.push({ label: 'Provident fund', amount: pf, kind: 'pf' }); }
    let employerEsi = 0;
    if (esi.enabled && grossEarned > 0) {
      // coverage is decided by the monthly gross at the start of the contribution period (or at joining, if later)
      const startMonth = doj && doj.slice(0, 7) > esiStart ? doj.slice(0, 7) : esiStart;
      const g0 = (await monthlyGross(e, startMonth)) || g;
      if (g0.amount <= esi.wageCeiling) {
        const lowWage = esi.lowWagePerDay > 0 && G / D <= esi.lowWagePerDay;
        const ee = lowWage ? 0 : Math.ceil(grossEarned * esi.employeeRatePct / 100);
        employerEsi = Math.ceil(grossEarned * esi.employerRatePct / 100);
        if (ee) deductions.push({ label: 'ESI (employee)', amount: ee, kind: 'esi' });
        notes.push(`ESI: covered (gross ₹${g0.amount.toLocaleString('en-IN')} at the start of the contribution period). Employer share ₹${employerEsi.toLocaleString('en-IN')}.${lowWage ? ' Employee share not taken (low daily wage).' : ''}`);
      }
    }
    // HR-092 (decided 16 Dec 2026): no PT only with a recorded exception; otherwise the person is flagged and HR review waits
    const state = SC.stateOf(states, e.office), ex = e.ptExempt && e.ptExempt.reason ? e.ptExempt : null, pt = ex ? 0 : ptFor(s, state, grossEarned);
    let ptMissing = '';
    if (ex) notes.push(`Professional tax not deducted: exception recorded by ${ex.by || 'HR'} (${ex.reason}).`);
    else if (pt === null) { ptMissing = state ? `no professional tax slabs for ${state}` : !e.office || !states.has(String(e.office).trim().toLowerCase()) ? `office “${e.office || '—'}” is not in the office list` : `office ${e.office} has no state`; notes.push(`No professional tax: ${ptMissing}; none deducted. Fix it or record an exception before HR review.`); }
    else if (pt) deductions.push({ label: 'Professional tax', amount: pt, kind: 'pt' });
    const tds = adj.filter(a => a.type === 'TDS (entered by HR)').reduce((a, x) => a + x.amount, 0);
    if (tds) deductions.push({ label: 'Income tax (TDS, entered by HR)', amount: Math.round(tds), kind: 'tds' }); else notes.push('No TDS entered for this month.');
    for (const l of loans.filter(x => x.employee.equals(e._id))) {
      const bal = l.amount - (rec.get(String(l._id)) || 0) - repaid(l), emi = emiFor(l, month);
      if (bal > 0 && emi > 0) deductions.push({ label: `${l.type} EMI (${l.loanId})`, amount: Math.min(emi, bal), kind: 'loan', loan: l._id });
    }
    const totalDed = deductions.reduce((a, x) => a + x.amount, 0);
    const gross = earnings.filter(x => x.kind !== 'reimbursement').reduce((a, x) => a + x.amount, 0);
    const net = gross + Math.round(reimb) - totalDed;
    if (net < 0) notes.push('Deductions are more than the pay: reduce the EMI or other deductions before HR review.');
    entries.push({
      month, employee: e._id, employeeId: e.employeeId, name: e.name, designation: e.designation, department: e.department, office: e.office, state, dateOfJoining: doj, ...(ptMissing ? { ptMissing } : {}),
      daysInMonth: D, paidDays: D - lopDays, lopDays, monthlyGross: G, earnings, deductions, gross, reimbursements: Math.round(reimb), totalDeductions: totalDed, net, notes,
      employer: { esi: employerEsi }, absenceDates: Object.keys(absent).sort(), overtimeHours: hrs,
      // HR-061: where the loss-of-pay days come from (approved LOP leave, unauthorised absence, HR-entered, not employed)
      lopParts: { leave: lopLeave, leaveIds: lopIds, absence: absentDays, manual: lopManual, notEmployed: notJoined + afterExit },
    });
  }
  const sum = k => entries.reduce((a, x) => a + x.deductions.filter(d => d.kind === k).reduce((b, d) => b + d.amount, 0), 0);
  const totals = { employees: entries.length, gross: entries.reduce((a, x) => a + x.gross, 0), reimbursements: entries.reduce((a, x) => a + x.reimbursements, 0), pf: sum('pf'), pt: sum('pt'), tds: sum('tds'), lop: sum('lop'), loans: sum('loan'), esi: sum('esi'), esiEmployer: entries.reduce((a, x) => a + (x.employer ? x.employer.esi : 0), 0), overtime: entries.reduce((a, x) => a + x.earnings.filter(l => l.kind === 'overtime').reduce((b, l) => b + l.amount, 0), 0), net: entries.reduce((a, x) => a + x.net, 0) };
  return { entries, excluded, totals, notes: statutoryNotes(s) };
}
function prevDay(d) { return new Date(Date.parse(d + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10); }
function nextDay(d) { return new Date(Date.parse(d + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10); }

/** Finance journal (debits = credits) from entries. */
function journal(entries) {
  const sum = k => entries.reduce((a, x) => a + x.deductions.filter(d => d.kind === k).reduce((b, d) => b + d.amount, 0), 0);
  const gross = entries.reduce((a, x) => a + x.gross, 0), reimb = entries.reduce((a, x) => a + x.reimbursements, 0), net = entries.reduce((a, x) => a + x.net, 0);
  const erEsi = entries.reduce((a, x) => a + (x.employer && x.employer.esi || 0), 0);
  return [
    // loss of pay is a deduction line on the payslip, so the expense is gross minus LOP
    ['Salaries and wages', gross - sum('lop'), 0], ['Employee reimbursements', reimb, 0],
    ['Employer ESI contribution', erEsi, 0],
    ['PF payable (employee share)', 0, sum('pf')], ['ESI payable (employee + employer)', 0, sum('esi') + erEsi], ['Professional tax payable', 0, sum('pt')], ['TDS payable', 0, sum('tds')],
    ['Staff loans and advances (recovery)', 0, sum('loan')], ['Net salary payable', 0, net],
  ];
}

/** Remaining balance of each loan after every paid or frozen payroll. */
async function loanBalances(loans) {
  const rec = await recovered(loans.map(l => l._id), '9999-12');
  return new Map(loans.map(l => [String(l._id), Math.max(0, l.amount - (rec.get(String(l._id)) || 0) - repaid(l))]));
}

/**
 * Gratuity for an exit: service from joining to the last working day; completed years plus one more when the rest is over six
 * months. Returns { eligible, years, months, days, basic, amount, note }.
 */
function gratuityFor(s, emp, lastDay, monthlyGrossAmount) {
  const gr = s.gratuity || {}, doj = iso(emp.dateOfJoining);
  if (!gr.enabled || !doj || !lastDay) return { eligible: false, amount: 0, note: gr.enabled ? 'No joining date.' : 'Gratuity is switched off in payroll settings.' };
  const a = new Date(doj + 'T00:00:00Z'), b = new Date(lastDay + 'T00:00:00Z');
  let years = b.getUTCFullYear() - a.getUTCFullYear(), months = b.getUTCMonth() - a.getUTCMonth(), days = b.getUTCDate() - a.getUTCDate() + 1;
  if (days < 0) { months--; days += new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), 0)).getUTCDate(); }
  if (months < 0) { years--; months += 12; }
  const served = years + months / 12 + days / 365;
  const pct = emp.salaryStructure && emp.salaryStructure.basicPct ? emp.salaryStructure.basicPct : s.structure.basicPct;
  const basic = Math.round(monthlyGrossAmount * pct / 100);
  if (served < gr.minYears) return { eligible: false, years, months, days, basic, amount: 0, note: `Not due: ${years} year(s) ${months} month(s) of service, gratuity needs ${gr.minYears}.` };
  const counted = years + (months > 6 || (months === 6 && days > 0) ? 1 : 0);
  const amount = Math.min(gr.cap, Math.round(basic * gr.daysPerYear / gr.divisor * counted));
  return { eligible: true, years, months, days, counted, basic, amount, note: `${counted} year(s) × basic ₹${basic.toLocaleString('en-IN')} × ${gr.daysPerYear}/${gr.divisor}${amount === gr.cap ? ' (capped)' : ''}.${gr.verified ? '' : ' Needs statutory verification.'}` };
}

/** Basic as a share of gross for this person: their own structure, else the company split. */
const basicPctOf = (s, emp) => (emp && emp.salaryStructure && emp.salaryStructure.basicPct) || s.structure.basicPct;

module.exports = { upTo, basicPctOf, gratuityFor, esiPeriodStart, absencesFor, getSettings, statutoryNotes, computeRun, journal, monthlyGross, loanBalances, daysIn, DEFAULT_PT, emiFor };
