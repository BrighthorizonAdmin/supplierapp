/**
 * Manager: team tasks and team performance (goals and reviews).
 * Managers can create, edit and cancel only the tasks they assigned, only for people in their reporting tree.
 * HR and Admin can use the same routes company-wide.
 */
const Task = require('../models/Task');
const Goal = require('../models/Goal');
const PerformanceReview = require('../models/PerformanceReview');
const Employee = require('../models/Employee');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const inbox = require('../services/inbox');
const { isHR } = require('../services/employeeAccess');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const ID = /^[a-f\d]{24}$/i;

/* ───────────── Tasks ───────────── */

const taskRow = (t, dir, today) => ({
  id: t.taskId, title: t.title, description: t.description, priority: t.priority, due: t.due, status: t.status, progress: t.progress,
  overdue: !['Done', 'Cancelled'].includes(t.status) && t.due < today, assignedTo: T.person(dir.get(String(t.assignedTo))), assignedBy: T.person(dir.get(String(t.assignedBy))),
  completedAt: t.completedAt, createdAt: t.createdAt,
});

function taskInput(b, partial = false) {
  const errs = [], v = {};
  if (!partial || b.title !== undefined) { v.title = T.clean(b.title, 200); if (v.title.length < 2) errs.push(['title', 'Enter a task title']); }
  if (b.description !== undefined) v.description = T.clean(b.description, 4000);
  if (!partial || b.priority !== undefined) { v.priority = b.priority || 'Medium'; if (!Task.PRIORITIES.includes(v.priority)) errs.push(['priority', 'Priority must be ' + Task.PRIORITIES.join(', ')]); }
  if (!partial || b.due !== undefined) { v.due = b.due; if (!T.isoOk(v.due)) errs.push(['due', 'Due date must look like 2026-12-15']); }
  if (b.status !== undefined) { v.status = b.status; if (!Task.STATUSES.includes(v.status)) errs.push(['status', 'Status must be ' + Task.STATUSES.join(', ')]); }
  if (b.progress !== undefined) { v.progress = Number(b.progress); if (!Number.isFinite(v.progress) || v.progress < 0 || v.progress > 100) errs.push(['progress', 'Progress must be between 0 and 100']); }
  return { v, errs };
}

/** POST /api/manager/tasks { employeeId, title, description, priority, due } */
exports.createTask = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const e = await T.teamMember(req, res, req.body.employeeId, { fields: 'employeeId name' }); if (!e) return;
  const { v, errs } = taskInput(req.body);
  if (!errs.length && v.due < T.today()) errs.push(['due', 'Due date cannot be in the past']);
  if (errs.length) return T.bad(res, errs);
  const by = await S.actorName(req), taskId = 'T' + (await Counter.next('task', 100));
  // assignedBy is always the signed-in user's own record, never a value from the request
  const t = await Task.create({ taskId, title: v.title, description: v.description || '', priority: v.priority, due: v.due, assignedTo: e._id, assignedBy: m._id, history: [{ by, action: `Assigned to ${e.name}` }] });
  await S.audit(req, 'Tasks', `Assigned "${v.title}" to ${e.name}`, taskId);
  await inbox.toEmployees([e._id], { icon: 'list-checks', text: `New task: ${v.title}`, link: 'hr-tasks' });
  const dir = await T.directory([t.assignedTo, t.assignedBy]);
  ok(res, { message: `Task assigned to ${e.name}.`, task: taskRow(t, dir, T.today()) }, 201);
};

