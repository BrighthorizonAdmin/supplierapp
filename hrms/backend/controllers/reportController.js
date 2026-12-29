/**
 * Scheduled reports (HR, Admin). A background job emails due reports as CSV; without NOTIFY_EMAIL_ENABLED=true and SMTP
 * nothing is emailed and the schedule records why.
 */
const ReportSchedule = require('../models/ReportSchedule');
const User = require('../models/User');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const R = require('../services/reports');
const { sendNotice, noticesEnabled } = require('../services/notify');
const { offList } = require('../middleware/moduleGate');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const FREQ = ['Daily, 9 AM', 'Weekly, Monday 9 AM', 'Monthly, 1st'];
const GROUPS = { 'HR team': ['HR'], 'Admin team': ['ADMIN'], 'All managers': ['MANAGER'] };
const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** The next 9 AM (server time) for a frequency, after `from`. */
function nextRun(freq, from = new Date()) {
  const d = new Date(from); d.setSeconds(0, 0);
  const at9 = x => { const y = new Date(x); y.setHours(9, 0, 0, 0); return y; };
  if (freq === 'Daily, 9 AM') { let n = at9(d); if (n <= from) n.setDate(n.getDate() + 1); return n; }
  if (freq === 'Weekly, Monday 9 AM') { let n = at9(d); while (n.getDay() !== 1 || n <= from) n.setDate(n.getDate() + 1); return n; }
  let n = at9(new Date(d.getFullYear(), d.getMonth(), 1)); if (n <= from) n = at9(new Date(d.getFullYear(), d.getMonth() + 1, 1)); return n;
}
/** The active logins behind a recipients text. Only people with a login can receive a report, never an outside address. */
async function recipientUsers(text) {
  const parts = String(text).split(',').map(x => x.trim()).filter(Boolean), users = new Map(), unknown = [];
  for (const p of parts) {
    const found = GROUPS[p] ? await User.find({ role: { $in: GROUPS[p] }, isActive: true }, 'email role').lean()
      : EMAIL_RX.test(p) ? await User.find({ email: p.toLowerCase(), isActive: true }, 'email role').lean() : [];
    if (!found.length && !GROUPS[p]) unknown.push(p);
    found.forEach(u => users.set(String(u._id), u));
  }
  return { users: [...users.values()], unknown, count: parts.length };
}
/** May this role receive this report? Same rule as the screens, including modules Admin switched off. */
const mayReceive = (role, report, off) => role === 'ADMIN' || ((role === 'HR' || (role === 'MANAGER' && R.MANAGER_OK.includes(report))) && !off.includes(`${R.MODULE[report]}:${role}`));

/** Builds and emails one schedule; records the result. Never throws. Roles are checked again at sending time. */
async function runOne(s) {
  let result;
  try {
    const off = await offList(), { users } = await recipientUsers(s.recipients), to = users.filter(u => mayReceive(u.role, s.report, off));
    if (!to.length) result = 'Not sent: no active login that may receive this report';
    else {
      // built for the least-privileged person on the list, as on the Reports page (pay columns only when everyone is HR or Admin)
      const rows = await R.build(s.report, { admin: to.every(u => u.role === 'ADMIN'), hr: to.every(u => ['ADMIN', 'HR'].includes(u.role)) });
      const r = await sendNotice(to.map(u => u.email), `${R.NAMES[s.report]} report`, `The ${R.NAMES[s.report]} report from Buvvas One is attached (${rows.length - 1} rows).`, [{ filename: `${s.report}-report.csv`, content: R.csv(rows), contentType: 'text/csv; charset=utf-8' }], { event: 'scheduled_report' });
      const accepted = r.sent - (r.queued || 0);
      result = r.sent ? `${accepted ? `Sent to ${accepted} ${accepted === 1 ? 'person' : 'people'}` : ''}${accepted && r.queued ? '; ' : ''}${r.queued ? `${r.queued} waiting to retry (Microsoft asked to try later)` : ''}${r.skipped ? `; ${r.skipped} not sent: ${r.reason}` : ''}` : `Not sent: ${r.reason}`;
    }
  } catch (e) { console.error('[reports]', e); result = 'Failed: the report could not be built'; }
  await ReportSchedule.updateOne({ _id: s._id }, { $set: { lastRunAt: new Date(), lastResult: result } });
  return result;
}
/** The background job. A schedule's next time is moved on before sending, so it cannot go out twice. */
async function runDue() {
  let n = 0;
  for (const s of await ReportSchedule.find({ active: true, nextRunAt: { $lte: new Date() } }).lean()) {
    const mine = await ReportSchedule.findOneAndUpdate({ _id: s._id, active: true, nextRunAt: s.nextRunAt }, { $set: { nextRunAt: nextRun(s.frequency) } }, { new: true }).lean();
    if (mine) { await runOne(mine); n++; }
  }
  return n;
}
let timer = null;
/** Checks every minute for reports that are due (called once by server.js). */
function startScheduler() {
  if (timer) return;
  let busy = false;
  timer = setInterval(async () => { if (busy) return; busy = true; try { await runDue(); } catch (e) { console.error('[reports]', e.message); } finally { busy = false; } }, 60000);
  timer.unref();
}

const out = s => ({ id: s.scheduleId, rep: s.report, name: R.NAMES[s.report], freq: s.frequency, to: s.recipients, nextRunAt: s.nextRunAt, lastRunAt: s.lastRunAt || null, lastResult: s.lastResult || '', by: s.createdByName });

/** GET /api/reports/schedules */
exports.list = async (req, res) => ok(res, { items: (await ReportSchedule.find({ active: true }).sort({ createdAt: -1 }).lean()).map(out), reports: R.NAMES, groups: Object.keys(GROUPS), emailOn: noticesEnabled() });

