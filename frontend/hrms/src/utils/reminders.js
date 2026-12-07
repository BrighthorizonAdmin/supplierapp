// Automated reminders shown on the HR dashboard (same rules as reminders() in the original).
import { getDB, getUser } from '../store/store.js';
import { canApproveFor, inScope, isHR } from './hr.js';
import { canApproveCorr } from './attendance.js';
import { claimCan } from './claims.js';
import { MON, PAY_STEPS, TODAY } from '../data/constants.js';
import { addDays, daysBetween, fmtD, fmtMY, plural } from './format.js';
import { tkActive, tkDue } from './helpdesk.js';
import { getRole } from '../store/store.js';

export function reminders() {
  const DB = getDB(), me = getUser().name, R = [];
  const lv = DB.leaves.filter(l => l.status === 'Pending' && canApproveFor(l.name) && (isHR() || !l.mgrOk)).length;
  if (lv) R.push(['plane', 'pink', `${plural(lv, 'leave request')} waiting for approval`, 'Approvers get a nudge every 24 hours until they act', 'hr-leave']);
  const co = DB.corrections.filter(c => c.status === 'Pending' && canApproveCorr(c.name)).length;
  if (co) R.push(['clock', 'orange', `${plural(co, 'attendance correction')} to review`, 'Attendance locks on 25 November for payroll', 'hr-attendance']);
  const cl = DB.claims.filter(claimCan).length;
  if (cl) R.push(['hand-coins', 'green', `${plural(cl, 'expense claim')} to approve`, 'Approved claims are paid with the next salary', 'hr-claims']);
  DB.emp.filter(e => e.st === 'Probation' && inScope(e.name)).forEach(e => { const [m, y] = e.j.split(' '); const end = new Date(+y, MON.indexOf(m) + 6, 1); R.push(['user-check', 'blue', `${e.name}: probation ends ${MON[end.getMonth()]} ${end.getFullYear()}`, 'Manager confirmation review is due two weeks before', 'hr-employees']); });
  DB.onboard.filter(o => !o.empId && (isHR() || o.mgr === me) && daysBetween(TODAY, o.doj) <= 7).forEach(o => R.push(['clipboard-check', 'teal', `${o.name} ${daysBetween(TODAY, o.doj) >= 0 ? 'joins ' + fmtD(o.doj) : 'joined ' + fmtD(o.doj)} · ${o.tasks.filter(t => !t.done).length} onboarding tasks open`, 'Owners of open tasks are reminded daily', 'hr-onboard']));
  DB.exits.filter(x => x.status === 'Serving notice' && inScope(x.name) && daysBetween(TODAY, x.lwd) <= 21).forEach(x => R.push(['door-open', 'red', `${x.name} leaves on ${fmtD(x.lwd)} · ${x.checklist.filter(c => !c.done).length} exit tasks open`, 'Assets, access and settlement must close before the last day', 'hr-employees']));
  const rv = DB.reviews.filter(r => r.cycle === DB.settings.cycle && r.status !== 'Completed' && inScope(r.name)).length;
  if (rv) R.push(['target', 'indigo', `${plural(rv, 'performance review')} still open in ${DB.settings.cycle}`, 'Employees and managers are reminded weekly', 'hr-perf']);
  if (isHR()) { const run = DB.payruns.slice().sort((a, b) => b.ym.localeCompare(a.ym))[0]; if (run && run.step < 5) R.push(['wallet', 'green', `${fmtMY(run.ym)} payroll: next step is “${PAY_STEPS[run.step][0].toLowerCase()}”`, 'Salaries are credited on the last working day', 'hr-payroll']); }
  R.push(['cake', 'pink', 'Neha Gupta’s birthday on Sat 21 Nov', 'The team gets a greeting in the app on the day', 'hr-announce']);
  DB.emp.filter(e => e.st !== 'Resigned' && e.j.startsWith('Nov') && +e.j.slice(4) < 2026).forEach(e => R.push(['award', 'yellow', `${e.name} completes ${2026 - +e.j.slice(4)} year${2026 - +e.j.slice(4) === 1 ? '' : 's'} this month`, 'Work anniversary', 'hr-employees']));
  // later additions in the original (section 6): overtime, profile corrections, requisitions, helpdesk SLA, document expiry, policy acknowledgement
  const ot = DB.ot.filter(o => o.status === 'Pending' && canApproveFor(o.name)).length; if (ot) R.splice(1, 0, ['timer', 'orange', `${plural(ot, 'overtime claim')} to approve`, 'Approved hours are paid with the next salary', 'hr-attendance']);
  const pc = isHR() ? DB.corrReqs.filter(r => r.status === 'Pending').length : 0; if (pc) R.splice(1, 0, ['file-pen', 'blue', `${plural(pc, 'profile correction')} waiting for HR`, 'Check the proof before changing bank or PAN details', 'hr-employees']);
  const rq = getRole() === 'admin' ? DB.jobs.filter(j => j.status === 'Pending approval').length : 0; if (rq) R.splice(1, 0, ['briefcase', 'indigo', `${plural(rq, 'manpower requisition')} to approve`, 'Hiring starts once management approves', 'hr-recruit']);
  const tk = DB.tickets.filter(t => tkActive(t) && tkDue(t) < TODAY && (isHR() || t.assignee === me)).length; if (tk) R.push(['life-buoy', 'red', `${plural(tk, 'helpdesk request')} past the target time`, 'Escalated to the HR manager', 'hr-helpdesk']);
  const ex = DB.docs.filter(d => d.expiry && d.expiry <= addDays(TODAY, 30) && (isHR() || d.emp === me)).length; if (ex) R.push(['file-clock', 'orange', `${plural(ex, 'document')} expired or expiring within 30 days`, 'The employee and HR are reminded', 'hr-docs']);
  const ak = DB.docs.filter(d => d.cat === 'Company policies' && !(DB.acks[d.id] || []).includes(me)).length; if (ak) R.push(['book-open', 'indigo', `You have ${plural(ak, 'policy')} to acknowledge`, 'Read and accept under Documents', 'hr-docs']);
  return R;
}
