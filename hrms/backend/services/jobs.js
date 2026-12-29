/**
 * Scheduled jobs. No extra package: a one-minute timer looks for jobs whose nextRunAt has passed (scheduled_jobs) and claims
 * each one atomically (lockedUntil), so a restart neither loses nor repeats a run and two servers never run the same job.
 * A failed run is retried after 5 and then 10 minutes; after the third failure it waits for its next daily time and Admin
 * is told. Every attempt is logged in job_runs. Times are the server's local time.
 *
 *   daily-reminders      the "Send reminder" kinds for everything waiting, plus exits about to end and probations ending
 *   approval-escalation  requests waiting longer than params.afterDays: to the approver's own approver (or HR), HR stage to Admin
 *   exit-access          disables the login once an approved exit's last working day has ended (the exit itself stays open)
 */
const ScheduledJob = require('../models/ScheduledJob');
const JobRun = require('../models/JobRun');
const Employee = require('../models/Employee');
const User = require('../models/User');
const EmployeeExit = require('../models/EmployeeExit');
const Notification = require('../models/Notification');
const inbox = require('./inbox');
const S = require('./employeeService');
const { approverOf } = require('./approver');
const { revokeAllForUser } = require('./session');

const LOCK_MINUTES = 15, MAX_ATTEMPTS = 3;
const today = () => S.localToday();
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const stamp = () => { const d = new Date(); return `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]}`; };

/** The identity jobs act as: Admin scope, no login and no employee record (so nothing is credited to a real person). */
const systemReq = () => ({ role: 'ADMIN', user: { _id: null, name: 'Scheduler (automatic)' }, _self: null, ip: 'scheduler' });

/* ───────────── jobs ───────────── */

async function dailyReminders() {
  const R = require('../controllers/reminderController');
  const req = systemReq(), done = [];
  for (const kind of ['leave', 'correction', 'overtime', 'claim', 'onboarding', 'profile', 'shift', 'requisition', 'payroll', 'ticket', 'document', 'document-hr', 'docreq', 'policy', 'task', 'task-overdue', 'task-overdue-assigner', 'hold', 'ptslabs']) {
    const r = await R.send(req, kind);
    if (r && r.sent) done.push(`${kind} ${r.sent}`);
  }
  // exits ending within 7 days with open checklist items
  for (const x of await EmployeeExit.find({ status: 'Serving notice', lastWorkingDay: { $gte: today(), $lte: addDays(today(), 7) } }, 'exitId checklist').lean()) {
    if (!x.checklist.some(c => !c.done)) continue;
    const r = await R.send(req, 'exit', x.exitId); if (r && r.sent) done.push(`exit ${x.exitId} ${r.sent}`);
  }
  // HR-024: probations ending within 15 days
  // an extended probation (probationEnd "Jun 2027") is reminded before the new end, the same date the dashboard shows
  for (const e of await Employee.find({ status: 'Probation', isActive: true }, 'employeeId dateOfJoining probationMonths probationEnd').lean()) {
    if (!e.dateOfJoining) continue;
    const end = require('./dashboard').probationEnd(e);
    if (end < today() || end > addDays(today(), 15)) continue;
    const r = await R.send(req, 'probation', e.employeeId); if (r && r.sent) done.push(`probation ${e.employeeId} ${r.sent}`);
  }
  return done.length ? `Sent: ${done.join(', ')}` : 'Nothing new to remind';
}