/** GET /api/reports/kpis – KPI definitions with current values (HR-119) */
exports.kpis = async (req, res) => { const items = await R.kpis(); await S.audit(req, 'Export', 'Viewed the HR KPIs', 'kpis'); ok(res, { items, reports: R.NAMES }); };

/** GET /api/reports/attendance-trend – attendance % by month, from the attendance records */
exports.attendanceTrend = async (req, res) => ok(res, { items: await R.attendanceTrend(6) });

/** POST /api/reports/schedules { report, frequency, recipients } */
exports.create = async (req, res) => {
  const b = req.body || {}, errs = [];
  const known = typeof b.report === 'string' && Object.hasOwn(R.NAMES, b.report), off = await offList();
  if (!known) errs.push(['report', 'Choose a report']);
  if (!FREQ.includes(b.frequency)) errs.push(['frequency', `How often: ${FREQ.join(', ')}`]);
  const recipients = T.clean(b.recipients, 500), rec = await recipientUsers(recipients);
  if (!rec.count || rec.count > 20) errs.push(['recipients', `Send to: ${Object.keys(GROUPS).join(', ')}, or the email addresses of people with a login, separated by commas`]);
  else if (rec.unknown.length) errs.push(['recipients', `No active login for: ${rec.unknown.join(', ')}. Reports go only to people with a login.`]);
  else if (known && !rec.users.every(u => mayReceive(u.role, b.report, off))) errs.push(['recipients', R.MANAGER_OK.includes(b.report) ? 'Some of these people may not see this report.' : `The ${R.NAMES[b.report]} report has personal or pay details: it can go only to HR and Admin.`]);
  if (errs.length) return T.bad(res, errs);
  if (!mayReceive(req.role, b.report, off)) return T.fail(res, 403, 'This module is switched off for your role. Ask your Admin.');
  const scheduleId = 'RS' + (await Counter.next('reportSchedule', 100)), by = await S.actorName(req);
  const s = await ReportSchedule.create({ scheduleId, report: b.report, frequency: b.frequency, recipients, nextRunAt: nextRun(b.frequency), createdBy: req.user._id, createdByName: by });
  await S.audit(req, 'Reports', `Scheduled the ${R.NAMES[b.report]} report (${b.frequency}) to ${recipients}`, scheduleId);
  ok(res, { message: `Report scheduled; first run ${s.nextRunAt.toLocaleString('en-IN')}`, item: out(s) }, 201);
};

/** DELETE /api/reports/schedules/:id – stops it (the record stays) */
exports.stop = async (req, res) => {
  const s = await ReportSchedule.findOneAndUpdate({ scheduleId: String(req.params.id || '').toUpperCase(), active: true }, { $set: { active: false } }, { new: true });
  if (!s) return T.fail(res, 404, 'Schedule not found');
  await S.audit(req, 'Reports', `Stopped the scheduled ${R.NAMES[s.report]} report`, s.scheduleId);
  ok(res, { message: 'Schedule stopped' });
};

/** POST /api/reports/schedules/:id/run – send it now */
exports.runNow = async (req, res) => {
  const s = await ReportSchedule.findOne({ scheduleId: String(req.params.id || '').toUpperCase(), active: true }).lean();
  if (!s) return T.fail(res, 404, 'Schedule not found');
  const result = await runOne(s);
  await S.audit(req, 'Reports', `Ran the scheduled ${R.NAMES[s.report]} report now: ${result}`, s.scheduleId);
  ok(res, { message: result });
};

/** GET /api/reports/:key.csv – a report built on the server */
exports.download = async (req, res) => {
  const key = String(req.params.key || '');
  if (!Object.hasOwn(R.NAMES, key)) return T.fail(res, 404, 'Unknown report');
  if (!mayReceive(req.role, key, await offList())) return T.fail(res, 403, 'This module is switched off for your role. Ask your Admin.');
  const rows = await R.build(key, { admin: req.role === 'ADMIN', hr: ['ADMIN', 'HR'].includes(req.role), month: /^\d{4}-(0[1-9]|1[0-2])$/.test(String(req.query.month || '')) ? req.query.month : '', year: /^20\d{2}$/.test(String(req.query.year || '')) && +req.query.year <= new Date().getFullYear() ? +req.query.year : '' }); // HR-117: ?year= for leave, turnover, joiners
  await S.audit(req, 'Export', `Downloaded the ${R.NAMES[key]} report`, key);
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${key}-report.csv"` }); res.send(R.csv(rows));
};

/** GET /api/reports/:key.json – HR-117: the same rows as the CSV, for the Reports page (same permissions, not logged as an export) */
exports.rows = async (req, res) => {
  const key = String(req.params.key || '');
  if (!Object.hasOwn(R.NAMES, key)) return T.fail(res, 404, 'Unknown report');
  if (!mayReceive(req.role, key, await offList())) return T.fail(res, 403, 'This module is switched off for your role. Ask your Admin.');
  const rows = await R.build(key, { admin: req.role === 'ADMIN', hr: ['ADMIN', 'HR'].includes(req.role), month: /^\d{4}-(0[1-9]|1[0-2])$/.test(String(req.query.month || '')) ? req.query.month : '', year: /^20\d{2}$/.test(String(req.query.year || '')) && +req.query.year <= new Date().getFullYear() ? +req.query.year : '' });
  res.json({ success: true, key, name: R.NAMES[key], rows });
};

exports.startScheduler = startScheduler;
exports.runDue = runDue;
exports.nextRun = nextRun;
