/**
 * Performance: employees' own goals, review cycles, improvement plans and development actions.
 *   Everyone    set their own goals and update progress on their goals; own development actions
 *   MANAGER     plans and development actions for their reporting tree (never a plan for themselves)
 *   HR, ADMIN   all of it; start review cycles
 */
const Goal = require('../models/Goal');
const PerformanceReview = require('../models/PerformanceReview');
const ReviewCycle = require('../models/ReviewCycle');
const ImprovementPlan = require('../models/ImprovementPlan');
const DevelopmentAction = require('../models/DevelopmentAction');
const Employee = require('../models/Employee');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const inbox = require('../services/inbox');
const { isHR, selfEmployee, reportsUnder } = require('../services/employeeAccess');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
async function tree(req) { const me = await selfEmployee(req); return me && req.role === 'MANAGER' ? reportsUnder(me._id) : []; }
/** May this request act for this employee (team or HR)? `self` allows your own record too. */
async function forEmployee(req, res, employeeId, { self }) {
  const me = await selfEmployee(req);
  const emp = employeeId ? await S.findEmployee(req, res, employeeId) : me;
  if (!emp) { if (!employeeId) T.fail(res, 403, 'Your login is not linked to an employee record.'); return null; }
  if (me && me._id.equals(emp._id)) { if (self) return emp; T.fail(res, 403, 'This cannot be done for yourself.'); return null; }
  if (isHR(req) || (await tree(req)).some(id => id.equals(emp._id))) return emp;
  T.fail(res, 403, 'This employee is not in your reporting team.'); return null;
}

/* ───────────── own goals ───────────── */

/** POST /api/performance/goals { title, kpi, target, weight, due } – a goal for yourself */
exports.addOwnGoal = async (req, res) => {
  const me = await T.me(req, res); if (!me) return;
  const b = req.body || {}, errs = [], v = { title: T.clean(b.title, 240), kpi: T.clean(b.kpi, 120), target: T.clean(b.target, 60), weight: Number(b.weight) || 0, due: b.due };
  if (v.title.length < 2) errs.push(['title', 'Describe the goal']);
  if (!(v.weight >= 0 && v.weight <= 100)) errs.push(['weight', 'Weight 0 to 100%']);
  if (!T.isoOk(v.due)) errs.push(['due', 'Due date must look like 2026-12-31']);
  if (errs.length) return T.bad(res, errs);
  const goalId = 'G' + (await Counter.next('goal', 100)), by = await S.actorName(req);
  await Goal.create({ goalId, employee: me._id, ...v, setBy: me._id, history: [{ by, action: 'Set by the employee' }] });
  await S.audit(req, 'Performance', `Set an own goal: ${v.title}`, goalId);
  if (me.reportingManager) await inbox.toEmployees([me.reportingManager], { icon: 'target', text: `${by} added a goal: ${v.title}`, link: 'hr-perf' });
  ok(res, { message: 'Goal added', id: goalId }, 201);
};

/** PATCH /api/performance/goals/:goalId { progress } – progress on one of your own goals */
exports.ownProgress = async (req, res) => {
  const me = await T.me(req, res); if (!me) return;
  const g = await Goal.findOne({ goalId: String(req.params.goalId || '').toUpperCase(), status: { $ne: 'Removed' } });
  if (!g || !g.employee.equals(me._id)) return T.fail(res, 404, 'Goal not found');
  const p = Number((req.body || {}).progress);
  if (!(Number.isInteger(p) && p >= 0 && p <= 100)) return T.bad(res, [['progress', 'Progress 0 to 100%']]);
  const by = await S.actorName(req);
  g.progress = p; g.status = p === 100 ? 'Completed' : 'Active'; g.history.push({ by, action: `Progress ${p}%` }); await g.save();
  await S.audit(req, 'Performance', `Updated own goal "${g.title}" to ${p}%`, g.goalId);
  ok(res, { message: p === 100 ? 'Goal completed' : `Progress ${p}%` });
};

/* ───────────── review cycles ───────────── */

/** GET /api/performance/cycles */
exports.cycles = async (req, res) => {
  const rows = await ReviewCycle.find().sort({ createdAt: -1 }).lean();
  ok(res, { current: rows[0] ? rows[0].name : null, items: rows.map(c => ({ name: c.name, people: c.people, by: c.byName, at: c.createdAt })) });
};

