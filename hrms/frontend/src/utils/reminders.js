// Reminders shown on the People overview: [icon, colour, title, note, screen, kind, record]. With a `kind`, "Send reminder"
// asks the server (POST /api/notifications/remind) to notify the people who have to act; the others are information only.
import { getDB, getUser } from '../store/store.js';
import { canApproveFor, inScope, isHR, canOpen } from './hr.js';
import { corrStep } from './attendance.js';
import { needsMe } from '../pages/Leave/leaveActions.js';
import { claimCan } from './claims.js';
import { MON, PAY_STEPS, TODAY } from '../data/constants.js';
import { addDays, daysBetween, fmtD, fmtMY, plural } from './format.js';
import { tkActive, tkDue } from './helpdesk.js';
import { getRole } from '../store/store.js';

export function reminders() {
  const DB = getDB(), me = getUser().name, R = [];
  const lv = DB.leaves.filter(needsMe).length;
  if (lv) R.push(['plane', 'pink', `${plural(lv, 'leave request')} waiting for approval`, 'Waiting for the manager or HR to decide', 'hr-leave', 'leave']);
  const co = DB.corrections.filter(c => corrStep(c)).length;
  if (co) R.push(['clock', 'orange', `${plural(co, 'attendance correction')} to review`, DB.settings.attLock ? `Attendance locks on ${fmtD(DB.settings.attLock)} for payroll` : 'Approve before the month is processed for payroll', 'hr-attendance', 'correction']);
  const cl = DB.claims.filter(claimCan).length;
  if (cl) R.push(['hand-coins', 'green', `${plural(cl, 'expense claim')} to approve`, 'Approved claims are paid with the next salary', 'hr-claims', 'claim']);
  DB.emp.filter(e => e.st === 'Probation' && inScope(e.name) && e.j).forEach(e => { const [m, y] = e.j.split(' '); const end = new Date(+y, MON.indexOf(m) + (+e.probMonths || 6), 1); R.push(['user-check', 'blue', `${e.name}: probation ends ${MON[end.getMonth()]} ${end.getFullYear()}`, 'Manager confirmation review is due two weeks before', 'hr-employees', 'probation', e.id]); });
  DB.onboard.filter(o => !o.empId && (isHR() || o.mgr === me) && daysBetween(TODAY, o.doj) <= 7).forEach(o => R.push(['clipboard-check', 'teal', `${o.name} ${daysBetween(TODAY, o.doj) >= 0 ? 'joins ' + fmtD(o.doj) : 'joined ' + fmtD(o.doj)} · ${o.tasks.filter(t => !t.done).length} onboarding tasks open`, 'Open tasks belong to HR and the reporting manager', 'hr-onboard', 'onboarding', o.id]));
  DB.exits.filter(x => x.status === 'Serving notice' && inScope(x.name) && daysBetween(TODAY, x.lwd) <= 21).forEach(x => R.push(['door-open', 'red', `${x.name} leaves on ${fmtD(x.lwd)} · ${x.checklist.filter(c => !c.done).length} exit tasks open`, 'Assets, access and settlement must close before the last day', 'hr-exit', 'exit', x.id]));
  const rv = DB.reviews.filter(r => r.cycle === DB.settings.cycle && r.status !== 'Completed' && inScope(r.name)).length;
  if (rv) R.push(['target', 'indigo', `${plural(rv, 'performance review')} still open in ${DB.settings.cycle}`, 'Waiting for self-assessments or manager reviews', 'hr-perf', 'review']);
  if (isHR()) { const run = DB.payruns.slice().sort((a, b) => b.ym.localeCompare(a.ym))[0]; if (run && run.step < 5) R.push(['wallet', 'green', `${fmtMY(run.ym)} payroll: next step is “${PAY_STEPS[run.step][0].toLowerCase()}”`, 'Salaries are credited on the last working day', 'hr-payroll', 'payroll']); }
  const MM = MON[+TODAY.slice(5, 7) - 1], YY = +TODAY.slice(0, 4);
  DB.emp.filter(e => e.st !== 'Exited' && inScope(e.name) && e.j && e.j.startsWith(MM) && +e.j.slice(4) < YY).forEach(e => R.push(['award', 'yellow', `${e.name} completes ${YY - +e.j.slice(4)} year${YY - +e.j.slice(4) === 1 ? '' : 's'} this month`, 'Work anniversary', 'hr-employees']));
  // later additions in the original (section 6): overtime, profile corrections, requisitions, helpdesk SLA, document expiry, policy acknowledgement
  const ot = DB.ot.filter(o => o.status === 'Pending' && canApproveFor(o.name)).length; if (ot) R.splice(1, 0, ['timer', 'orange', `${plural(ot, 'overtime claim')} to approve`, 'HR adds approved overtime to payroll', 'hr-attendance', 'overtime']);
  const pc = isHR() ? DB.corrReqs.filter(r => r.status === 'Pending').length : 0; if (pc) R.splice(1, 0, ['file-pen', 'blue', `${plural(pc, 'profile correction')} waiting for HR`, 'Check the proof before changing bank or PAN details', 'hr-employees', 'profile']);
  const rq = getRole() === 'admin' ? DB.jobs.filter(j => j.status === 'Pending approval').length : 0; if (rq) R.splice(1, 0, ['briefcase', 'indigo', `${plural(rq, 'manpower requisition')} to approve`, 'Hiring starts once management approves', 'hr-recruit', 'requisition']);
  const tk = DB.tickets.filter(t => tkActive(t) && tkDue(t) < TODAY && (isHR() || t.assignee === me)).length; if (tk) R.push(['life-buoy', 'red', `${plural(tk, 'helpdesk request')} past the target time`, 'Not resolved by the due date', 'hr-helpdesk', isHR() ? 'ticket' : undefined]);
  const ex = DB.docs.filter(d => d.expiry && d.expiry <= addDays(TODAY, 30) && (isHR() || d.emp === me)).length; if (ex) R.push(['file-clock', 'orange', `${plural(ex, 'document')} expired or expiring within 30 days`, 'The renewed copy should be uploaded', 'hr-docs', isHR() ? 'document' : undefined]);
  const ak = DB.policyDocs.filter(d => !(DB.acks[d.id] || []).includes(me)).length; if (ak) R.push(['book-open', 'indigo', `You have ${plural(ak, 'policy')} to acknowledge`, 'Read and accept under Documents', 'hr-docs']);
  return R.filter(r => !r[4] || canOpen(r[4]) || r[4] === 'hr-exit');
}
