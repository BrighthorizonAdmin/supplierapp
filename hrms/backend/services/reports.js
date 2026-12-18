/** HR reports built from MongoDB (for scheduled emails). The same columns as the Reports screen's downloads. */
const Employee = require('../models/Employee');
const LeaveRequest = require('../models/LeaveRequest');
const Attendance = require('../models/Attendance');
const EmployeeExit = require('../models/EmployeeExit');
const Candidate = require('../models/Candidate');
const RecruitmentJob = require('../models/RecruitmentJob');
const Interview = require('../models/Interview'); // HR-118: funnel
const Offer = require('../models/Offer');
const PayrollRun = require('../models/PayrollRun');
const Overtime = require('../models/Overtime');
const HelpdeskTicket = require('../models/HelpdeskTicket');
const WorkLog = require('../models/WorkLog');
const PerformanceReview = require('../models/PerformanceReview');
const ReviewCycle = require('../models/ReviewCycle');
const { getPolicy, baseFor } = require('./leavePolicy');
const P = require('./payrollCalc');

const NAMES = { headcount: 'Headcount', leave: 'Leave utilisation', attendance: 'Attendance', turnover: 'Turnover', recruitment: 'Recruitment', payroll: 'Payroll summary', joiners: 'Joiners and leavers', grade: 'Grade and type', tenure: 'Tenure', overtime: 'Overtime', liability: 'Leave liability', lop: 'Loss of pay by employee', sources: 'Hiring sources', helpdesk: 'Helpdesk', funnel: 'Recruitment funnel', timetofill: 'Time to fill', probation: 'Probation completion', activity: 'Activity summary', reviews: 'Review completion' };
const today = () => new Date().toLocaleDateString('en-CA');
const iso = d => (d ? new Date(d).toISOString().slice(0, 10) : '');
const active = () => Employee.find({ isActive: true, status: { $ne: 'Exited' } }).lean();
const nameOf = async ids => new Map((await Employee.find({ _id: { $in: ids } }, 'name designation department').lean()).map(e => [String(e._id), e]));

