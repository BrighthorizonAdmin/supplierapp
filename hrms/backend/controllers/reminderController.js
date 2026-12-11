/**
 * "Send reminder" on the People overview. The browser only says which reminder; the server looks up the open items the caller
 * may see and who has to act on them, and puts a notification in those people's bell. Nobody gets the same reminder twice in 4 hours.
 *   MANAGER    items of their own reporting tree
 *   HR, ADMIN  everyone (HR: the HR helpdesk queue only; manpower requisitions: Admin only)
 */
const Employee = require('../models/Employee');
const User = require('../models/User');
const Notification = require('../models/Notification');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const inbox = require('../services/inbox');
const { offList } = require('../middleware/moduleGate');
const { approverOf } = require('../services/approver');
const M = n => require('../models/' + n);

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const REPEAT_HOURS = 4;

/** Collects user → number of items waiting for them. */
class Waiting {
  constructor() { this.users = new Map(); }
  add(userId) { if (userId) this.users.set(String(userId), (this.users.get(String(userId)) || 0) + 1); }
  async role(role, n = 1) { const us = await User.find({ role, isActive: true }, '_id').lean(); for (const u of us) for (let i = 0; i < n; i++) this.add(u._id); }
}
const loginsOf = async ids => new Map((await Employee.find({ _id: { $in: ids.filter(Boolean) }, isActive: true }, 'user').lean()).map(e => [String(e._id), e.user]));

/** Items decided by the approver first (the nearest manager up the line who can approve, or HR when there is none), then by HR. */
async function approvals(req, model, { first, second, word, link, icon }) {
  const rows = await M(model).find({ employee: { $in: await T.teamIds(req) }, status: { $in: [first, second].filter(Boolean) } }, 'employee status').lean();
  const emps = new Map((await Employee.find({ _id: { $in: rows.map(r => r.employee) } }, 'reportingManager').lean()).map(e => [String(e._id), e]));
  const w = new Waiting(), cache = new Map(); let hr = 0;
  for (const r of rows) { const e = emps.get(String(r.employee)); const m = r.status === first && e && await approverOf(e, { cache }); if (m) w.add(m); else hr++; }
  if (hr) await w.role('HR', hr);
  return { w, icon, link, text: n => `Reminder: ${plural(n, word)} waiting for your decision` };
}
const oneEmployee = async (req, ref) => { const e = T.EMP_ID_RX.test(ref) ? await Employee.findOne({ employeeId: ref, isActive: true }).lean() : null; return e && await T.inTeam(req, e._id) ? e : null; };
// the person who can act for this employee: the nearest manager up the line whose login can approve, otherwise HR
const toManagerOf = async (e, w) => { const u = await approverOf(e); if (u) w.add(u); else await w.role('HR'); };