const ESCALATE = [
  { model: 'LeaveRequest', id: 'requestId', word: 'leave request', link: 'hr-leave' },
  { model: 'AttendanceCorrection', id: 'requestId', word: 'attendance correction', link: 'hr-attendance' },
  { model: 'Overtime', id: 'otId', word: 'overtime claim', link: 'hr-attendance', noHrStep: true },
];
async function escalations(params) {
  const days = Math.max(1, Number(params.afterDays) || 3), before = new Date(Date.now() - days * 86400000);
  const since = new Date(Date.now() - 20 * 3600000), cache = new Map(); let sent = 0, items = 0;
  const notify = async (users, text, link) => {
    for (const u of users.filter(Boolean)) {
      if (await Notification.exists({ user: u, text, createdAt: { $gte: since } })) continue;
      sent += await inbox.toUsers([u], { email: 'reminder', icon: 'alarm-clock', text, link });
    }
  };
  const roleUsers = async role => (await User.find({ role, isActive: true }, '_id').lean()).map(u => u._id);
  for (const c of ESCALATE) {
    const M = require('../models/' + c.model);
    const stages = [['Pending', 'createdAt']].concat(c.noHrStep ? [] : [['Manager approved', 'updatedAt']]);
    for (const [status, field] of stages) {
      for (const r of await M.find({ status, [field]: { $lte: before } }, `${c.id} employee`).lean()) {
        const e = await Employee.findById(r.employee, 'name reportingManager').lean(); if (!e) continue;
        items++;
        const text = `Escalation: ${e.name}'s ${c.word} ${r[c.id]} has waited more than ${days} days for ${status === 'Pending' ? 'the first approval' : 'HR approval'}`;
        if (status === 'Pending') {
          // the person who should have acted, then the approver above them; HR when there is nobody above
          const first = await approverOf(e, { cache });
          const firstEmp = first && await Employee.findOne({ user: first }, 'reportingManager').lean();
          const above = firstEmp && await approverOf(firstEmp, { cache });
          await notify(above ? [above] : await roleUsers('HR'), text, c.link);
        } else await notify(await roleUsers('ADMIN'), text, c.link);
      }
    }
  }
  // HR-115 (decided 18 Dec 2026): helpdesk requests past their resolve-by date are escalated once (again after a reopen or a
  // new priority) to the level above the team: Admin, plus the assignee
  const T2 = require('../models/HelpdeskTicket');
  for (const t of await T2.find({ status: { $nin: ['Resolved', 'Closed'] }, dueDate: { $lt: today() }, escalatedAt: null }, 'ticketId subject queue dueDate assignee raisedBy').lean()) {
    const claimed = await T2.findOneAndUpdate({ _id: t._id, escalatedAt: null }, { $set: { escalatedAt: new Date() }, $push: { history: { by: 'Scheduler', action: `Escalated to Admin: past the resolve-by date ${t.dueDate}` } } });
    if (!claimed) continue;
    items++;
    const to = [...await roleUsers('ADMIN'), ...(t.assignee ? [t.assignee] : [])];
    await notify([...new Set(to.map(String))].filter(u => u !== String(t.raisedBy)), `Escalation: helpdesk request ${t.ticketId} (${t.subject}) is past its resolve-by date ${t.dueDate}`, 'hr-helpdesk');
  }
  if (sent) await S.audit(systemReq(), 'Reminder', `Escalated ${items} overdue request(s): ${sent} notification(s)`, 'ESCALATION');
  return `${items} overdue request(s), ${sent} notification(s) sent`;
}

async function exitAccess() {
  const list = await EmployeeExit.find({ status: 'Serving notice', lastWorkingDay: { $lt: today() }, loginDisabled: { $ne: true } });
  let n = 0;
  for (const x of list) {
    const emp = await Employee.findById(x.employee);
    if (!emp) continue;
    if (emp.user) {
      // an Admin's login is left alone: another Admin must act on it
      const u = await User.findById(emp.user, 'role isActive').lean();
      if (u && u.role === 'ADMIN') { if (x.hist.some(h => h.includes('Admin login NOT disabled'))) continue; x.hist.push(`${stamp()} · Last working day ended; Admin login NOT disabled automatically`); await x.save(); continue; }
      await User.updateOne({ _id: emp.user }, { $set: { isActive: false } });
      await revokeAllForUser(emp.user, 'last working day ended');
    }
    // claim on the exit row itself, so a parallel run cannot do it twice
    const claimed = await EmployeeExit.findOneAndUpdate({ _id: x._id, loginDisabled: { $ne: true }, status: 'Serving notice' }, { $set: { loginDisabled: true }, $push: { hist: `${stamp()} · Last working day ${x.lastWorkingDay} ended: ${emp.user ? 'login disabled automatically' : 'no login to disable'}` } });
    if (!claimed) continue;
    n++;
    await S.audit(systemReq(), 'Exit', `${emp.name}: last working day ${x.lastWorkingDay} ended, ${emp.user ? 'login disabled' : 'no login'}; exit still open`, x.exitId);
    await inbox.toRoles(['HR'], { icon: 'door-open', text: `${emp.name}'s last working day has ended. Login disabled; finish the exit checklist.`, link: 'hr-exit' });
  }
  return `${n} login(s) disabled`;
}