/** POST /api/performance/cycles (HR, Admin) { name } – a self-assessment for every active employee outside Management */
exports.startCycle = async (req, res) => {
  const name = T.clean((req.body || {}).name, 20);
  if (name.length < 2) return T.bad(res, [['name', 'Give the cycle a name, e.g. Q1 2027']]);
  if (await ReviewCycle.exists({ name })) return T.fail(res, 409, 'A cycle with this name already exists.');
  const emps = await Employee.find({ isActive: true, status: { $ne: 'Exited' }, department: { $ne: 'Management' } }, '_id').lean();
  let made = 0;
  for (const e of emps) {
    const exists = await PerformanceReview.exists({ employee: e._id, cycle: name });
    if (exists) continue;
    try { await PerformanceReview.create({ reviewId: 'R' + (await Counter.next('review', 100)), employee: e._id, cycle: name }); made++; } catch (err) { if (err.code !== 11000) throw err; }
  }
  const by = await S.actorName(req);
  await ReviewCycle.create({ name, people: emps.length, by: req.user._id, byName: by });
  await S.audit(req, 'Performance', `Started review cycle ${name} for ${emps.length} people`, name);
  await inbox.toEmployees(emps.map(e => e._id), { icon: 'target', text: `Review cycle ${name} started. Please complete your self-assessment.`, link: 'hr-perf' });
  ok(res, { message: `${name} started for ${emps.length} people`, created: made }, 201);
};

/* ───────────── improvement plans ───────────── */

async function planScope(req) {
  const me = await selfEmployee(req);
  if (isHR(req)) return null;
  return [...(me ? [me._id] : []), ...await tree(req)];
}
const planOut = (p, dir, mine) => ({ id: p.pipId, ...T.person(dir.get(String(p.employee))), reason: p.reason, actions: p.actions, start: p.start, end: p.end, status: p.status, checkins: p.checkins, mine });

/** GET /api/performance/plans */
exports.listPlans = async (req, res) => {
  const scope = await planScope(req), me = await selfEmployee(req);
  const rows = await ImprovementPlan.find(scope ? { employee: { $in: scope } } : {}).sort({ status: 1, start: -1 }).lean();
  const dir = await T.directory(rows.map(p => p.employee));
  ok(res, { items: rows.map(p => planOut(p, dir, !!(me && p.employee.equals(me._id)))) });
};

/** POST /api/performance/plans { employeeId, reason, actions: [..] | text, start, end } – reporting line or HR, never yourself */
exports.addPlan = async (req, res) => {
  const b = req.body || {}, errs = [];
  const actions = (Array.isArray(b.actions) ? b.actions : String(b.actions || '').split('\n')).map(x => T.clean(x, 300)).filter(Boolean).slice(0, 20);
  const reason = T.clean(b.reason, 2000);
  if (reason.length < 5) errs.push(['reason', 'Say what needs to improve']);
  if (!actions.length) errs.push(['actions', 'List the agreed actions']);
  if (!T.isoOk(b.start)) errs.push(['start', 'Start must look like 2026-12-07']);
  if (!T.isoOk(b.end) || (T.isoOk(b.start) && b.end <= b.start)) errs.push(['end', 'The review date must be after the start']);
  if (errs.length) return T.bad(res, errs);
  const emp = await forEmployee(req, res, b.employeeId, { self: false }); if (!emp) return;
  if (await ImprovementPlan.exists({ employee: emp._id, status: 'Active' })) return T.fail(res, 409, `${emp.name} already has an active plan.`);
  const pipId = 'PIP' + (await Counter.next('pip', 100)), by = await S.actorName(req);
  await ImprovementPlan.create({ pipId, employee: emp._id, reason, actions, start: b.start, end: b.end, createdBy: req.user._id, createdByName: by });
  await S.audit(req, 'Performance', `Started an improvement plan for ${emp.name}`, pipId);
  await inbox.toEmployees([emp._id], { icon: 'target', text: `An improvement plan was started with you (review on ${b.end})`, link: 'hr-perf' });
  ok(res, { message: `Plan started for ${emp.name}`, id: pipId }, 201);
};

async function loadPlan(req, res) {
  const p = await ImprovementPlan.findOne({ pipId: String(req.params.pipId || '').toUpperCase() });
  const scope = await planScope(req);
  if (!p || (scope && !scope.some(id => id.equals(p.employee)))) { T.fail(res, 404, 'Plan not found'); return null; }
  const me = await selfEmployee(req);
  if (me && p.employee.equals(me._id)) { T.fail(res, 403, 'Your manager or HR records check-ins and the outcome.'); return null; }
  return p;
}

