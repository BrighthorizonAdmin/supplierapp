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
const { isHR, selfEmployee } = require('../services/employeeAccess');
const { offList } = require('../middleware/moduleGate');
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

/** Items decided by the reporting manager first (or HR when there is none), then by HR. */
async function approvals(req, model, { first, second, word, link, icon }) {
  const rows = await M(model).find({ employee: { $in: await T.teamIds(req) }, status: { $in: [first, second].filter(Boolean) } }, 'employee status').lean();
  const emps = new Map((await Employee.find({ _id: { $in: rows.map(r => r.employee) } }, 'reportingManager').lean()).map(e => [String(e._id), e]));
  const mgr = await loginsOf([...emps.values()].map(e => e.reportingManager)), w = new Waiting(); let hr = 0;
  for (const r of rows) { const m = r.status === first && mgr.get(String((emps.get(String(r.employee)) || {}).reportingManager)); if (m) w.add(m); else hr++; }
  if (hr) await w.role('HR', hr);
  return { w, icon, link, text: n => `Reminder: ${plural(n, word)} waiting for your decision` };
}
const oneEmployee = async (req, ref) => { const e = T.EMP_ID_RX.test(ref) ? await Employee.findOne({ employeeId: ref, isActive: true }).lean() : null; return e && await T.inTeam(req, e._id) ? e : null; };
const toManagerOf = async (e, w) => { const u = (await loginsOf([e.reportingManager])).get(String(e.reportingManager)); if (u) w.add(u); else await w.role('HR'); };

const KINDS = {
  leave: { run: req => approvals(req, 'LeaveRequest', { first: 'Pending', second: 'Manager approved', word: 'leave request', link: 'hr-leave', icon: 'plane' }) },
  correction: { run: req => approvals(req, 'AttendanceCorrection', { first: 'Pending', second: 'Manager approved', word: 'attendance correction', link: 'hr-attendance', icon: 'clock' }) },
  claim: { module: 'claims', run: req => approvals(req, 'Reimbursement', { first: 'Manager approval', second: 'Finance approval', word: 'expense claim', link: 'hr-claims', icon: 'hand-coins' }) },
  overtime: { run: req => approvals(req, 'Overtime', { first: 'Pending', word: 'overtime claim', link: 'hr-attendance', icon: 'timer' }) },
  profile: { roles: ['ADMIN', 'HR'], async run() {
    const n = await M('CorrectionRequest').countDocuments({ status: 'Pending' }), w = new Waiting(); if (n) await w.role('HR', n);
    return { w, icon: 'file-pen', link: 'hr-employees', text: k => `Reminder: ${plural(k, 'profile correction')} waiting for HR` };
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
  onboarding: { ref: true, module: 'onboarding', async run(req, ref) {
    const o = await M('Onboarding').findOne({ obId: ref, status: 'In progress' }).lean(); if (!o) return null;
    if (!isHR(req)) { const m = await selfEmployee(req); if (!m || !o.reportsTo || !m._id.equals(o.reportsTo)) return null; }
    const open = o.tasks.filter(t => !t.done), w = new Waiting(), mgr = (await loginsOf([o.reportsTo])).get(String(o.reportsTo)); let hr = 0;
    for (const t of open) { if (t.owner === 'Manager' && mgr) w.add(mgr); else hr++; }
    if (hr) await w.role('HR', hr);
    return { w, icon: 'clipboard-check', link: 'hr-onboard', text: n => `Reminder: ${plural(n, 'onboarding task')} open for ${o.name} (joining ${o.joiningDate})` };
  } },
  exit: { ref: true, async run(req, ref) {
    const x = await M('EmployeeExit').findOne({ exitId: ref, status: 'Serving notice' }).lean(); if (!x || !(await T.inTeam(req, x.employee))) return null;
    const e = await Employee.findById(x.employee, 'name reportingManager').lean(), open = x.checklist.filter(c => !c.done).length, w = new Waiting();
    if (open) { await toManagerOf(e, w); await w.role('HR'); }
    return { w, icon: 'door-open', link: 'hr-exit', text: () => `Reminder: ${e.name} leaves on ${x.lastWorkingDay}. ${plural(open, 'exit task')} still open.` };
  } },
  review: { async run(req) {
    const c = await M('ReviewCycle').findOne().sort({ createdAt: -1 }).lean(), now = T.today(), cycle = c ? c.name : `Q${Math.floor((+now.slice(5, 7) - 1) / 3) + 1} ${now.slice(0, 4)}`;
    const rows = await M('PerformanceReview').find({ cycle, employee: { $in: await T.teamIds(req) }, status: { $ne: 'Completed' } }, 'employee status').lean();
    const emps = new Map((await Employee.find({ _id: { $in: rows.map(r => r.employee) } }, 'user reportingManager').lean()).map(e => [String(e._id), e])), mgr = await loginsOf([...emps.values()].map(e => e.reportingManager)), w = new Waiting();
    for (const r of rows) { const e = emps.get(String(r.employee)); if (e) w.add(r.status === 'Self-assessment' ? e.user : mgr.get(String(e.reportingManager))); }
    return { w, icon: 'target', link: 'hr-perf', text: n => `Reminder: ${plural(n, 'performance review')} in ${cycle} waiting for you` };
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
  const r = await k.run(req, ref);
  if (!r) return T.fail(res, 404, 'Nothing open was found for this reminder.');
  const active = new Set((await User.find({ _id: { $in: [...r.w.users.keys()] }, isActive: true }, '_id').lean()).map(u => String(u._id)));
  const people = [...r.w.users].filter(([u]) => active.has(u)), others = people.filter(([u]) => u !== String(req.user._id));
  if (!others.length) return ok(res, { sent: 0, message: people.length ? 'Nobody else to remind: this is waiting for you.' : 'Nobody to remind: nothing is open, or the person has no login.' });
  const since = new Date(Date.now() - REPEAT_HOURS * 3600000); let sent = 0;
  for (const [user, n] of others) {
    const text = r.text(n).slice(0, 300);
    if (await Notification.exists({ user, text, createdAt: { $gte: since } })) continue;
    sent += await inbox.toUsers([user], { icon: r.icon, text, link: r.link });
  }
  if (sent) await S.audit(req, 'Reminder', `Sent a ${b.kind} reminder to ${plural(sent, 'person').replace('persons', 'people')}`, ref || b.kind);
  ok(res, { sent, message: sent ? `Reminder sent in the app to ${sent === 1 ? '1 person' : sent + ' people'}` : `Already reminded in the last ${REPEAT_HOURS} hours` });
};
function ok(res, data) { return res.json({ success: true, ...data }); }