/** GET /api/manager/tasks?status=&priority=&employeeId=&overdue=true&q= */
exports.listTasks = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const ids = await (async () => { if (req.query.employeeId) { const e = await T.teamMember(req, res, req.query.employeeId, { fields: 'employeeId' }); return e ? [e._id] : null; } return T.teamIds(req); })();
  if (!ids) return;
  const today = T.today(), q = req.query, pg = T.page(q), f = { assignedTo: { $in: ids } };
  if (q.status) f.status = T.clean(q.status, 20);
  if (q.priority) f.priority = T.clean(q.priority, 20);
  if (q.overdue === 'true') { f.due = { $lt: today }; f.status = { $in: ['To do', 'In progress'] }; }
  if (q.q) f.title = new RegExp(T.esc(T.clean(q.q, 60)), 'i');
  const [total, items, counts] = await Promise.all([
    Task.countDocuments(f), Task.find(f).sort({ due: 1, createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean(),
    Task.aggregate([{ $match: { assignedTo: { $in: ids } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const overdue = await Task.countDocuments({ assignedTo: { $in: ids }, status: { $in: ['To do', 'In progress'] }, due: { $lt: today } });
  const dir = await T.directory(items.flatMap(i => [i.assignedTo, i.assignedBy]));
  ok(res, { counts: { ...Object.fromEntries(counts.map(c => [c._id, c.n])), overdue }, items: items.map(t => taskRow(t, dir, today)), pagination: T.pageMeta(pg, total) });
};

/** Loads a task by its ID and checks the assignee is in the caller's team. */
async function loadTask(req, res) {
  const t = await Task.findOne({ taskId: String(req.params.taskId || '').toUpperCase() });
  if (!t) { T.fail(res, 404, 'Task not found'); return null; }
  if (!(await T.inTeam(req, t.assignedTo))) { T.fail(res, 403, 'This task is not assigned to someone in your reporting team.'); return null; }
  return t;
}

/** GET /api/manager/tasks/:taskId */
exports.getTask = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const t = await loadTask(req, res); if (!t) return;
  const dir = await T.directory([t.assignedTo, t.assignedBy]);
  ok(res, { task: { ...taskRow(t, dir, T.today()), history: t.history } });
};

/** PATCH /api/manager/tasks/:taskId – only the person who assigned it (or HR/Admin) can edit */
exports.updateTask = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const t = await loadTask(req, res); if (!t) return;
  if (!t.assignedBy.equals(m._id) && !isHR(req)) return T.fail(res, 403, 'You can only edit tasks you assigned.');
  if (t.status === 'Cancelled') return T.fail(res, 409, 'A cancelled task cannot be edited.');
  const { v, errs } = taskInput(req.body, true);
  if (req.body.employeeId !== undefined) {
    const e = await T.teamMember(req, res, req.body.employeeId, { fields: 'employeeId name' }); if (!e) return;
    v.assignedTo = e._id;
  }
  if (errs.length) return T.bad(res, errs);
  if (v.status === 'Cancelled') return T.fail(res, 400, 'Use the cancel action to cancel a task.');
  if (v.status === 'Done') { v.progress = 100; v.completedAt = new Date(); } else if (v.status) v.completedAt = undefined;
  const changed = Object.keys(v);
  if (!changed.length) return T.bad(res, [['body', 'Nothing to update']]);
  Object.assign(t, v);
  const by = await S.actorName(req);
  t.history.push({ by, action: 'Updated ' + changed.join(', ') });
  await t.save();
  await S.audit(req, 'Tasks', `Updated task "${t.title}"`, t.taskId, changed);
  const dir = await T.directory([t.assignedTo, t.assignedBy]);
  ok(res, { message: 'Task updated.', task: taskRow(t, dir, T.today()) });
};

/** POST /api/manager/tasks/:taskId/cancel */
exports.cancelTask = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const t = await loadTask(req, res); if (!t) return;
  if (!t.assignedBy.equals(m._id) && !isHR(req)) return T.fail(res, 403, 'You can only cancel tasks you assigned.');
  if (['Done', 'Cancelled'].includes(t.status)) return T.fail(res, 409, `A ${t.status.toLowerCase()} task cannot be cancelled.`);
  t.status = 'Cancelled'; t.history.push({ by: await S.actorName(req), action: 'Cancelled' });
  await t.save();
  await S.audit(req, 'Tasks', `Cancelled task "${t.title}"`, t.taskId);
  ok(res, { message: 'Task cancelled.', status: t.status });
};

/* ───────────── Performance ───────────── */

const goalRow = (g, dir) => ({ id: g.goalId, ...T.person(dir.get(String(g.employee))), title: g.title, kpi: g.kpi, target: g.target, weight: g.weight, progress: g.progress, due: g.due, status: g.status, updatedAt: g.updatedAt });
const reviewRow = (r, dir) => ({ id: r.reviewId, ...T.person(dir.get(String(r.employee))), cycle: r.cycle, status: r.status, selfRating: r.selfRating, selfText: r.selfText, managerRating: r.managerRating, managerText: r.managerText, reviewedAt: r.reviewedAt });

async function perfScope(req, res) {
  if (req.query.employeeId) { const e = await T.teamMember(req, res, req.query.employeeId, { fields: 'employeeId name' }); return e ? [e._id] : null; }
  return T.teamIds(req);
}

/** GET /api/manager/performance/goals?employeeId=&status= */
exports.listGoals = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const ids = await perfScope(req, res); if (!ids) return;
  const f = { employee: { $in: ids }, status: req.query.status ? T.clean(req.query.status, 12) : { $ne: 'Removed' } }, pg = T.page(req.query);
  const [total, items] = await Promise.all([Goal.countDocuments(f), Goal.find(f).sort({ employee: 1, createdAt: 1 }).skip(pg.skip).limit(pg.limit).lean()]);
  const dir = await T.directory(items.map(i => i.employee));
  ok(res, { items: items.map(g => goalRow(g, dir)), pagination: T.pageMeta(pg, total) });
};

function goalInput(b, partial) {
  const errs = [], v = {};
  if (!partial || b.title !== undefined) { v.title = T.clean(b.title, 240); if (v.title.length < 2) errs.push(['title', 'Enter the goal']); }
  if (b.kpi !== undefined) v.kpi = T.clean(b.kpi, 120);
  if (b.target !== undefined) v.target = T.clean(b.target, 60);
  for (const k of ['weight', 'progress']) if (b[k] !== undefined) { v[k] = Number(b[k]); if (!Number.isFinite(v[k]) || v[k] < 0 || v[k] > 100) errs.push([k, `${k[0].toUpperCase() + k.slice(1)} must be between 0 and 100`]); }
  if (b.due !== undefined && b.due !== '') { v.due = b.due; if (!T.isoOk(v.due)) errs.push(['due', 'Due date must look like 2026-12-31']); }
  return { v, errs };
}
const weightLeft = async (empId, exceptId) => 100 - ((await Goal.aggregate([{ $match: { employee: empId, status: 'Active', ...(exceptId ? { _id: { $ne: exceptId } } : {}) } }, { $group: { _id: null, w: { $sum: '$weight' } } }]))[0] || { w: 0 }).w;

/** POST /api/manager/performance/goals { employeeId, title, kpi, target, weight, due } */
exports.createGoal = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const e = await T.teamMember(req, res, req.body.employeeId, { fields: 'employeeId name' }); if (!e) return;
  const { v, errs } = goalInput(req.body, false);
  if (!errs.length && (v.weight || 0) > await weightLeft(e._id)) errs.push(['weight', 'The goal weights for this person would go above 100%']);
  if (errs.length) return T.bad(res, errs);
  const goalId = 'G' + (await Counter.next('goal', 100)), by = await S.actorName(req);
  const g = await Goal.create({ goalId, employee: e._id, ...v, setBy: m._id, history: [{ by, action: 'Goal created' }] });
  await S.audit(req, 'Performance', `Set a goal for ${e.name}: ${v.title}`, goalId);
  ok(res, { message: 'Goal added.', goal: goalRow(g, await T.directory([e._id])) }, 201);
};

async function loadGoal(req, res) {
  const g = await Goal.findOne({ goalId: String(req.params.goalId || '').toUpperCase() });
  if (!g) { T.fail(res, 404, 'Goal not found'); return null; }
  if (!(await T.inTeam(req, g.employee))) { T.fail(res, 403, 'This goal belongs to someone outside your reporting team.'); return null; }
  return g;
}

/** PATCH /api/manager/performance/goals/:goalId – update progress, target, weight, due */
exports.updateGoal = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const g = await loadGoal(req, res); if (!g) return;
  if (g.status === 'Removed') return T.fail(res, 409, 'This goal was removed.');
  const { v, errs } = goalInput(req.body, true);
  if (!errs.length && v.weight !== undefined && v.weight > await weightLeft(g.employee, g._id)) errs.push(['weight', 'The goal weights for this person would go above 100%']);
  if (errs.length) return T.bad(res, errs);
  const changed = Object.keys(v);
  if (!changed.length) return T.bad(res, [['body', 'Nothing to update']]);
  Object.assign(g, v);
  if (v.progress === 100) g.status = 'Completed'; else if (v.progress !== undefined && g.status === 'Completed') g.status = 'Active';
  g.history.push({ by: await S.actorName(req), action: 'Updated ' + changed.join(', ') });
  await g.save();
  const emp = await Employee.findById(g.employee, 'name').lean();
  await S.audit(req, 'Performance', `Updated ${emp.name}'s goal "${g.title}"` + (v.progress !== undefined ? ` (progress ${v.progress}%)` : ''), g.goalId, changed);
  ok(res, { message: 'Goal updated.', goal: goalRow(g, await T.directory([g.employee])) });
};

/** DELETE /api/manager/performance/goals/:goalId – soft remove, the record stays */
exports.removeGoal = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const g = await loadGoal(req, res); if (!g) return;
  if (g.status === 'Removed') return T.fail(res, 409, 'This goal is already removed.');
  g.status = 'Removed'; g.history.push({ by: await S.actorName(req), action: 'Removed' });
  await g.save();
  await S.audit(req, 'Performance', `Removed goal "${g.title}"`, g.goalId);
  ok(res, { message: 'Goal removed.' });
};

