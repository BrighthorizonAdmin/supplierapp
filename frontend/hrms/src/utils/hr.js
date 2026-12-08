// HR rules, ported from the original: who sees what, approvals, leave balances, salary and payslips.
// They read the current data and role from the store, like the original functions read DB and USER.
import { getDB, getRole, getUser } from '../store/store.js';
import { TODAY, GROSS, HR_ACCESS, EMP_STATUS, MON } from '../data/constants.js';
import { daysBetween, addDays, monthsBetween, fmtMY } from './format.js';

const DB = () => getDB();
export const isHR = () => getRole() === 'admin' || getRole() === 'hr';
// letter templates (Employees > Documents): Admin, HR and managers
export const canUseTemplates = () => isHR() || getRole() === 'manager';
export const canOpen =id => !HR_ACCESS[id] || HR_ACCESS[id].includes(getRole());

/* ── employees ── */
export const empByName = n => DB().emp.find(e => e.name === n);
export const empById = id => DB().emp.find(e => e.id === id);
export const empNames = () => DB().emp.filter(e => e.st !== 'Resigned').map(e => e.name);
// everyone below a manager, at any depth
export const reportsUnder = m => { const out = []; const walk = n => DB().emp.filter(e => e.mgr === n && !out.includes(e.name)).forEach(e => { out.push(e.name); walk(e.name); }); walk(m); return out; };
export function delegatedFor(n) { const u = getUser().name; return (DB().delegations || []).some(d => d.to === u && d.start <= TODAY && d.end >= TODAY && reportsUnder(d.from).includes(n)); }
// data scope: HR/Admin see all, a manager sees their reporting line, everyone sees themselves
export const inScope = n => isHR() || n === getUser().name || (getRole() === 'manager' && reportsUnder(getUser().name).includes(n));
export const canApproveFor = n => n !== getUser().name && (isHR() || (getRole() === 'manager' && reportsUnder(getUser().name).includes(n)) || delegatedFor(n));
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
// Today's status for the Employees list: On leave (status On leave, or approved leave covering today), On site (field / client visit
// recorded for today), otherwise Present. Pending or rejected leave never counts as leave.
export function todayStatus(e) {
  if (e.st === 'Resigned') return null;
  if (e.st === 'On leave' || approvedLeaveOn(e.name, TODAY)) return 'On leave';
  if ((DB().onsite || []).some(o => o.name === e.name && o.date === TODAY)) return 'On site';
  return 'Present';
}

/* ── leave ── */
export const lvDays = l => daysBetween(l.from, l.to) + 1;
// [type, left, total] per leave type: only Approved leave is taken from the balance
export const leaveBal = n => (DB().leavePolicy || []).map(({ t, days: tot, base }) => [t, tot - base - DB().leaves.filter(l => l.name === n && l.type === t && l.status === 'Approved').reduce((a, l) => a + lvDays(l), 0), tot]);
export const leaveUsed = (n, t) => DB().leaves.filter(l => l.name === n && l.type === t && l.status === 'Approved').reduce((a, l) => a + lvDays(l), 0);