const BUILD = {
  async headcount() { const m = new Map(); (await active()).forEach(e => { const k = `${e.department}|${e.office}`; m.set(k, (m.get(k) || 0) + 1); }); return [['Department', 'Location', 'Employees'], ...[...m].sort().map(([k, n]) => [...k.split('|'), n])]; },
  // HR-117: from each active person's balance (pro-rated joiners, custom quotas, carry-forward, comp-off earned), so the
  // report matches the Leave page and the ledger; switched-off types are left out; types without a balance show days used
  async leave(opts = {}) {
    const y = +(opts.year || today().slice(0, 4)), { balanceFor } = require('../controllers/managerTimeController'), t = new Map(), order = [];
    for (const e of await Employee.find({ isActive: true, status: { $ne: 'Exited' } }, 'leaveOverrides dateOfJoining')) {
      for (const b of await balanceFor(e, y)) { if (!t.has(b.type)) { t.set(b.type, { ent: 0, used: 0, limited: b.total != null }); order.push(b.type); } const r = t.get(b.type); r.ent += b.total || 0; r.used += b.used || 0; }
    }
    const r1 = n => Math.round(n * 10) / 10;
    return [['Leave type', 'Entitled days', 'Used days', 'Utilisation %'], ...order.map(k => { const r = t.get(k); return [k, r.limited ? r1(r.ent) : '—', r1(r.used), r.limited && r.ent ? Math.round(r.used / r.ent * 100) : '']; })];
  },
  async attendance() {
    const from = new Date(Date.now() - 30 * 86400000).toLocaleDateString('en-CA'), rows = await Attendance.find({ date: { $gte: from } }).sort({ date: 1 }).lean(), n = await nameOf(rows.map(r => r.employee));
    return [['Employee', 'Date', 'Check-in', 'Check-out', 'Break (min)', 'Worked (min)', 'Status'], ...rows.map(a => [(n.get(String(a.employee)) || {}).name, a.date, a.checkIn || '', a.checkOut || '', a.breakMinutes || 0, a.workedMinutes || 0, a.status])];
  },
  // HR-117 (decided 18 Dec 2026): per month, leavers (completed exits by last working day) ÷ average headcount
  // ((start + end of month) ÷ 2), voluntary / involuntary, the year's figure, then the leavers. Rejected / withdrawn exits are left out.
  async turnover(opts = {}) {
    const y = +(opts.year || today().slice(0, 4)), last = y === +today().slice(0, 4) ? +today().slice(5, 7) : 12;
    const exits = await EmployeeExit.find({ status: 'Completed' }).lean(), lwd = new Map(exits.map(x => [String(x.employee), x.lastWorkingDay]));
    const emps = await Employee.find({}, 'name department designation dateOfJoining isActive status exitedAt').lean();
    const left = e => lwd.get(String(e._id)) || (e.exitedAt ? iso(e.exitedAt) : (e.isActive === false || e.status === 'Exited' ? '0000-00-00' : ''));
    const onRoll = d => emps.filter(e => e.dateOfJoining && iso(e.dateOfJoining) <= d && !(left(e) && left(e) < d)).length; // left on d still counts that day
    const VOL = ['Resignation'], INV = ['Termination', 'Absconding'], pct = (a, b) => (b ? Math.round(a / b * 1000) / 10 : '');
    const rows = [], avgs = []; let total = 0, vol = 0, inv = 0;
    for (let m = 1; m <= last; m++) {
      const mm = `${y}-${String(m).padStart(2, '0')}`, first = `${mm}-01`, end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      const start = onRoll(first), fin = onRoll(end), avg = (start + fin) / 2, lv = exits.filter(x => x.lastWorkingDay >= first && x.lastWorkingDay <= end);
      const v = lv.filter(x => VOL.includes(x.type)).length, iv = lv.filter(x => INV.includes(x.type)).length;
      rows.push([mm, start, fin, avg, lv.length, v, iv, lv.length - v - iv, pct(lv.length, avg)]); avgs.push(avg); total += lv.length; vol += v; inv += iv;
    }
    const yAvg = avgs.length ? avgs.reduce((a, b) => a + b, 0) / avgs.length : 0, n = await nameOf(exits.map(r => r.employee));
    const leavers = exits.filter(x => String(x.lastWorkingDay).startsWith(String(y))).sort((a, b) => a.lastWorkingDay.localeCompare(b.lastWorkingDay));
    return [[`Turnover ${y}`, 'Leavers ÷ average headcount'], ['Month', 'Headcount at start', 'Headcount at end', 'Average headcount', 'Leavers', 'Voluntary', 'Involuntary', 'Other', 'Turnover %'], ...rows,
      [`${y} total`, '', '', Math.round(yAvg * 10) / 10, total, vol, inv, total - vol - inv, pct(total, yAvg)], [],
      ['Employee', 'Designation', 'Department', 'Type', 'Last working day'], ...leavers.map(r => [(n.get(String(r.employee)) || {}).name, (n.get(String(r.employee)) || {}).designation, (n.get(String(r.employee)) || {}).department, r.type, r.lastWorkingDay])];
  },
  async recruitment() { const c = await Candidate.find().lean(), j = new Map((await RecruitmentJob.find().lean()).map(x => [String(x._id), x.title])); return [['Candidate', 'Opening', 'Source', 'Stage', 'Applied'], ...c.map(x => [x.name, j.get(String(x.job)) || '', x.source, x.stage, x.appliedOn])]; },
  // HR-117: totals from the frozen run; a run still in progress is worked out now (its stored totals are not final)
  async payroll() {
    const r = await PayrollRun.find().sort({ month: 1 }).lean(), out = [['Month', 'Employees', 'Gross', 'Net', 'Status']];
    for (const x of r) { const t = x.step >= 3 ? (x.totals || {}) : (await P.computeRun(x)).totals; out.push([x.month, t.employees ?? '', t.gross ?? '', t.net ?? '', x.step >= 5 ? 'Paid' : x.step >= 3 ? 'Frozen' : 'In progress (as of today)']); }
    return out;
  },
  // HR-117: joiners and leavers of the same year (default this year): joined in the year, completed exits with the last working day in it
  async joiners(opts = {}) {
    const y = String(opts.year || today().slice(0, 4)), e = await Employee.find({ dateOfJoining: { $gte: new Date(`${y}-01-01`), $lte: new Date(`${y}-12-31T23:59:59Z`) } }).lean();
    const x = (await EmployeeExit.find({ status: 'Completed' }).lean()).filter(r => String(r.lastWorkingDay).startsWith(y)), n = await nameOf(x.map(r => r.employee)), t = today();
    return [['Employee', 'Department', 'Joined / left', 'Status'], ...e.sort((a, b) => iso(a.dateOfJoining).localeCompare(iso(b.dateOfJoining))).map(r => [r.name, r.department, iso(r.dateOfJoining), iso(r.dateOfJoining) > t ? 'Joining' : 'Joined']),
      ...x.sort((a, b) => a.lastWorkingDay.localeCompare(b.lastWorkingDay)).map(r => [(n.get(String(r.employee)) || {}).name, (n.get(String(r.employee)) || {}).department, r.lastWorkingDay, `Left (${r.type})`])];
  },
  async grade() { return [['Employee', 'Department', 'Grade', 'Employment type'], ...(await active()).map(e => [e.name, e.department, e.grade, e.employmentType])]; },
  async tenure() { const now = Date.now(); return [['Employee', 'Department', 'Joined', 'Tenure (years)'], ...(await active()).map(e => [e.name, e.department, iso(e.dateOfJoining), ((now - new Date(e.dateOfJoining).getTime()) / (365.25 * 86400000)).toFixed(1)])]; },
  // HR-052: with a month, a per-person summary (amounts for HR and Admin) and that month's claims; without one (scheduled
  // reports), every claim as before
  async overtime(opts = {}) {
    const f = opts.month ? { date: { $gte: `${opts.month}-01`, $lte: `${opts.month}-31` } } : {};
    const o = await Overtime.find(f).sort({ date: -1 }).lean(), n = await nameOf(o.map(r => r.employee));
    const detail = [['Employee', 'Date', 'Hours', 'Status', 'Comp-off days', 'Reason'], ...o.map(r => [(n.get(String(r.employee)) || {}).name, r.date, r.hours, r.status, r.compDays || '', r.reason])];
    if (!opts.month) return detail;
    const r = await require('./overtimeReport').build({ month: opts.month, withPay: !!opts.hr });
    const head = ['Employee', 'Employee ID', 'Department', 'Paid hours', 'Comp-off hours', 'Comp-off days', 'Pending hours', 'Rejected claims', ...(opts.hr ? ['Amount (₹)', 'Amount from', 'Note'] : [])];
    return [[`Overtime ${opts.month}`], head, ...r.items.map(x => [x.name, x.employeeId, x.department, x.paidHours, x.compHours, x.compDays, x.pendingHours, x.rejected, ...(opts.hr ? [x.amount, x.amountFrom, x.note] : [])]),
      ['Total', '', '', r.totals.paidHours, r.totals.compHours, r.totals.compDays, r.totals.pendingHours, r.totals.rejected, ...(opts.hr ? [r.totals.amount, '', ''] : [])], [], ['Claims'], ...detail];
  },
  // HR-061: one month (default this month); from the payslips once the run is frozen
  async lop(opts = {}) {
    const r = await require('./lopReport').build({ month: opts.month || today().slice(0, 7) });
    return [[`Loss of pay ${r.month}`, r.payroll.frozen ? 'from the payslips' : 'estimate by the payroll engine', r.note],
      ['Employee', 'Employee ID', 'Department', 'LOP leave days', 'Leave requests', 'Absence days', 'Absence dates', 'HR-entered days', 'Before joining / after leaving', 'Total LOP days', 'Paid days', 'LOP amount', 'Check'],
      ...r.items.map(x => [x.name, x.employeeId, x.department, x.lopLeaveDays ?? '', x.leaveRequests, x.absenceDays, x.absenceDates.join(' '), x.hrDays ?? '', x.notEmployedDays ?? '', x.lopDays, x.paidDays, x.amount, x.check]),
      ['Total', '', '', r.totals.lopLeaveDays, '', r.totals.absenceDays, '', r.totals.hrDays, '', r.totals.lopDays, '', r.totals.amount]];
  },
  async liability() {
    const { balanceFor } = require('../controllers/managerTimeController'), s = await P.getSettings(), y = +today().slice(0, 4), out = [['Employee', 'Department', 'Earned leave left', 'Basic per day', 'Liability']];
    for (const e of await Employee.find({ isActive: true, status: { $ne: 'Exited' } })) {
      const g = await P.monthlyGross(e, today().slice(0, 7)); if (!g) continue;
      const bal = ((await balanceFor(e, y)).find(b => b.type === 'Earned leave') || { remaining: 0 }).remaining, perDay = Math.round(P.upTo(g, today().slice(0, 7), +today().slice(8, 10)).rate * P.basicPctOf(s, e) / 100 / 26);
      out.push([e.name, e.department, bal, perDay, Math.round(bal * perDay)]);
    }
    return out;
  },
  async sources() { const c = await Candidate.find().lean(), m = new Map(); c.forEach(x => { const r = m.get(x.source) || [0, 0]; r[0]++; if (x.stage === 'Hired') r[1]++; m.set(x.source, r); }); return [['Source', 'Candidates', 'Hired'], ...[...m].map(([s, [a, b]]) => [s, a, b])]; },
  // HR-118: recruitment funnel per opening (candidates who reached each stage)
  async funnel() {
    // HR-118: the furthest stage each candidate reached – from the stage history (HR-099), their interviews and offers – so a
    // candidate rejected after an interview still counts for Applied, Screening and Interview
    const jobs = await RecruitmentJob.find({ status: { $nin: ['Pending approval', 'Rejected'] } }).lean(), c = await Candidate.find({}, 'job stage history').lean();
    const ORDER = ['Applied', 'Screening', 'Interview', 'Offer', 'Hired'];
    const ivs = new Set((await Interview.find({}, 'candidate').lean()).map(x => String(x.candidate))), ofs = new Set((await Offer.find({}, 'candidate').lean()).map(x => String(x.candidate)));
    const top = x => Math.max(ORDER.indexOf(x.stage), ...(x.history || []).map(h => ORDER.indexOf(h.to || '')), ivs.has(String(x._id)) ? 2 : 0, ofs.has(String(x._id)) ? 3 : 0, 0);
    return [['Opening', 'Status', ...ORDER, 'Rejected', 'Conversion % (hired ÷ applied)'], ...jobs.map(j => { const mine = c.filter(x => String(x.job) === String(j._id)), hired = mine.filter(x => x.stage === 'Hired').length;
      return [j.title, j.status, ...ORDER.map((st, k) => k === 4 ? hired : mine.filter(x => top(x) >= k).length), mine.filter(x => x.stage === 'Rejected').length, mine.length ? Math.round(hired / mine.length * 1000) / 10 : '']; })];
  },
  // HR-118: time to fill = days from the opening going live to each hire
  async timetofill() {
    const c = await Candidate.find({ stage: 'Hired', hiredOn: { $ne: null } }).lean(), j = new Map((await RecruitmentJob.find().lean()).map(x => [String(x._id), x]));
    const rows = c.map(x => { const o = j.get(String(x.job)) || {}; const d = o.postedOn && x.hiredOn ? Math.round((Date.parse(x.hiredOn) - Date.parse(o.postedOn)) / 86400000) : ''; return [o.title || '', x.name, x.source, o.postedOn || '', x.hiredOn, d]; });
    const days = rows.map(r => r[5]).filter(v => v !== ''), avg = days.length ? Math.round(days.reduce((a, b) => a + b, 0) / days.length) : '';
    return [['Opening', 'Hired candidate', 'Source', 'Posted', 'Hired', 'Days to fill'], ...rows, ['Average', '', '', '', '', avg]];
  },
  // HR-118: probation completion (people on probation, when it ends, and whether it is overdue for a decision)
  async probation() {
    const t = today();
    return [['Employee', 'Department', 'Joined', 'Probation (months)', 'Ends', 'Days left', 'Status'], ...(await Employee.find({ isActive: true, status: 'Probation' }).lean()).map(e => {
      const end = require('./dashboard').probationEnd(e), left = Math.round((Date.parse(end) - Date.parse(t)) / 86400000); // HR-118: an extended probation keeps its new end
      return [e.name, e.department, iso(e.dateOfJoining), e.probationEnd ? `${e.probationMonths ?? 6} (extended to ${e.probationEnd})` : e.probationMonths ?? 6, end, left, left < 0 ? 'Overdue for a decision' : left <= 14 ? 'Due within 2 weeks' : 'In probation'];
    })];
  },
  // HR-118: activity summary from timesheets, last 30 days
  async activity() {
    const from = new Date(Date.now() - 30 * 86400000).toLocaleDateString('en-CA'), w = await WorkLog.find({ date: { $gte: from }, status: { $ne: 'Rejected' } }, 'employee hours status date').lean() /* HR-118: rejected hours are not logged hours (as HR-055) */, n = await nameOf(w.map(x => x.employee)), m = new Map();
    w.forEach(x => { const k = String(x.employee), r = m.get(k) || { days: new Set(), h: 0, ap: 0, pend: 0 }; r.days.add(x.date); r.h += x.hours; if (x.status === 'Approved') r.ap += x.hours; if (x.status === 'Submitted') r.pend += x.hours; m.set(k, r); });
    return [['Employee', 'Department', 'Days logged', 'Hours logged', 'Hours approved', 'Hours waiting', 'Average hours a day'], ...[...m].map(([k, r]) => [(n.get(k) || {}).name, (n.get(k) || {}).department, r.days.size, Math.round(r.h * 10) / 10, Math.round(r.ap * 10) / 10, Math.round(r.pend * 10) / 10, Math.round(r.h / r.days.size * 10) / 10])];
  },
  // HR-118: review completion per cycle and person, from the review records
  async reviews() {
    const cycles = (await ReviewCycle.find().sort({ createdAt: -1 }).lean()).map(c => c.name);
    const rows = await PerformanceReview.find({ cycle: { $in: cycles } }).lean(), n = await nameOf(rows.flatMap(r => [r.employee, r.reviewer]).filter(Boolean));
    const out = [['Cycle', 'Employee', 'Department', 'Reviewer', 'Status', 'Self rating', 'Manager rating', 'Completed on']];
    for (const c of cycles) {
      const mine = rows.filter(r => r.cycle === c).sort((a, b) => String((n.get(String(a.employee)) || {}).name).localeCompare(String((n.get(String(b.employee)) || {}).name)));
      mine.forEach(r => out.push([c, (n.get(String(r.employee)) || {}).name, (n.get(String(r.employee)) || {}).department, r.reviewer ? (n.get(String(r.reviewer)) || {}).name : 'HR', r.status, r.selfRating || '', r.managerRating || '', r.reviewedAt ? iso(r.reviewedAt) : '']));
      const done = mine.filter(r => r.status === 'Completed').length;
      out.push([c, 'Total', '', '', `${done} of ${mine.length} completed (${mine.length ? Math.round(done / mine.length * 100) : 0}%)`, `${mine.filter(r => r.status !== 'Self-assessment').length} self-assessments`, '', '']);
    }
    return out;
  },
  // HR works the HR queue only; Admin sees every queue
  // HR-118: age of an open request to today; of a resolved or closed one up to when it was resolved / closed; whether it ran late
  async helpdesk({ admin }) {
    const t = await HelpdeskTicket.find(admin ? {} : { queue: 'HR' }).sort({ createdAt: -1 }).lean(), d = today(), days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
    return [['Request', 'Category', 'Priority', 'Status', 'Created', 'Resolved / closed', 'Age (days)', 'Resolve by', 'Late', 'Escalated'], ...t.map(x => {
      const c = iso(x.createdAt), done = ['Resolved', 'Closed'].includes(x.status) ? iso(x.resolvedAt || x.closedAt || x.updatedAt) : '', end = done || d;
      return [x.ticketId, x.category, x.priority, x.status, c, done, days(c, end), x.dueDate, x.dueDate && end > x.dueDate ? 'Yes' : 'No', x.escalatedAt ? 'Yes' : 'No'];
    })];
  },
};
// text a person typed must not run as a formula when the file is opened in Excel
const cell = v => { const s = String(v ?? ''); return typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? "'" + s : s; };
const csv = rows => '﻿' + rows.map(r => r.map(v => `"${cell(v).replace(/"/g, '""')}"`).join(',')).join('\r\n') + '\r\n';