const KINDS = {
  leave: { run: req => approvals(req, 'LeaveRequest', { first: 'Pending', second: 'Manager approved', word: 'leave request', link: 'hr-leave', icon: 'plane' }) },
  correction: { run: req => approvals(req, 'AttendanceCorrection', { first: 'Pending', second: 'Manager approved', word: 'attendance correction', link: 'hr-attendance', icon: 'clock' }) },
  overtime: { run: req => approvals(req, 'Overtime', { first: 'Pending', word: 'overtime claim', link: 'hr-attendance', icon: 'timer' }) },
  claim: { run: req => approvals(req, 'Reimbursement', { first: 'Manager approval', second: 'Finance approval', word: 'expense claim', link: 'hr-claims', icon: 'hand-coins' }) },
  onboarding: { roles: ['ADMIN', 'HR'], module: 'onboarding', async run() {
    // joiners starting within 7 days whose checklist is still open
    const soon = T.addDays(T.today(), 7), rows = await M('Onboarding').find({ status: 'In progress', joiningDate: { $lte: soon } }, 'tasks').lean();
    const n = rows.filter(o => o.tasks.some(t => !t.done)).length, w = new Waiting(); if (n) await w.role('HR', n);
    return { w, icon: 'user-plus', link: 'hr-onboard', text: k => `Reminder: ${plural(k, 'joiner')} starting within a week with onboarding items open` };
  } },
  // HR-038: open reviews of the newest cycle: self-assessments to the employee, manager reviews to the reviewer (or HR)
  review: { roles: ['ADMIN', 'HR'], module: 'performance', async run() {
    const c = await M('ReviewCycle').findOne().sort({ createdAt: -1 }).lean(), w = new Waiting();
    if (!c) return { w, icon: 'clipboard-check', link: 'hr-perf', text: () => '' };
    const rows = await M('PerformanceReview').find({ cycle: c.name, status: { $in: ['Self-assessment', 'Manager review'] } }, 'employee status reviewer').lean();
    const people = new Map((await Employee.find({ _id: { $in: rows.flatMap(r => [r.employee, r.reviewer]).filter(Boolean) } }, 'user').lean()).map(e => [String(e._id), e.user]));
    for (const r of rows) {
      if (r.status === 'Self-assessment') w.add(people.get(String(r.employee)));
      else if (r.reviewer && people.get(String(r.reviewer))) w.add(people.get(String(r.reviewer)));
      else await w.role('HR');
    }
    return { w, icon: 'clipboard-check', link: 'hr-perf', text: n => `Reminder: ${plural(n, `${c.name} review`)} waiting for you (${plural(n, 'self-assessment or manager review')})` };
  } },
  profile: { roles: ['ADMIN', 'HR'], async run() {
    const n = await M('CorrectionRequest').countDocuments({ status: 'Pending' }), w = new Waiting(); if (n) await w.role('HR', n);
    return { w, icon: 'file-pen', link: 'hr-employees', text: k => `Reminder: ${plural(k, 'profile correction')} waiting for HR` };
  } },
  shift: { roles: ['ADMIN', 'HR'], module: 'shifts', async run() {
    const n = await M('ShiftChangeRequest').countDocuments({ status: 'Pending' }), w = new Waiting(); if (n) await w.role('HR', n);
    return { w, icon: 'calendar-clock', link: 'hr-shifts', text: k => `Reminder: ${plural(k, 'shift change request')} waiting for HR` };
  } },
  requisition: { roles: ['ADMIN'], async run() {
    const n = await M('RecruitmentJob').countDocuments({ status: 'Pending approval' }), w = new Waiting(); if (n) await w.role('ADMIN', n);
    return { w, icon: 'briefcase', link: 'hr-recruit', text: k => `Reminder: ${plural(k, 'manpower requisition')} to approve` };
  } },
  probation: { ref: true, async run(req, ref) {
    const e = await oneEmployee(req, ref); if (!e || e.status !== 'Probation') return null;
    const w = new Waiting(); await toManagerOf(e, w);
    return { w, icon: 'user-check', link: 'hr-employees', text: () => `Reminder: ${e.name} is on probation. Please review before it ends.` };
  } },
  exit: { ref: true, async run(req, ref) {
    const x = await M('EmployeeExit').findOne({ exitId: ref, status: 'Serving notice' }).lean(); if (!x || !(await T.inTeam(req, x.employee))) return null;
    const e = await Employee.findById(x.employee, 'name reportingManager').lean(), open = x.checklist.filter(c => !c.done).length, w = new Waiting();
    if (open) { await toManagerOf(e, w); await w.role('HR'); }
    return { w, icon: 'door-open', link: 'hr-exit', text: () => `Reminder: ${e.name} leaves on ${x.lastWorkingDay}. ${plural(open, 'exit task')} still open.` };
  } },
  payroll: { roles: ['ADMIN', 'HR'], module: 'payroll', async run() {
    const r = await M('PayrollRun').findOne().sort({ month: -1 }).lean(), w = new Waiting(); if (r && r.step < 5) await w.role(r.step < 3 ? 'HR' : 'ADMIN');
    return { w, icon: 'wallet', link: 'hr-payroll', text: () => `Reminder: ${r.month} payroll is waiting for ${r.step < 3 ? 'HR' : 'Admin (Finance)'}` };
  } },
  ticket: { roles: ['ADMIN', 'HR'], module: 'helpdesk', async run(req) {
    const rows = await M('HelpdeskTicket').find({ status: { $nin: ['Resolved', 'Closed'] }, dueDate: { $lt: T.today() }, ...(req.role === 'ADMIN' ? {} : { queue: 'HR' }) }, 'assignee queue').lean(), w = new Waiting();
    for (const t of rows) { if (t.assignee) w.add(t.assignee); else await w.role(t.queue); }
    return { w, icon: 'life-buoy', link: 'hr-helpdesk', text: n => `Reminder: ${plural(n, 'helpdesk request')} past the target time` };
  } },
  document: { roles: ['ADMIN', 'HR'], async run() {
    const rows = await M('EmployeeDocument').find({ isDeleted: false, expiryDate: { $gt: '', $lte: T.addDays(T.today(), 30) } }, 'employee').lean(), who = await loginsOf(rows.map(r => r.employee)), w = new Waiting();
    rows.forEach(r => w.add(who.get(String(r.employee))));
    return { w, icon: 'file-clock', link: 'hr-docs', text: n => `Reminder: ${plural(n, 'document')} of yours expired or expiring within 30 days. Please upload the renewed copy.` };
  } },
};

