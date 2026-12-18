/** Scheduled jobs (Admin): see them with their recent runs, change time / on-off / escalation days, run one now. */
const ScheduledJob = require('../models/ScheduledJob');
const JobRun = require('../models/JobRun');
const J = require('../services/jobs');
const T = require('../services/teamScope');
const S = require('../services/employeeService');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const out = (d, runs) => ({ name: d._id, label: J.JOBS[d._id].label, enabled: d.enabled, time: d.time, params: d.params || {}, nextRunAt: d.nextRunAt, lastRunAt: d.lastRunAt || null, lastStatus: d.lastStatus || '', lastResult: d.lastResult || '', lastError: d.lastError || '', attempts: d.attempts || 0,
  runs: runs.filter(r => r.job === d._id).slice(0, 10).map(r => ({ at: r.startedAt, trigger: r.trigger, attempt: r.attempt, status: r.status, result: r.result || '', error: r.error || '', by: r.by || '' })) });

/** GET /api/security/jobs */
exports.list = async (req, res) => {
  await J.ensureJobs();
  const [docs, runs] = await Promise.all([ScheduledJob.find({ _id: { $in: Object.keys(J.JOBS) } }).lean(), JobRun.find().sort({ startedAt: -1 }).limit(100).lean()]);
  ok(res, { items: docs.map(d => out(d, runs)) });
};

/** PUT /api/security/jobs/:name { enabled?, time?, params?: { afterDays } } */
exports.update = async (req, res) => {
  const name = String(req.params.name || ''); if (!J.JOBS[name]) return T.fail(res, 404, 'Unknown job');
  await J.ensureJobs();
  const b = req.body || {}, set = {}, errs = [];
  if (b.enabled !== undefined) { if (typeof b.enabled !== 'boolean') errs.push(['enabled', 'true or false']); else set.enabled = b.enabled; }
  if (b.time !== undefined) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(b.time))) errs.push(['time', 'Time like 09:30']); else { set.time = b.time; set.nextRunAt = J.nextAt(b.time); } }
  if (b.params && b.params.weekday !== undefined) {
    if (name !== 'review-reminders') errs.push(['params', 'This job has no weekday']);
    else if (!(Number.isInteger(b.params.weekday) && b.params.weekday >= 0 && b.params.weekday <= 6)) errs.push(['params.weekday', 'Weekday 0 (Sunday) to 6 (Saturday)']);
    else set['params.weekday'] = b.params.weekday;
  }
  if (b.params && b.params.afterDays !== undefined) {
    if (name !== 'approval-escalation') errs.push(['params', 'This job has no settings']);
    else if (!(Number.isInteger(b.params.afterDays) && b.params.afterDays >= 1 && b.params.afterDays <= 30)) errs.push(['params.afterDays', 'Escalate after 1 to 30 days']);
    else set['params.afterDays'] = b.params.afterDays;
  }
  if (b.params && b.params.keep !== undefined) {
    if (name !== 'backup') errs.push(['params', 'This job has no settings']);
    else if (!(Number.isInteger(b.params.keep) && b.params.keep >= 1 && b.params.keep <= 90)) errs.push(['params.keep', 'Keep 1 to 90 backups']);
    else set['params.keep'] = b.params.keep;
  }
  if (errs.length) return T.bad(res, errs);
  if (!Object.keys(set).length) return ok(res, { message: 'Nothing changed' });
  set.updatedByName = await S.actorName(req);
  await ScheduledJob.updateOne({ _id: name }, { $set: set });
  await S.audit(req, 'Data', `Changed scheduled job ${J.JOBS[name].label}: ${Object.keys(set).filter(k => k !== 'updatedByName' && k !== 'nextRunAt').join(', ')}`, name);
  ok(res, { message: 'Saved' });
};

/** POST /api/security/jobs/:name/run – runs it now (does not move its next scheduled time) */
exports.runNow = async (req, res) => {
  const name = String(req.params.name || ''); if (!J.JOBS[name]) return T.fail(res, 404, 'Unknown job');
  await J.ensureJobs();
  const doc = await J.claim(name, { manual: true });
  if (!doc) return T.fail(res, 409, 'This job is running right now. Try again in a minute.');
  const by = await S.actorName(req);
  const r = await J.runClaimed(doc, 'Manual', by);
  await S.audit(req, 'Data', `Ran scheduled job ${J.JOBS[name].label} now: ${r.ok ? r.result : 'failed'}`, name);
  if (!r.ok) return T.fail(res, 500, `The job failed: ${r.error}`);
  ok(res, { message: r.result });
};
