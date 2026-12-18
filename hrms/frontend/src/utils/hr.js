// HR rules, ported from the original: who sees what, approvals, leave balances, salary and payslips.
// They read the current data and role from the store, like the original functions read DB and USER.
import { getDB, getRole, getUser } from '../store/store.js';
import { LEAVE_TYPES, TODAY, GROSS, HR_ACCESS, EMP_STATUS, MON, REMOVED_SCREENS } from '../data/constants.js';
import { daysBetween, addDays, monthsBetween, fmtMY } from './format.js';

const DB = () => getDB();
export const isHR = () => getRole() === 'admin' || getRole() === 'hr';
// screens of modules that Admin can switch off per role (Users & access); the server refuses those routes too
const ROUTE_MODULE = { 'hr-perf': 'performance', 'hr-shifts': 'shifts', 'hr-claims': 'claims', 'hr-onboard': 'onboarding', 'hr-assets': 'assets', 'hr-holidays': 'holidays', 'hr-payroll': 'payroll', 'hr-recruit': 'recruitment', 'hr-announce': 'announcements', 'hr-helpdesk': 'helpdesk', 'hr-data': 'data' };
// Employees > Documents tab and its letter templates: Admin, HR and managers
export const canUseTemplates = () => isHR() || getRole() === 'manager';
export const canOpen = id => !REMOVED_SCREENS.includes(id) && (!HR_ACCESS[id] || HR_ACCESS[id].includes(getRole())) && !(DB().modulesOff || []).includes(ROUTE_MODULE[id]) && !(DB().screensOff || []).includes(id);

/* ── employees ── */
export const empByName = n => DB().emp.find(e => e.name === n);
export const empById = id => DB().emp.find(e => e.id === id);
export const empNames = () => DB().emp.filter(e => e.st !== 'Exited').map(e => e.name);
// everyone below a manager, at any depth
export const reportsUnder = m => { const out = []; const walk = n => DB().emp.filter(e => e.mgr === n && !out.includes(e.name)).forEach(e => { out.push(e.name); walk(e.name); }); walk(m); return out; };
export function delegatedFor(n) { const u = getUser().name; return (DB().delegations || []).some(d => d.to === u && d.start <= TODAY && d.end >= TODAY && reportsUnder(d.from).includes(n)); }
// data scope: HR/Admin see all, a manager sees their reporting line, everyone sees themselves
export const inScope = n => isHR() || n === getUser().name || (getRole() === 'manager' && reportsUnder(getUser().name).includes(n));
export const canApproveFor = n => n !== getUser().name && (isHR() || (getRole() === 'manager' && reportsUnder(getUser().name).includes(n)) || delegatedFor(n));
// the person has no reporting manager: their requests go straight to HR (backend: selfServiceController hrDecide)
export const noManager = n => { const e = empByName(n); return !e || !e.mgr || e.mgr === '—'; };
// in the signed-in manager's reporting tree (direct or indirect)
export const inMyTeam = n => getRole() === 'manager' && n !== getUser().name && reportsUnder(getUser().name).includes(n);
// managers a person may report to: active people except themselves and anyone below them (no loops)
export const mgrOptions = e => { const below = e && e.name ? reportsUnder(e.name) : []; return empNames().filter(n => !e || (n !== e.name && !below.includes(n))); };
export const empDocs = e => e ? DB().docs.filter(d => d.emp === e.name) : [];
const dojFromLabel = j => { const m = /^([A-Za-z]{3})\s+(\d{4})$/.exec(String(j || '').trim()); return m && MON.includes(m[1]) ? `${m[2]}-${String(MON.indexOf(m[1]) + 1).padStart(2, '0')}-01` : ''; };
// fills in missing fields so every record matches the employee model (changes the record in place)
export const normEmp = e => {
  e.name = String(e.name || '').trim(); e.des = e.des || ''; e.dep = e.dep || ''; e.loc = e.loc || '';
  e.mgr = e.mgr && e.mgr !== e.name ? e.mgr : '—';
  if (!e.doj) e.doj = dojFromLabel(e.j) || TODAY;
  e.j = fmtMY(e.doj);
  if (!EMP_STATUS.includes(e.st)) e.st = 'Active';
  return e;
};