/** Attendance % for the last `n` months: days present (a half day counts half) ÷ recorded working days, without leave, holidays and weekly offs. */
async function attendanceTrend(n = 6) {
  const now = new Date(), months = Array.from({ length: n }, (_, i) => new Date(now.getFullYear(), now.getMonth() - (n - 1 - i), 1).toLocaleDateString('en-CA').slice(0, 7));
  const rows = await Attendance.aggregate([{ $match: { date: { $gte: months[0] + '-01', $lte: today() }, status: { $in: ['Present', 'Late', 'Half day', 'Absent'] } } },
    { $group: { _id: { $substrBytes: ['$date', 0, 7] }, days: { $sum: 1 }, present: { $sum: { $switch: { branches: [{ case: { $in: ['$status', ['Present', 'Late']] }, then: 1 }, { case: { $eq: ['$status', 'Half day'] }, then: 0.5 }], default: 0 } } } } }]);
  return months.map(m => { const r = rows.find(x => x._id === m); return { month: m, days: r ? r.days : 0, pct: r ? Math.round(r.present / r.days * 1000) / 10 : null }; });
}

/** Reports with one row per person, or pay: emailed to HR and Admin logins only. The others can also go to managers. */
const MANAGER_OK = ['headcount', 'leave', 'sources'];
/** The module each report belongs to, when Admin can switch that module off for a role. */
const MODULE = { payroll: 'payroll', liability: 'payroll', lop: 'payroll', recruitment: 'recruitment', sources: 'recruitment', funnel: 'recruitment', timetofill: 'recruitment', helpdesk: 'helpdesk' };