/** GET /api/manager/performance/reviews?employeeId=&cycle= */
exports.listReviews = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const ids = await perfScope(req, res); if (!ids) return;
  const f = { employee: { $in: ids } }, pg = T.page(req.query);
  if (req.query.cycle) f.cycle = T.clean(req.query.cycle, 20);
  if (req.query.status) f.status = T.clean(req.query.status, 20);
  const [total, items] = await Promise.all([PerformanceReview.countDocuments(f), PerformanceReview.find(f).sort({ cycle: -1, employee: 1 }).skip(pg.skip).limit(pg.limit).lean()]);
  const dir = await T.directory(items.map(i => i.employee));
  ok(res, { items: items.map(r => reviewRow(r, dir)), pagination: T.pageMeta(pg, total) });
};

/** PUT /api/manager/performance/reviews { employeeId, cycle, rating, feedback } – the manager's part of the review */
exports.saveReview = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const e = await T.teamMember(req, res, req.body.employeeId, { fields: 'employeeId name' }); if (!e) return;
  const cycle = T.clean(req.body.cycle, 20), rating = Number(req.body.rating), text = T.clean(req.body.feedback, 3000), errs = [];
  if (!/^(Q[1-4] \d{4}|H[12] \d{4}|\d{4})$/.test(cycle)) errs.push(['cycle', 'Cycle must look like Q3 2026']);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) errs.push(['rating', 'Rating must be a whole number from 1 to 5']);
  if (text.length < 3) errs.push(['feedback', 'Write some feedback']);
  if (errs.length) return T.bad(res, errs);
  let r = await PerformanceReview.findOne({ employee: e._id, cycle });
  if (r && r.status === 'Completed') return T.fail(res, 409, 'This review is already completed.');
  if (!r) r = new PerformanceReview({ reviewId: 'R' + (await Counter.next('review', 100)), employee: e._id, cycle });
  Object.assign(r, { managerRating: rating, managerText: text, status: 'Completed', reviewedBy: m._id, reviewedAt: new Date() });
  await r.save();
  await S.audit(req, 'Performance', `Reviewed ${e.name} for ${cycle} (rating ${rating}/5)`, r.reviewId);
  ok(res, { message: 'Review saved.', review: reviewRow(r, await T.directory([e._id])) });
};

/** GET /api/manager/performance/history/:employeeId – every cycle and every goal for one team member */
exports.history = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const e = await T.teamMember(req, res, req.params.employeeId, { fields: 'employeeId name designation department photo' }); if (!e) return;
  const [reviews, goals] = await Promise.all([PerformanceReview.find({ employee: e._id }).sort({ cycle: -1 }).lean(), Goal.find({ employee: e._id }).sort({ createdAt: -1 }).lean()]);
  const dir = new Map([[String(e._id), e]]);
  ok(res, { employee: T.person(e), reviews: reviews.map(r => reviewRow(r, dir)), goals: goals.map(g => goalRow(g, dir)) });
};
