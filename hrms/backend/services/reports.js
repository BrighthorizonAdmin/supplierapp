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
const { getPolicy, baseFor } = require('./leavePolicy');
const P = require('./payrollCalc');

const NAMES = { headcount: 'Headcount', leave: 'Leave utilisation', attendance: 'Attendance', turnover: 'Turnover', recruitment: 'Recruitment', payroll: 'Payroll summary', joiners: 'Joiners and leavers', grade: 'Grade and type', tenure: 'Tenure', overtime: 'Overtime', liability: 'Leave liability', sources: 'Hiring sources', helpdesk: 'Helpdesk' };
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
const MODULE = { payroll: 'payroll', liability: 'payroll', recruitment: 'recruitment', sources: 'recruitment', helpdesk: 'helpdesk' };
module.exports = { NAMES, MANAGER_OK, MODULE, attendanceTrend, build: async (key, opts = {}) => BUILD[key](opts), csv };
