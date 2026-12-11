/** HR reports built from MongoDB (for scheduled emails). The same columns as the Reports screen's downloads. */
const Employee = require('../models/Employee');
const LeaveRequest = require('../models/LeaveRequest');
const Attendance = require('../models/Attendance');
const EmployeeExit = require('../models/EmployeeExit');
const Candidate = require('../models/Candidate');
const RecruitmentJob = require('../models/RecruitmentJob');
const PayrollRun = require('../models/PayrollRun');
const Overtime = require('../models/Overtime');
const HelpdeskTicket = require('../models/HelpdeskTicket');
const WorkLog = require('../models/WorkLog');
const PerformanceReview = require('../models/PerformanceReview');
const ReviewCycle = require('../models/ReviewCycle');
const { getPolicy, baseFor } = require('./leavePolicy');
const P = require('./payrollCalc');

const NAMES = { headcount: 'Headcount', leave: 'Leave utilisation', attendance: 'Attendance', turnover: 'Turnover', recruitment: 'Recruitment', payroll: 'Payroll summary', joiners: 'Joiners and leavers', grade: 'Grade and type', tenure: 'Tenure', overtime: 'Overtime', liability: 'Leave liability', sources: 'Hiring sources', helpdesk: 'Helpdesk', funnel: 'Recruitment funnel', timetofill: 'Time to fill', probation: 'Probation completion', activity: 'Activity summary', reviews: 'Review completion' };
const today = () => new Date().toLocaleDateString('en-CA');
const iso = d => (d ? new Date(d).toISOString().slice(0, 10) : '');
const active = () => Employee.find({ isActive: true, status: { $ne: 'Exited' } }).lean();
const nameOf = async ids => new Map((await Employee.find({ _id: { $in: ids } }, 'name designation department').lean()).map(e => [String(e._id), e]));