/**
 * HR-107 / HR-011: birthday and work-anniversary greetings. The person gets a greeting. For a work anniversary their reporting
 * manager and HR get a reminder; for a birthday only HR (decided 17 Dec 2026: birthdays are seen by the person, HR and Admin
 * only – date of birth is personal). 29 February counts on 28 February in other years. Once a day per person.
 */
async function greetings() {
  const day = today(), yr = +day.slice(0, 4), since = new Date(Date.now() - 20 * 3600000), { onDay } = require('./celebrate');
  const emps = await Employee.find({ isActive: true, status: { $ne: 'Exited' } }, 'name user reportingManager dateOfJoining personal.dob').lean();
  const hr = (await User.find({ role: 'HR', isActive: true }, '_id').lean()).map(u => u._id);
  let n = 0;
  const say = async (users, text, icon) => { for (const u of users.filter(Boolean)) { if (await Notification.exists({ user: u, text, createdAt: { $gte: since } })) continue; n += await inbox.toUsers([u], { icon, text, link: 'hr-me' }); } };
  for (const e of emps) {
    const dob = e.personal && e.personal.dob, doj = e.dateOfJoining ? new Date(e.dateOfJoining).toISOString().slice(0, 10) : '';
    const mgr = e.reportingManager ? (await Employee.findById(e.reportingManager, 'user').lean() || {}).user : null;
    if (dob && /^\d{4}-\d{2}-\d{2}/.test(String(dob)) && onDay(String(dob).slice(5, 10), day)) {
      await say([e.user], `Happy birthday, ${e.name.split(' ')[0]}! Best wishes from everyone at work.`, 'cake');
      await say(hr.filter(u => String(u) !== String(e.user)), `Today is ${e.name}'s birthday`, 'cake'); // not the manager (decided)
    }
    if (doj && onDay(doj.slice(5, 10), day) && +doj.slice(0, 4) < yr) {
      const years = yr - +doj.slice(0, 4);
      await say([e.user], `Happy work anniversary, ${e.name.split(' ')[0]}: ${years} year${years === 1 ? '' : 's'} with us today!`, 'party-popper');
      await say([mgr, ...hr].filter(u => String(u) !== String(e.user)), `${e.name} completes ${years} year${years === 1 ? '' : 's'} today`, 'party-popper');
    }
  }
  return n ? `${n} greeting(s) and reminder(s) sent` : 'No birthdays or work anniversaries today';
}

/** HR-038: weekly reminders for open reviews of the newest cycle, until they are complete (runs on params.weekday; Run now always sends). */
async function reviewReminders(params, { trigger } = {}) {
  const day = Number(params.weekday ?? 1);
  if (trigger !== 'Manual' && new Date().getDay() !== day) return `Weekly: runs on ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][day]}s`;
  const R = require('../controllers/reminderController');
  const r = await R.send(systemReq(), 'review');
  return r && r.sent ? `Sent ${r.sent} review reminder(s)` : 'No open reviews to remind';
}

/** HR-128: nightly backup to the server folder, keeping the newest params.keep scheduled copies. */
async function scheduledBackup(params) { return require('../controllers/securityController').runScheduledBackup(systemReq(), Number(params.keep) || 14); }
/** HR-130: anonymise exited records past the retention period. Off until Admin switches it on (it cannot be undone). */
async function retentionJob() { return require('../controllers/securityController').runRetention(systemReq()); }

/** HR-060: posts monthly credits and anything missed to the leave ledger of every active employee. */
async function leaveLedger() {
  const L = require('./leaveLedger'), year = +today().slice(0, 4); let n = 0;
  for (const e of await Employee.find({ isActive: true, status: { $ne: 'Exited' } }, '_id').lean()) n += await L.sync(e._id, year);
  return n ? `${n} ledger line(s) posted` : 'The ledger is up to date';
}

const JOBS = {
  'daily-reminders': { label: 'Daily reminders', time: '09:30', run: dailyReminders },
  'approval-escalation': { label: 'Approval escalation', time: '10:00', params: { afterDays: 3 }, run: escalations },
  'exit-access': { label: 'Disable login after the last working day', time: '00:15', runAtStart: true, run: exitAccess },
  'review-reminders': { label: 'Weekly review reminders', time: '09:45', params: { weekday: 1 }, run: reviewReminders },
  greetings: { label: 'Birthday and work-anniversary greetings', time: '09:00', run: greetings },
  'leave-ledger': { label: 'Leave ledger and monthly credits', time: '00:30', run: leaveLedger },
  backup: { label: 'Nightly backup', time: '02:00', params: { keep: 14 }, run: scheduledBackup },
  retention: { label: 'Anonymise records past retention', time: '03:00', enabled: false, run: retentionJob },
};