/* ── payroll ── */
export function salary(n, ym) {
  const e = empByName(n) || {}; const cur = ym || TODAY.slice(0, 7);
  const rev = (DB().salRev || []).filter(r => r.emp === n && r.from <= cur).reduce((best, r) => !best || r.from >= best.from ? r : best, null);
  const g = rev ? rev.gross : GROSS[n] || (e.ctc ? Math.round(e.ctc / 12) : 45000);
  const basic = Math.round(g * .4), hra = Math.round(g * .2), conv = 1600, special = g - basic - hra - conv;
  const pf = Math.min(1800, Math.round(basic * .12)), pt = 200, tds = g > 50000 ? Math.round((g - 50000) * .2 + 1500) : 0;
  return { g, earn: [['Basic', basic], ['HRA', hra], ['Conveyance', conv], ['Special allowance', special]], ded: [['Provident fund', pf], ['Professional tax', pt], ['Income tax (TDS)', tds]], net: g - pf - pt - tds };
}
export const runOf = ym => DB().payruns.find(r => r.ym === ym);
export const payEmps = () => DB().emp.filter(e => e.st !== 'Resigned');
export function otPay(n, ym) { const hrs = DB().ot.filter(o => o.name === n && o.status === 'Approved' && o.date.startsWith(ym)).reduce((a, o) => a + o.hrs, 0); return { hrs, amt: Math.round(hrs * salary(n, ym).g / 30 / 9 * 1.5) }; }
export function loanEmis(n, ym) { return DB().loans.filter(l => l.name === n && l.start <= ym).map(l => { const paid = monthsBetween(l.start, ym) * l.emi; return paid >= l.amt ? null : [`${l.type} EMI`, Math.min(l.emi, l.amt - paid)]; }).filter(Boolean); }
export const loanBal = l => Math.max(0, l.amt - Math.max(0, monthsBetween(l.start, TODAY.slice(0, 7))) * l.emi);
export function payslipFor(n, ym) {
  const s = salary(n, ym), r = runOf(ym) || { adds: [], lop: {} };
  const adds = r.adds.filter(a => a.name === n), lopDays = (r.lop || {})[n] || 0, lop = Math.round(s.g / 30 * lopDays);
  const ot = otPay(n, ym), emis = loanEmis(n, ym);
  const extra = [...adds.map(a => [a.type, a.amt]), ...(ot.amt ? [[`Overtime (${ot.hrs} h)`, ot.amt]] : [])];
  const g = s.g + extra.reduce((a, [, v]) => a + v, 0);
  const ded = [...s.ded, ...(lop ? [[`Loss of pay (${lopDays} day${lopDays > 1 ? 's' : ''})`, lop]] : []), ...emis];
  return { g, earn: [...s.earn, ...extra], ded, net: g - ded.reduce((a, [, v]) => a + v, 0), days: 30 - lopDays };
}
export const runTotals = r => r.tot || payEmps().reduce((t, e) => { const s = payslipFor(e.name, r.ym); t.g += s.g; t.net += s.net; t.n++; s.ded.forEach(([k, v]) => { if (k === 'Provident fund') t.pf += v; else if (k === 'Professional tax') t.pt += v; else if (k.startsWith('Income tax')) t.tds += v; else t.other += v; }); return t; }, { g: 0, pf: 0, pt: 0, tds: 0, other: 0, net: 0, n: 0 });
export function payParts(ym) { const t = { g: 0, lop: 0, pf: 0, pt: 0, tds: 0, loans: 0, net: 0, ot: 0, n: 0 }; payEmps().forEach(e => { const s = payslipFor(e.name, ym); t.n++; t.g += s.g; t.net += s.net; s.earn.forEach(([k, v]) => { if (k.startsWith('Overtime')) t.ot += v; }); s.ded.forEach(([k, v]) => { if (k === 'Provident fund') t.pf += v; else if (k === 'Professional tax') t.pt += v; else if (k.startsWith('Income tax')) t.tds += v; else if (k.startsWith('Loss')) t.lop += v; else t.loans += v; }); }); return t; }
export const nextMonth = ym => addDays(ym + '-28', 7).slice(0, 7);

/* ── shifts, probation, history ── */
export const defaultShift = e => e.dep === 'Support' ? (e.name === 'Deepa M' ? 'S3' : 'S2') : e.name === 'Arjun Reddy' ? 'S4' : e.dep === 'Operations' ? 'S5' : 'S1';
export const shiftOf = e => DB().shifts.find(s => s.id === ((e && e.shift) || defaultShift(e || {}))) || DB().shifts[0];
export const addMonthsMY = (my, n) => { const [m, y] = my.split(' '); const d = new Date(+y, MON.indexOf(m) + n, 1); return `${MON[d.getMonth()]} ${d.getFullYear()}`; };
export const probEnd = e => e.probEnd || addMonthsMY(e.j || 'Jan 2026', 6);
export const HIST_IC = { Joined: 'user-plus', Promotion: 'trending-up', Transfer: 'map-pin', 'Reporting change': 'git-fork', 'Salary revision': 'indian-rupee', 'Employment type': 'briefcase', Confirmation: 'badge-check', 'Probation extended': 'clock', Probation: 'clock', 'Profile correction': 'pencil', 'Bulk update': 'list-checks' };
export const histAdd = (db, empId, type, detail, date = TODAY) => db.history.unshift({ id: 'EH' + (++db.seq.hist), emp: empId, date, type, detail, by: getUser().name });

// unused earned leave valued at basic ÷ 26 per day (Leave page, HR only)
export const leaveLiability = () => DB().emp.filter(e => e.st !== 'Resigned').map(e => { const bal = (leaveBal(e.name).find(b => b[0] === 'Earned leave') || [0, 0])[1]; const perDay = Math.round(salary(e.name).earn[0][1] / 26); return { e, bal, perDay, amt: Math.round(bal * perDay) }; });