const BUILD = {
  async headcount() { const m = new Map(); (await active()).forEach(e => { const k = `${e.department}|${e.office}`; m.set(k, (m.get(k) || 0) + 1); }); return [['Department', 'Location', 'Employees'], ...[...m].sort().map(([k, n]) => [...k.split('|'), n])]; },
  async leave() {
    const n = (await active()).length, y = today().slice(0, 4), pol = await getPolicy();
    const used = await LeaveRequest.aggregate([{ $match: { status: 'Approved', from: { $gte: `${y}-01-01`, $lte: `${y}-12-31` } } }, { $group: { _id: '$type', d: { $sum: '$days' } } }]);
    return [['Leave type', 'Entitled days', 'Used days', 'Utilisation %'], ...pol.map(p => { const u = Math.round(baseFor(p, y) * n + ((used.find(x => x._id === p.type) || {}).d || 0)); const ent = p.days * n; return [p.type, ent, u, Math.round(u / Math.max(1, ent) * 100)]; })];
  },
  async attendance() {
    const from = new Date(Date.now() - 30 * 86400000).toLocaleDateString('en-CA'), rows = await Attendance.find({ date: { $gte: from } }).sort({ date: 1 }).lean(), n = await nameOf(rows.map(r => r.employee));
    return [['Employee', 'Date', 'Check-in', 'Check-out', 'Break (min)', 'Worked (min)', 'Status'], ...rows.map(a => [(n.get(String(a.employee)) || {}).name, a.date, a.checkIn || '', a.checkOut || '', a.breakMinutes || 0, a.workedMinutes || 0, a.status])];
  },
  async turnover() { const x = await EmployeeExit.find().lean(), n = await nameOf(x.map(r => r.employee)); return [['Employee', 'Designation', 'Type', 'Last working day', 'Status'], ...x.map(r => [(n.get(String(r.employee)) || {}).name, (n.get(String(r.employee)) || {}).designation, r.type, r.lastWorkingDay, r.status])]; },
  async recruitment() { const c = await Candidate.find().lean(), j = new Map((await RecruitmentJob.find().lean()).map(x => [String(x._id), x.title])); return [['Candidate', 'Opening', 'Source', 'Stage', 'Applied'], ...c.map(x => [x.name, j.get(String(x.job)) || '', x.source, x.stage, x.appliedOn])]; },
  async payroll() { const r = await PayrollRun.find().sort({ month: 1 }).lean(); return [['Month', 'Employees', 'Gross', 'Net', 'Status'], ...r.map(x => [x.month, (x.totals || {}).employees || '', (x.totals || {}).gross || '', (x.totals || {}).net || '', x.step >= 5 ? 'Paid' : x.step >= 3 ? 'Frozen' : 'In progress'])]; },
  async joiners() { const y = today().slice(0, 4), e = await Employee.find({ dateOfJoining: { $gte: new Date(`${y}-01-01`) } }).lean(), x = await EmployeeExit.find({ status: 'Completed' }).lean(), n = await nameOf(x.map(r => r.employee)); return [['Employee', 'Department', 'Joined / left', 'Status'], ...e.map(r => [r.name, r.department, iso(r.dateOfJoining), r.status]), ...x.map(r => [(n.get(String(r.employee)) || {}).name, (n.get(String(r.employee)) || {}).department, 'Left ' + r.lastWorkingDay, 'Exited'])]; },
  async grade() { return [['Employee', 'Department', 'Grade', 'Employment type'], ...(await active()).map(e => [e.name, e.department, e.grade, e.employmentType])]; },
  async tenure() { const now = Date.now(); return [['Employee', 'Department', 'Joined', 'Tenure (years)'], ...(await active()).map(e => [e.name, e.department, iso(e.dateOfJoining), ((now - new Date(e.dateOfJoining).getTime()) / (365.25 * 86400000)).toFixed(1)])]; },
  async overtime() { const o = await Overtime.find().sort({ date: -1 }).lean(), n = await nameOf(o.map(r => r.employee)); return [['Employee', 'Date', 'Hours', 'Status', 'Reason'], ...o.map(r => [(n.get(String(r.employee)) || {}).name, r.date, r.hours, r.status, r.reason])]; },
  async liability() {
    const { balanceFor } = require('../controllers/managerTimeController'), s = await P.getSettings(), y = +today().slice(0, 4), out = [['Employee', 'Department', 'Earned leave left', 'Basic per day', 'Liability']];
    for (const e of await Employee.find({ isActive: true, status: { $ne: 'Exited' } })) {
      const g = await P.monthlyGross(e, today().slice(0, 7)); if (!g) continue;
      const bal = ((await balanceFor(e, y)).find(b => b.type === 'Earned leave') || { remaining: 0 }).remaining, perDay = Math.round(g.amount * s.structure.basicPct / 100 / 26);
      out.push([e.name, e.department, bal, perDay, Math.round(bal * perDay)]);
    }
    return out;
  },
  async sources() { const c = await Candidate.find().lean(), m = new Map(); c.forEach(x => { const r = m.get(x.source) || [0, 0]; r[0]++; if (x.stage === 'Hired') r[1]++; m.set(x.source, r); }); return [['Source', 'Candidates', 'Hired'], ...[...m].map(([s, [a, b]]) => [s, a, b])]; },
  // HR-118: recruitment funnel per opening (candidates who reached each stage)
  async funnel() {
    const jobs = await RecruitmentJob.find({ status: { $nin: ['Pending approval', 'Rejected'] } }).lean(), c = await Candidate.find({}, 'job stage').lean();
    const ORDER = ['Applied', 'Screening', 'Interview', 'Offer', 'Hired'], reached = (x, s) => x.stage !== 'Rejected' && ORDER.indexOf(x.stage) >= ORDER.indexOf(s);
    return [['Opening', 'Status', ...ORDER, 'Rejected'], ...jobs.map(j => { const mine = c.filter(x => String(x.job) === String(j._id)); return [j.title, j.status, mine.length, ...ORDER.slice(1).map(s => mine.filter(x => reached(x, s)).length), mine.filter(x => x.stage === 'Rejected').length]; })];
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
      const d = new Date(e.dateOfJoining); d.setMonth(d.getMonth() + (e.probationMonths ?? 6)); const end = d.toISOString().slice(0, 10), left = Math.round((Date.parse(end) - Date.parse(t)) / 86400000);
      return [e.name, e.department, iso(e.dateOfJoining), e.probationMonths ?? 6, end, left, left < 0 ? 'Overdue for a decision' : left <= 14 ? 'Due within 2 weeks' : 'In probation'];
    })];
  },
  // HR-118: activity summary from timesheets, last 30 days
  async activity() {
    const from = new Date(Date.now() - 30 * 86400000).toLocaleDateString('en-CA'), w = await WorkLog.find({ date: { $gte: from } }, 'employee hours status date').lean(), n = await nameOf(w.map(x => x.employee)), m = new Map();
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
  async helpdesk({ admin }) { const t = await HelpdeskTicket.find(admin ? {} : { queue: 'HR' }).sort({ createdAt: -1 }).lean(), d = today(); return [['Request', 'Priority', 'Status', 'Created', 'Age (days)', 'Resolve by'], ...t.map(x => { const c = iso(x.createdAt); return [x.ticketId, x.priority, x.status, c, Math.round((Date.parse(d) - Date.parse(c)) / 86400000), x.dueDate]; })]; },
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
const MODULE = { payroll: 'payroll', liability: 'payroll', recruitment: 'recruitment', sources: 'recruitment', funnel: 'recruitment', timetofill: 'recruitment', helpdesk: 'helpdesk' };

/** HR-119: KPI definitions with their current value, computed from the database. */
async function kpis() {
  const t = today(), yearAgo = new Date(Date.now() - 365 * 86400000).toLocaleDateString('en-CA');
  const head = await Employee.countDocuments({ isActive: true, status: { $ne: 'Exited' } });
  const left = await EmployeeExit.countDocuments({ status: 'Completed', lastWorkingDay: { $gte: yearAgo, $lte: t } });
  const trend = await attendanceTrend(2), att = trend.filter(x => x.pct !== null).slice(-1)[0];
  const lv = await BUILD.leave(), lvRows = lv.slice(1), lvUse = lvRows.reduce((a, r) => a + r[2], 0), lvEnt = lvRows.reduce((a, r) => a + r[1], 0);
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
