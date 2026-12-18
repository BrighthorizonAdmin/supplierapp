/**
 * HR-010: the dashboard figures the page used to work out itself: headcount by department and office, the newest payroll
 * run, and what is coming up in the next 30 days. `people` is already limited to what the caller may see.
 */
const Holiday = require('../models/Holiday');
const Office = require('../models/Office');
const EmployeeExit = require('../models/EmployeeExit');
const PayrollRun = require('../models/PayrollRun');
const T = require('./teamScope');
const { offList } = require('../middleware/moduleGate');

const iso = d => (d ? new Date(d).toISOString().slice(0, 10) : '');
const count = (rows, k) => Object.entries(rows.reduce((m, e) => { const v = e[k] || '\u2014'; m[v] = (m[v] || 0) + 1; return m; }, {})).map(([name, n]) => ({ name, count: n })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

const headcount = people => ({ total: people.length, probation: people.filter(e => e.status === 'Probation').length, byDepartment: count(people, 'department'), byOffice: count(people, 'office') });

/** Newest run with the same totals as the Payroll screen; null when there is none or Payroll is switched off for the role. */
async function payrollStatus(req) {
  if (req.role !== 'ADMIN' && (req.role !== 'HR' || (await offList()).includes('payroll:HR'))) return null;
  const r = await PayrollRun.findOne().sort({ month: -1 });
  if (!r) return null;
  const c = r.step >= 3 ? r : await require('./payrollCalc').computeRun(r), totals = c.totals;
  return { month: r.month, step: r.step, status: r.step >= 5 ? 'Paid' : r.step >= 3 ? 'Frozen' : 'Open', paidOn: r.paidOn || '', employees: totals.employees, net: totals.net, excluded: (c.excluded || []).length };
}

/** Next date (today or later) with this month and day. */
const { nextOn } = require('./celebrate'); // HR-107: 29 February falls on 28 February in other years

/** Probation end: an extended end is kept as a month ("Jun 2027"), ending on the joining day; otherwise joining + months. */
function probationEnd(e) {
  const d = new Date(e.dateOfJoining), day = d.getUTCDate(), m = /^([A-Z][a-z]{2}) (\d{4})$/.exec(e.probationEnd || '');
  const i = m ? +m[2] * 12 + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(m[1]) : d.getUTCFullYear() * 12 + d.getUTCMonth() + (e.probationMonths ?? 6);
  const y = Math.floor(i / 12), mm = i % 12, last = new Date(Date.UTC(y, mm + 1, 0)).getUTCDate();
  return iso(Date.UTC(y, mm, Math.min(day, last)));
}

/** Birthdays are shown to HR and Admin only: date of birth is personal data a manager may not see. */
async function comingUp(req, people, today, days = 30) {
  const end = T.addDays(today, days), hr = req.role === 'ADMIN' || req.role === 'HR', items = [];
  const add = (kind, date, e, text) => { if (date && date >= today && date <= end) items.push({ kind, date, ...(e ? { employeeId: e.employeeId, name: e.name } : {}), text }); };
  for (const e of people) {
    const doj = iso(e.dateOfJoining);
    if (doj && doj < today) { const d = nextOn(doj.slice(5), today), y = +d.slice(0, 4) - +doj.slice(0, 4); if (y > 0) add('anniversary', d, e, `${y} year${y === 1 ? '' : 's'}`); }
    if (doj >= today) add('joining', doj, e, 'Joins');
    const dob = hr && e.personal && e.personal.dob;
    if (dob && /^\d{4}-\d{2}-\d{2}/.test(dob)) add('birthday', nextOn(dob.slice(5, 10), today), e, 'Birthday');
    if (e.status === 'Probation' && doj) { const p = probationEnd(e); add('probation', p, e, 'Probation ends'); }
  }
  const byId = new Map(people.map(e => [String(e._id), e]));
  for (const x of await EmployeeExit.find({ employee: { $in: people.map(e => e._id) }, lastWorkingDay: { $gte: today, $lte: end }, status: 'Serving notice' }, 'employee lastWorkingDay').lean()) add('exit', x.lastWorkingDay, byId.get(String(x.employee)), 'Last working day');
  const mine = [...new Set(people.map(e => e.office).filter(Boolean))], states = (await Office.find({ name: { $in: [...new Set(people.map(e => e.office).filter(Boolean))] } }, 'state').lean()).map(o => o.state).filter(Boolean);
  const hol = new Map();
  for (const h of await Holiday.find({ active: true, state: { $in: states }, date: { $gte: today, $lte: end } }, 'name date state offices').lean()) { if (!mine.some(o => require('./schedule').atOffice(h, o))) continue; const k = h.date + '|' + h.name; hol.set(k, { h, st: [...((hol.get(k) || {}).st || []), ...(h.offices && h.offices.length ? h.offices : [h.state])], part: !!(h.offices && h.offices.length) || (hol.get(k) || {}).part }); }
  for (const { h, st, part } of hol.values()) add('holiday', h.date, null, `${h.name}${part || st.length < new Set(states).size ? ` (${[...new Set(st)].join(', ')})` : ''}`);
  return items.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind)).slice(0, 30);
}

module.exports = { headcount, payrollStatus, comingUp, probationEnd };