/* ───────────── runner ───────────── */

/** Next occurrence of HH:MM (local) after `from`. */
function nextAt(time, from = new Date()) {
  const [h, m] = time.split(':').map(Number), d = new Date(from);
  d.setHours(h, m, 0, 0);
  if (d <= from) d.setDate(d.getDate() + 1);
  return d;
}

async function ensureJobs() {
  for (const [name, j] of Object.entries(JOBS)) {
    await ScheduledJob.updateOne({ _id: name }, { $setOnInsert: { _id: name, enabled: j.enabled !== false, time: j.time, params: j.params || {}, nextRunAt: j.runAtStart ? new Date() : nextAt(j.time), attempts: 0 } }, { upsert: true });
  }
}

async function claim(name, { manual = false } = {}) {
  const now = new Date();
  const filter = { _id: name, $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }] };
  if (!manual) Object.assign(filter, { enabled: true, nextRunAt: { $lte: now } });
  return ScheduledJob.findOneAndUpdate(filter, { $set: { lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60000) } }, { new: true }).lean();
}

async function runClaimed(doc, trigger, by = '') {
  const j = JOBS[doc._id], attempt = trigger === 'Manual' ? 1 : (doc.attempts || 0) + 1;
  const log = await JobRun.create({ job: doc._id, trigger: attempt > 1 ? 'Retry' : trigger, attempt, by });
  try {
    const result = String(await j.run(doc.params || {}, { trigger }) || 'Done').slice(0, 500);
    await JobRun.updateOne({ _id: log._id }, { $set: { status: 'Succeeded', finishedAt: new Date(), result } });
    const set = { lockedUntil: null, lastRunAt: new Date(), lastStatus: 'Succeeded', lastResult: result, lastError: '' };
    if (trigger !== 'Manual') Object.assign(set, { attempts: 0, nextRunAt: nextAt(doc.time || j.time) });
    await ScheduledJob.updateOne({ _id: doc._id }, { $set: set });
    return { ok: true, result };
  } catch (e) {
    const error = String(e && e.message || e).slice(0, 500);
    console.error(`[jobs] ${doc._id} failed (attempt ${attempt}):`, error);
    await JobRun.updateOne({ _id: log._id }, { $set: { status: 'Failed', finishedAt: new Date(), error } });
    const set = { lockedUntil: null, lastRunAt: new Date(), lastStatus: 'Failed', lastError: error };
    if (trigger !== 'Manual') {
      if (attempt < MAX_ATTEMPTS) Object.assign(set, { attempts: attempt, nextRunAt: new Date(Date.now() + 5 * 60000 * 2 ** (attempt - 1)) });
      else {
        Object.assign(set, { attempts: 0, nextRunAt: nextAt(doc.time || j.time) });
        await inbox.toRoles(['ADMIN'], { email: 'job_failed', icon: 'triangle-alert', text: `Scheduled job "${j.label}" failed ${MAX_ATTEMPTS} times: ${error.slice(0, 120)}`, link: 'hr-security' }).catch(() => {});
      }
    }
    await ScheduledJob.updateOne({ _id: doc._id }, { $set: set });
    return { ok: false, error };
  }
}

async function tick() {
  for (const name of Object.keys(JOBS)) {
    const doc = await claim(name);
    if (doc) await runClaimed(doc, 'Schedule');
  }
  // emails waiting for a retry (services/mail: at most 3 tries, 1 / 5 / 15 minutes apart)
  try { await require('./mail').retryDue(); } catch (e) { console.error('[mail] retry', e.message); }
}

let timer = null;
/** Called once by server.js after the database connects. JOBS_DISABLED=true switches the timer off (e.g. a second instance). */
async function startJobs() {
  if (timer || process.env.JOBS_DISABLED === 'true') return;
  await ensureJobs();
  let busy = false;
  const beat = async () => { if (busy) return; busy = true; try { await tick(); } catch (e) { console.error('[jobs]', e.message); } finally { busy = false; } };
  timer = setInterval(beat, 60000); timer.unref();
  setTimeout(beat, 5000).unref();
}

module.exports = { scheduledBackup, retentionJob, greetings, reviewReminders, JOBS, nextAt, ensureJobs, claim, runClaimed, tick, startJobs, exitAccess, escalations, dailyReminders, systemReq };