/** HR-119: KPI definitions with their current value, computed from the database. */
async function kpis() {
  const t = today(), yearAgo = new Date(Date.now() - 365 * 86400000).toLocaleDateString('en-CA');
  const head = await Employee.countDocuments({ isActive: true, status: { $ne: 'Exited' } });
  const left = await EmployeeExit.countDocuments({ status: 'Completed', lastWorkingDay: { $gte: yearAgo, $lte: t } });
  const trend = await attendanceTrend(2), att = trend.filter(x => x.pct !== null).slice(-1)[0];
  const lv = await BUILD.leave(), lvRows = lv.slice(1).filter(r => typeof r[1] === 'number'), lvUse = lvRows.reduce((a, r) => a + r[2], 0), lvEnt = lvRows.reduce((a, r) => a + r[1], 0); // HR-117: types with a balance only
  const ttf = await BUILD.timetofill(), avgFill = ttf[ttf.length - 1][5];
  const open = (await RecruitmentJob.find({ status: 'Open' }, 'openings').lean()).reduce((a, j) => a + j.openings, 0);
  const tk = await HelpdeskTicket.find({ status: { $nin: ['Resolved', 'Closed'] } }, 'dueDate').lean(), late = tk.filter(x => x.dueDate && x.dueDate < t).length;
  const pr = (await BUILD.probation()).slice(1), prOver = pr.filter(r => r[6] === 'Overdue for a decision').length;
  const cyc = await ReviewCycle.findOne().sort({ createdAt: -1 }).lean(), cs = cyc ? await require('../controllers/performanceController').cycleStats(cyc.name) : null;
  const K = (name, value, unit, definition, owner, frequency) => ({ name, value, unit, definition, owner, frequency });
  return [
    K('Headcount', head, 'people', 'Active employees (not exited) today', 'HR', 'Daily'),
    K('Attrition %', head ? Math.round(left / head * 1000) / 10 : 0, '%', 'Exits completed in the last 12 months ÷ current headcount × 100', 'HR / Management', 'Monthly'),
    K('Attendance %', att ? att.pct : null, '%', 'Days present (half day = ½) ÷ recorded working days, latest month with attendance', 'HR / Managers', 'Daily'),
    K('Leave utilisation %', lvEnt ? Math.round(lvUse / lvEnt * 100) : 0, '%', 'Leave days used this year ÷ days entitled, all leave types', 'HR', 'Monthly'),
    K('Average time to fill', avgFill === '' ? null : avgFill, 'days', 'Days from an opening going live to the hire, averaged over hired candidates', 'HR / Hiring managers', 'Monthly'),
    K('Open positions', open, 'openings', 'Openings still to fill across Open job postings', 'HR', 'Weekly'),
    K('Helpdesk SLA breaches', tk.length ? Math.round(late / tk.length * 100) : 0, '%', 'Open requests past their resolve-by date ÷ open requests × 100', 'HR / Admin', 'Daily'),
    K('Probations overdue', prOver, 'people', 'People still on probation after its end date (no decision recorded)', 'Managers / HR', 'Weekly'),
    { ...K('Review completion %', cs ? cs.pct : null, '%', `Reviews completed by the reviewer ÷ reviews in the newest cycle${cyc ? ` (${cyc.name})` : ''} × 100`, 'HR / Managers', 'Weekly'), cycle: cyc ? cyc.name : null, completed: cs ? cs.completed : 0, total: cs ? cs.total : 0, selfDone: cs ? cs.selfDone : 0 },
  ];
}
module.exports = { kpis, NAMES, MANAGER_OK, MODULE, attendanceTrend, build: async (key, opts = {}) => BUILD[key](opts), csv };
