/**
 * Manager: team tasks.
 * Managers can create, edit and cancel only the tasks they assigned, only for people in their reporting tree.
 * HR and Admin can use the same routes company-wide.
 */
const Task = require('../models/Task');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const inbox = require('../services/inbox');
const { isHR } = require('../services/employeeAccess');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });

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
  await inbox.toEmployees([e._id], { email: 'task_new', icon: 'list-checks', text: `New task: ${v.title}`, link: 'hr-tasks' });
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
  if (!errs.length && v.due !== undefined && v.due !== t.due && v.due < T.today()) errs.push(['due', 'Due date cannot be in the past']); // HR-111: same as creating
  if (errs.length) return T.bad(res, errs);
  if (v.status === 'Cancelled') return T.fail(res, 400, 'Use the cancel action to cancel a task.');
  const before = { assignedTo: t.assignedTo, due: t.due, title: t.title, priority: t.priority };
  if (v.status === 'Done') { v.progress = 100; v.completedAt = new Date(); } else if (v.status) v.completedAt = undefined;
  const changed = Object.keys(v);
  if (!changed.length) return T.bad(res, [['body', 'Nothing to update']]);
  Object.assign(t, v);
  const by = await S.actorName(req);
  t.history.push({ by, action: 'Updated ' + changed.join(', ') });
  await t.save();
  await S.audit(req, 'Tasks', `Updated task "${t.title}"`, t.taskId, changed);
  // HR-111: the people concerned are told – a new assignee gets the task, the previous one is told it moved, the assignee hears of a new due date or priority
  if (v.assignedTo && !v.assignedTo.equals(before.assignedTo)) {
    await inbox.toEmployees([t.assignedTo], { email: 'task_new', icon: 'list-checks', text: `New task: ${t.title} (due ${t.due})`, link: 'hr-tasks' });
    await inbox.toEmployees([before.assignedTo], { icon: 'list-checks', text: `Task "${before.title}" was moved to someone else`, link: 'hr-tasks' });
  } else {
    const what = [v.due !== undefined && v.due !== before.due ? `due date ${before.due} → ${t.due}` : '', v.priority !== undefined && v.priority !== before.priority ? `priority ${before.priority} → ${t.priority}` : '', v.title !== undefined && v.title !== before.title ? 'title' : ''].filter(Boolean);
    if (what.length) await inbox.toEmployees([t.assignedTo], { icon: 'list-checks', text: `Task "${t.title}" changed: ${what.join(', ')}`, link: 'hr-tasks' });
  }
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
  await inbox.toEmployees([t.assignedTo], { icon: 'list-x', text: `Task "${t.title}" was cancelled`, link: 'hr-tasks' }); // HR-111
  ok(res, { message: 'Task cancelled.', status: t.status });
};