/* ── attendance / today ── */
export const onLeave = (n, iso) => DB().leaves.find(l => l.name === n && (l.status === 'Approved' || l.status === 'Pending') && l.from <= iso && l.to >= iso);
export const approvedLeaveOn = (n, iso) => DB().leaves.find(l => l.name === n && l.status === 'Approved' && l.from <= iso && l.to >= iso);

/* ── leave ── */
export const lvDays = l => (l.days != null ? l.days : daysBetween(l.from, l.to) + 1);
// [type, left, total] per leave type: only Approved leave is taken from the balance
// HR-065: the standard leave types plus the ones HR added and has not switched off
export const leaveTypes = () => [...new Set([...LEAVE_TYPES, ...(DB().leavePolicy || []).filter(p => p.active !== false).map(p => p.t)])];
// HRM-005: days of a quota credited so far this year (monthly: a twelfth on the 1st of each month from joining, as the server does)
const credited = (p, days, doj) => {
  if (p.credit !== 'Monthly') return days;
  const y = TODAY.slice(0, 4), m = +TODAY.slice(5, 7), j = doj && doj.slice(0, 4) === y ? +doj.slice(5, 7) : doj && doj.slice(0, 4) > y ? 13 : 1;
  return Math.round(days * Math.max(0, m - j + 1) / 12 * 100) / 100;
};
export const leaveBal = n => {
  // your own balance comes straight from the server (GET /api/leaves/mine), including any custom quota HR set
  if (n === getUser().name && DB().myBalance) return DB().myBalance.map(b => [b.type, b.remaining, b.total]);
  const e = empByName(n) || {}, ov = e.leaveOv || {}, yr = TODAY.slice(0, 4);
  return (DB().leavePolicy || []).filter(p => p.active !== false).map(p => { if (p.t === 'Comp-off') { const c = (DB().compOff || {})[e.id] || [0, 0]; return [p.t, ...c]; } const { t, days, base } = p, tot = credited(p, ov[t] != null ? ov[t] : days, e.doj) + (t === 'Earned leave' ? (DB().leaveCarried || {})[e.id] || 0 : 0); return [t, Math.max(0, tot - base - DB().leaves.filter(l => l.name === n && l.type === t && l.status === 'Approved' && l.from.startsWith(yr)).reduce((a, l) => a + lvDays(l), 0)), tot]; });
};
export const leaveUsed = (n, t) => DB().leaves.filter(l => l.name === n && l.type === t && l.status === 'Approved').reduce((a, l) => a + lvDays(l), 0);

