import { getDB } from '../store/store.js';
import { MON, TODAY } from '../data/constants.js';
import { fmtMY } from './format.js';
import { lvDays } from './hr.js';
import { toast } from './ui.js';
import { reportsApi } from '../api/services.js';
import { errorText } from '../api/client.js';
import { saveResponse } from './docs.js';

export const tenureYears = e => { const [m, y] = (e.j || fmtMY(TODAY.slice(0, 7))).split(' '); return Math.max(0, (+TODAY.slice(0, 4) + (+TODAY.slice(5, 7) - 1) / 12) - (+y + MON.indexOf(m) / 12)); };
export const TENURE = [['Under 1 year', 0, 1], ['1–3 years', 1, 3], ['3–5 years', 3, 5], ['5+ years', 5, 99]];
export const KPI_DEFS = [['Headcount', 'Active employees (not exited) on the report date', 'HR', 'Daily'], ['Attrition %', 'Leavers in period ÷ average headcount in period × 100', 'HR / Management', 'Monthly'], ['Attendance %', 'Days present or WFH ÷ working days, excluding approved leave', 'HR / Managers', 'Daily'], ['Leave liability', 'Unused earned leave × (basic ÷ 26)', 'HR / Finance', 'Monthly'], ['Overtime cost', 'Approved hours × (gross ÷ 30 ÷ 9) × 1.5', 'HR / Finance', 'Monthly'], ['Time to fill', 'Days from opening approved to offer accepted', 'Talent acquisition', 'Monthly'], ['Helpdesk SLA %', 'Requests resolved within target ÷ requests resolved', 'HR', 'Weekly']];
export const REP_NAMES = { headcount: 'Headcount', leave: 'Leave utilisation', attendance: 'Attendance', turnover: 'Turnover', recruitment: 'Recruitment', payroll: 'Payroll summary', grade: 'Grade and type', tenure: 'Tenure', overtime: 'Overtime', liability: 'Leave liability', lop: 'Loss of pay by employee', sources: 'Hiring sources', funnel: 'Recruitment funnel', timetofill: 'Time to fill', probation: 'Probation completion', activity: 'Activity summary', reviews: 'Review completion', helpdesk: 'Helpdesk ageing' };
export function leaveUtil() { const db = getDB(), n = db.emp.filter(e => e.st !== 'Exited').length; return db.leavePolicy.map(p => [p.t, p.days * n, Math.round(p.base * n + db.leaves.filter(l => l.type === p.t && l.status === 'Approved' && l.from.startsWith(TODAY.slice(0, 4))).reduce((a, l) => a + lvDays(l), 0))]); }

// every report is built on the server from MongoDB: GET /api/reports/:key.csv (HR, Admin)
export const exportReport = (k, month) => reportsApi.download(k, month).then(res => saveResponse(res, `${k}${month ? '-' + month : ''}-report.csv`)).then(n => toast(`Downloaded ${n || k + '-report.csv'}`)).catch(err => toast(errorText(err)));