/** POST /api/notifications/remind { kind, ref? } (Admin, HR, Manager) */
exports.remind = async (req, res) => {
  const b = req.body || {}, k = typeof b.kind === 'string' && Object.hasOwn(KINDS, b.kind) ? KINDS[b.kind] : null;
  if (!k) return T.bad(res, [['kind', `Reminder: ${Object.keys(KINDS).join(', ')}`]]);
  if (k.roles && !k.roles.includes(req.role)) return T.fail(res, 403, 'You cannot send this reminder.');
  if (k.module && req.role !== 'ADMIN' && (await offList()).includes(`${k.module}:${req.role}`)) return T.fail(res, 403, 'This module is switched off for your role. Ask your Admin.');
  const ref = T.clean(b.ref, 30).toUpperCase();
  if (k.ref && !ref) return T.bad(res, [['ref', 'Which record?']]);
  const out = await send(req, b.kind, ref);
  if (!out) return T.fail(res, 404, 'Nothing open was found for this reminder.');
  if (!out.others) return ok(res, { sent: 0, message: out.people ? 'Nobody else to remind: this is waiting for you.' : 'Nobody to remind: nothing is open, or the person has no login.' });
  ok(res, { sent: out.sent, message: out.sent ? `Reminder sent in the app to ${out.sent === 1 ? '1 person' : out.sent + ' people'}` : `Already reminded in the last ${REPEAT_HOURS} hours` });
};

/**
 * Sends one reminder kind as `req` (a signed-in user, or the scheduler's system identity). Nobody gets the same text twice
 * within REPEAT_HOURS. Returns null when nothing is open, else { people, others, sent }.
 */
async function send(req, kind, ref = '') {
  const r = await KINDS[kind].run(req, ref);
  if (!r) return null;
  const active = new Set((await User.find({ _id: { $in: [...r.w.users.keys()] }, isActive: true }, '_id').lean()).map(u => String(u._id)));
  const people = [...r.w.users].filter(([u]) => active.has(u)), others = people.filter(([u]) => u !== String(req.user._id));
  const since = new Date(Date.now() - REPEAT_HOURS * 3600000); let sent = 0;
  for (const [user, n] of others) {
    const text = r.text(n).slice(0, 300);
    if (await Notification.exists({ user, text, createdAt: { $gte: since } })) continue;
    sent += await inbox.toUsers([user], { icon: r.icon, text, link: r.link });
  }
  if (sent) await S.audit(req, 'Reminder', `Sent a ${kind} reminder to ${plural(sent, 'person').replace('persons', 'people')}`, ref || kind);
  return { people: people.length, others: others.length, sent };
}
exports.send = send;
exports.KINDS = KINDS;
function ok(res, data) { return res.json({ success: true, ...data }); }