/* ── payroll ── */
export function salary(n, ym) {
  const e = empByName(n) || {}; const cur = ym || TODAY.slice(0, 7);
  const rev = (DB().salRev || []).filter(r => r.emp === n && r.from <= cur).reduce((best, r) => !best || r.from >= best.from ? r : best, null);
  const g = rev ? rev.gross : GROSS[n] || (e.ctc ? Math.round(e.ctc / 12) : 0); // no made-up figure when the record has no pay
  const basic = Math.round(g * .4), hra = Math.round(g * .2), conv = 1600, special = g - basic - hra - conv;
  const pf = Math.min(1800, Math.round(basic * .12)), pt = 200, tds = g > 50000 ? Math.round((g - 50000) * .2 + 1500) : 0;
  return { g, earn: [['Basic', basic], ['HRA', hra], ['Conveyance', conv], ['Special allowance', special]], ded: [['Provident fund', pf], ['Professional tax', pt], ['Income tax (TDS)', tds]], net: g - pf - pt - tds };
}
export const runOf = ym => DB().payruns.find(r => r.ym === ym);
const EMPTY_SLIP = { g: 0, gross: 0, reimb: 0, earn: [], ded: [], net: 0, days: 0, notes: [] };
// people in a month's payroll (the server leaves out anyone without salary information); default: the latest month
export const payEmps = ym => { const m = ym || (DB().payruns[0] || {}).ym; return Object.values((DB().payEntries || {})[m] || {}).map(x => ({ id: x.empId, name: x.name, dep: x.dep, des: x.des, loc: x.loc })); };
export function otPay(n, ym) { const hrs = DB().ot.filter(o => o.name === n && o.status === 'Approved' && !o.comp && o.date.startsWith(ym)).reduce((a, o) => a + o.hrs, 0); return { hrs, amt: Math.round(hrs * salary(n, ym).g / 30 / 9 * 1.5) }; }
export function loanEmis(n, ym) { return DB().loans.filter(l => l.name === n && l.start <= ym).map(l => { const paid = monthsBetween(l.start, ym) * l.emi; return paid >= l.amt ? null : [`${l.type} EMI`, Math.min(l.emi, l.amt - paid)]; }).filter(Boolean); }
// balance after the EMIs that payroll has recovered (from the server)
export const loanBal = l => l.balance ?? Math.max(0, l.amt - Math.max(0, monthsBetween(l.start, TODAY.slice(0, 7))) * l.emi);
// a month's payslip as the server calculated (or froze) it
export const payslipFor = (n, ym) => ((DB().payEntries || {})[ym] || {})[n] || EMPTY_SLIP;
export const runTotals = r => r.tot || { g: 0, pf: 0, pt: 0, tds: 0, other: 0, net: 0, n: 0 };
export function payParts(ym) { const t = { g: 0, lop: 0, pf: 0, pt: 0, tds: 0, loans: 0, net: 0, ot: 0, n: 0 }; payEmps().forEach(e => { const s = payslipFor(e.name, ym); t.n++; t.g += s.g; t.net += s.net; s.earn.forEach(([k, v]) => { if (k.startsWith('Overtime')) t.ot += v; }); s.ded.forEach(([k, v]) => { if (k === 'Provident fund') t.pf += v; else if (k === 'Professional tax') t.pt += v; else if (k.startsWith('Income tax')) t.tds += v; else if (k.startsWith('Loss')) t.lop += v; else t.loans += v; }); }); return t; }
export const nextMonth = ym => addDays(ym + '-28', 7).slice(0, 7);

/* ── shifts, probation, history ── */
// the shift comes from the server: the employee's saved shift, otherwise the company default (first active shift)
const NO_SHIFT = { id: '', name: '—', start: '', end: '', days: '', grace: 0, color: 'gray' };
export const shiftOf = e => DB().shifts.find(s => s.id === ((e && e.shift) || DB().defaultShift)) || DB().shifts[0] || NO_SHIFT;
// state of an employee's office (each office follows its state's holiday list)
export const stateOfEmp = e => { const o = e && DB().offices.find(x => x.name.toLowerCase() === String(e.loc || '').toLowerCase()); return o ? o.state : null; };
export const addMonthsMY = (my, n) => { const [m, y] = my.split(' '); const d = new Date(+y, MON.indexOf(m) + n, 1); return `${MON[d.getMonth()]} ${d.getFullYear()}`; };
// HR-024: an extended end ("Jun 2027") wins; otherwise joining month + the person's own probation length (6 when not set), as the server works it out
export const probEnd = e => e.probEnd || addMonthsMY(e.j || 'Jan 2026', e.probMonths === 0 || +e.probMonths > 0 ? +e.probMonths : 6);
export const HIST_IC = { Joined: 'user-plus', Promotion: 'trending-up', Transfer: 'map-pin', 'Reporting change': 'git-fork', 'Salary revision': 'indian-rupee', 'Employment type': 'briefcase', Confirmation: 'badge-check', 'Probation extended': 'clock', Probation: 'clock', 'Profile correction': 'pencil', 'Bulk update': 'list-checks' };

// unused earned leave valued at basic ÷ 26 per day (Leave page, HR only)
export const leaveLiability = () => DB().emp.filter(e => e.st !== 'Exited').map(e => { const bal = (leaveBal(e.name).find(b => b[0] === 'Earned leave') || [0, 0])[1]; const perDay = Math.round(salary(e.name).earn[0][1] / 26); return { e, bal, perDay, amt: Math.round(bal * perDay) }; });
