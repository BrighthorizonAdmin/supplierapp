import { getDB } from '../store/store.js';
import { DEPTS, LOCS, MON, TODAY } from '../data/constants.js';
import { daysBetween, fmtMY } from './format.js';
import { leaveLiability, lvDays, runTotals } from './hr.js';
import { exportAllAttendance } from './attendance.js';
import { tkActive, tkDue } from './helpdesk.js';
import { jobOf } from './recruit.js';
import { downloadCSV } from './csv.js';
import { toast } from './ui.js';

export const tenureYears = e => { const [m, y] = (e.j || fmtMY(TODAY.slice(0, 7))).split(' '); return Math.max(0, (+TODAY.slice(0, 4) + (+TODAY.slice(5, 7) - 1) / 12) - (+y + MON.indexOf(m) / 12)); };
export const TENURE = [['Under 1 year', 0, 1], ['1–3 years', 1, 3], ['3–5 years', 3, 5], ['5+ years', 5, 99]];
export const KPI_DEFS = [['Headcount', 'Active employees (not exited) on the report date', 'HR', 'Daily'], ['Attrition %', 'Leavers in period ÷ average headcount in period × 100', 'HR / Management', 'Monthly'], ['Attendance %', 'Days present or WFH ÷ working days, excluding approved leave', 'HR / Managers', 'Daily'], ['Leave liability', 'Unused earned leave × (basic ÷ 26)', 'HR / Finance', 'Monthly'], ['Overtime cost', 'Approved hours × (gross ÷ 30 ÷ 9) × 1.5', 'HR / Finance', 'Monthly'], ['Time to fill', 'Days from opening approved to offer accepted', 'Talent acquisition', 'Monthly'], ['Helpdesk SLA %', 'Requests resolved within target ÷ requests resolved', 'HR', 'Weekly']];
export const REP_NAMES = { headcount: 'Headcount', leave: 'Leave utilisation', attendance: 'Attendance', turnover: 'Turnover', recruitment: 'Recruitment', payroll: 'Payroll summary', grade: 'Grade and type', tenure: 'Tenure', overtime: 'Overtime', liability: 'Leave liability', sources: 'Hiring sources', helpdesk: 'Helpdesk ageing' };
export function leaveUtil() { const db = getDB(), n = db.emp.filter(e => e.st !== 'Exited').length; return db.leavePolicy.map(p => [p.t, p.days * n, Math.round(p.base * n + db.leaves.filter(l => l.type === p.t && l.status === 'Approved' && l.from.startsWith(TODAY.slice(0, 4))).reduce((a, l) => a + lvDays(l), 0))]); }

const DB = () => getDB();
export const REPORTS = {
  headcount: () => [['Department', 'Location', 'Employees'], ...DEPTS.flatMap(d => LOCS.map(l => [d, l, DB().emp.filter(e => e.st !== 'Exited' && e.dep === d && e.loc === l).length])).filter(r => r[2])],
  leave: () => [['Leave type', 'Entitled days', 'Used days', 'Utilisation %'], ...leaveUtil().map(([t, ent, used]) => [t, ent, used, Math.round(used / Math.max(1, ent) * 100)])],
  attendance: () => exportAllAttendance(),
  turnover: () => [['Employee', 'Designation', 'Type', 'Last working day', 'Status'], ...DB().exits.map(x => [x.name, x.des, x.type, x.lwd, x.status])],
  recruitment: () => [['Candidate', 'Opening', 'Source', 'Stage', 'Applied'], ...DB().cands.map(c => [c.name, jobOf(c.job).title, c.src, c.stage, c.applied])],
  payroll: () => [['Month', 'Employees', 'Gross', 'Net', 'Status'], ...DB().payruns.slice().sort((a, b) => a.ym.localeCompare(b.ym)).map(r => { const t = runTotals(r); return [fmtMY(r.ym), t.n, t.g, t.net, r.step >= 5 ? 'Paid' : 'In progress']; })],
  joiners: () => [['Employee', 'Department', 'Joined', 'Status'], ...DB().emp.filter(e => (e.j || '').endsWith(TODAY.slice(0, 4))).map(e => [e.name, e.dep, e.j, e.st]), ...DB().exits.filter(x => x.status === 'Completed').map(x => [x.name, x.dep, 'Left ' + x.lwd, 'Exited'])],
  grade: () => [['Employee', 'Department', 'Grade', 'Employment type'], ...DB().emp.filter(e => e.st !== 'Exited').map(e => [e.name, e.dep, e.grade, e.type])],
  tenure: () => [['Employee', 'Department', 'Joined', 'Tenure (years)'], ...DB().emp.filter(e => e.st !== 'Exited').map(e => [e.name, e.dep, e.j, tenureYears(e).toFixed(1)])],
  overtime: () => [['Employee', 'Date', 'Hours', 'Status', 'Reason'], ...DB().ot.map(o => [o.name, o.date, o.hrs, o.status, o.reason])],
  liability: () => [['Employee', 'Department', 'Earned leave left', 'Basic per day', 'Liability'], ...leaveLiability().map(x => [x.e.name, x.e.dep, x.bal, x.perDay, x.amt])],
  sources: () => [['Source', 'Candidates', 'Hired'], ...[...new Set(DB().cands.map(c => c.src))].map(s => [s, DB().cands.filter(c => c.src === s).length, DB().cands.filter(c => c.src === s && c.stage === 'Hired').length])],
  helpdesk: () => [['Request', 'Priority', 'Status', 'Created', 'Age (days)', 'Resolve by'], ...DB().tickets.map(t => [t.id, t.pri, t.status, t.created, daysBetween(t.created, TODAY), tkDue(t)])]
};
export const exportReport = k => { downloadCSV(`${k}-report.csv`, REPORTS[k]()); toast(`Downloaded ${k}-report.csv`); };