/** POST /api/performance/plans/:pipId/checkins { note } */
exports.checkin = async (req, res) => {
  const p = await loadPlan(req, res); if (!p) return;
  const note = T.clean((req.body || {}).note, 2000);
  if (note.length < 3) return T.bad(res, [['note', 'Write the progress']]);
  if (p.status !== 'Active') return T.fail(res, 409, `This plan is ${p.status.toLowerCase()}.`);
  const by = await S.actorName(req);
  p.checkins.push({ date: T.today(), by, note }); await p.save();
  await S.audit(req, 'Performance', `Check-in on an improvement plan`, p.pipId);
  ok(res, { message: 'Check-in saved' });
};

/** POST /api/performance/plans/:pipId/outcome { outcome: Completed | Extended | Not met, note } */
exports.outcome = async (req, res) => {
  const p = await loadPlan(req, res); if (!p) return;
  const b = req.body || {}, note = T.clean(b.note, 2000);
  if (!['Completed', 'Extended', 'Not met'].includes(b.outcome)) return T.bad(res, [['outcome', 'Outcome: Completed, Extended or Not met']]);
  if (note.length < 3) return T.bad(res, [['note', 'Write a summary']]);
  if (p.status !== 'Active') return T.fail(res, 409, `This plan is already ${p.status.toLowerCase()}.`);
  const by = await S.actorName(req);
  p.checkins.push({ date: T.today(), by, note: `${b.outcome}: ${note}` });
  if (b.outcome === 'Extended') p.end = T.addDays(p.end, 30); else p.status = b.outcome;
  await p.save();
  await S.audit(req, 'Performance', `Improvement plan ${p.pipId}: ${b.outcome}`, p.pipId);
  await inbox.toEmployees([p.employee], { icon: 'target', text: `Your improvement plan: ${b.outcome.toLowerCase()}${b.outcome === 'Extended' ? ` to ${p.end}` : ''}`, link: 'hr-perf' });
  ok(res, { message: `Plan ${b.outcome.toLowerCase()}` });
};

/* ───────────── development actions ───────────── */

/** GET /api/performance/development */
exports.listDev = async (req, res) => {
  const scope = await planScope(req);
  const rows = await DevelopmentAction.find(scope ? { employee: { $in: scope } } : {}).sort({ due: 1 }).lean();
  const dir = await T.directory(rows.map(d => d.employee));
  ok(res, { items: rows.map(d => ({ id: d.devId, ...T.person(dir.get(String(d.employee))), kind: d.kind, action: d.action, due: d.due, status: d.status })) });
};

/** POST /api/performance/development { employeeId?, kind, action, due } – yourself, your team, or anyone (HR) */
exports.addDev = async (req, res) => {
  const b = req.body || {}, errs = [], action = T.clean(b.action, 300);
  if (!['Training', 'Certification', 'Mentoring', 'Stretch assignment'].includes(b.kind)) errs.push(['kind', 'Choose a type']);
  if (action.length < 3) errs.push(['action', 'Describe the action']);
  if (!T.isoOk(b.due)) errs.push(['due', 'Due must look like 2027-01-31']);
  if (errs.length) return T.bad(res, errs);
  const emp = await forEmployee(req, res, b.employeeId, { self: true }); if (!emp) return;
  const devId = 'DV' + (await Counter.next('dev', 100)), by = await S.actorName(req);
  await DevelopmentAction.create({ devId, employee: emp._id, kind: b.kind, action, due: b.due, createdBy: req.user._id, createdByName: by });
  await S.audit(req, 'Performance', `Development action for ${emp.name}: ${action}`, devId);
  ok(res, { message: 'Development action added', id: devId }, 201);
};

/** PATCH /api/performance/development/:devId { status } */
exports.devStatus = async (req, res) => {
  const d = await DevelopmentAction.findOne({ devId: String(req.params.devId || '').toUpperCase() });
  const scope = await planScope(req);
  if (!d || (scope && !scope.some(id => id.equals(d.employee)))) return T.fail(res, 404, 'Development action not found');
  const status = (req.body || {}).status;
  if (!['Planned', 'In progress', 'Done', 'Dropped'].includes(status)) return T.bad(res, [['status', 'Status: Planned, In progress, Done or Dropped']]);
  if (d.status === status) return ok(res, { message: 'Nothing changed' });
  d.status = status; await d.save();
  await S.audit(req, 'Performance', `Development action ${d.devId}: ${status}`, d.devId);
  ok(res, { message: 'Updated' });
};
