/**
 * Performance (HR-037 goals, HR-038 review cycles, HR-039 improvement plans and development actions).
 * Restored from the original code (commit f5bed35 / 9 Dec backup) and reconnected, with the workbook's rules:
 *   - goals belong to a quarter (Q1 2027); one person's goal weights for a quarter can total at most 100%, and the weighted
 *     progress is Σ(weight × progress) ÷ Σ weight
 *   - a review cycle (HR, Admin) creates one review per active employee with their reviewer (the nearest manager whose login can
 *     approve); the employee writes the self-assessment, then the reviewer (or HR) rates and comments; every step is kept
 *   - improvement plans with check-ins and a closing outcome; development actions; visible to the employee, their reporting
 *     line and HR / Admin
 *
 *   EMPLOYEE   own goals (add, edit, progress), own self-assessment, own plans (read) and development actions
 *   MANAGER    the same for themselves, plus goals, reviews, plans and development actions of their reporting tree
 *   HR, ADMIN  everyone; start review cycles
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
const { approverOf } = require('../services/approver');
const { isHR, selfEmployee, reportsUnder } = require('../services/employeeAccess');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const CYCLE_RX = /^(Q[1-4] \d{4}|H[12] \d{4}|\d{4})$/;
const QUARTER_RX = /^Q[1-4] \d{4}$/;
const quarterOf = iso => `Q${Math.floor((+iso.slice(5, 7) - 1) / 3) + 1} ${iso.slice(0, 4)}`;
const DEV_KINDS = ['Training', 'Certification', 'Mentoring', 'Stretch assignment'];
const DEV_STATUS = ['Planned', 'In progress', 'Done', 'Dropped'];

/* ───────────── goals (HR-037) ───────────── */

const goalQuarter = g => g.quarter || (g.due ? quarterOf(g.due) : '');
const goalRow = (g, dir) => ({
  id: g.goalId, ...T.person(dir.get(String(g.employee))), title: g.title, kpi: g.kpi, target: g.target, weight: g.weight, progress: g.progress,
  due: g.due || '', quarter: goalQuarter(g), status: g.status, updatedAt: g.updatedAt, setBySelf: !!(g.setBy && String(g.setBy) === String(g.employee)),
  history: (g.history || []).map(h => ({ at: h.at, by: h.by, action: h.action })),
});

/** Weight total and weighted progress per person and quarter (goals not removed). */
function summaries(goals, dir) {
  const m = new Map();
  for (const g of goals.filter(x => x.status !== 'Removed')) {
    const q = goalQuarter(g), k = `${g.employee}|${q}`;
    const r = m.get(k) || { employee: g.employee, quarter: q, weight: 0, wp: 0, goals: 0 };
    r.weight += g.weight || 0; r.wp += (g.weight || 0) * (g.progress || 0); r.goals++;
    m.set(k, r);
  }
  return [...m.values()].map(r => ({
    ...T.person(dir.get(String(r.employee))), quarter: r.quarter, goals: r.goals, weightTotal: r.weight,
    weightedProgress: r.weight ? Math.round(r.wp / r.weight) : 0, weightsComplete: r.weight === 100,
  }));
}

async function perfScope(req, res) {
  if (req.query.employeeId) {
    const e = await T.teamMember(req, res, req.query.employeeId, { fields: 'employeeId name' });
    return e ? [e._id] : null;
  }
  return T.teamIds(req);
}

function goalInput(b, partial) {
  const errs = [], v = {};
  if (!partial || b.title !== undefined) { v.title = T.clean(b.title, 240); if (v.title.length < 2) errs.push(['title', 'Enter the goal']); }
  if (b.kpi !== undefined) v.kpi = T.clean(b.kpi, 120);
  if (b.target !== undefined) v.target = T.clean(b.target, 60);
  for (const k of ['weight', 'progress']) {
    if (b[k] === undefined) continue;
    v[k] = Number(b[k]);
    if (!Number.isFinite(v[k]) || v[k] < 0 || v[k] > 100) errs.push([k, `${k[0].toUpperCase() + k.slice(1)} must be between 0 and 100`]);
  }
  if (b.due !== undefined && b.due !== '') { v.due = b.due; if (!T.isoOk(v.due)) errs.push(['due', 'Due date must look like 2026-12-31']); }
  if (b.quarter !== undefined && b.quarter !== '') { v.quarter = T.clean(b.quarter, 7); if (!QUARTER_RX.test(v.quarter)) errs.push(['quarter', 'Quarter must look like Q1 2027']); }
  if (!partial && !v.quarter) {
    if (v.due && T.isoOk(v.due)) v.quarter = quarterOf(v.due);
    else errs.push(['quarter', 'Choose the quarter']);
  }
  return { v, errs };
}

/** Weight still free for this person in this quarter (goals not removed), leaving out one goal. */
async function weightLeft(empId, quarter, exceptId) {
  const match = { employee: empId, quarter, status: { $ne: 'Removed' } };
  if (exceptId) match._id = { $ne: exceptId };
  const r = (await Goal.aggregate([{ $match: match }, { $group: { _id: null, w: { $sum: '$weight' } } }]))[0];
  return 100 - (r ? r.w : 0);
}
async function weightError(empId, quarter, weight, exceptId) {
  const left = await weightLeft(empId, quarter, exceptId);
  return weight > left ? ['weight', `Goal weights for ${quarter} would total more than 100% (${100 - left}% already used, ${left}% left)`] : null;
}

/** GET /api/manager/performance/goals?employeeId=&status=&quarter= */
exports.listGoals = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const ids = await perfScope(req, res); if (!ids) return;
  const f = { employee: { $in: ids }, status: req.query.status ? T.clean(req.query.status, 12) : { $ne: 'Removed' } }, pg = T.page(req.query);
  if (req.query.quarter) f.quarter = T.clean(req.query.quarter, 7);
  const [total, items] = await Promise.all([Goal.countDocuments(f), Goal.find(f).sort({ employee: 1, createdAt: 1 }).skip(pg.skip).limit(pg.limit).lean()]);
  const dir = await T.directory(items.map(i => i.employee));
  ok(res, { items: items.map(g => goalRow(g, dir)), summaries: summaries(items, dir), pagination: T.pageMeta(pg, total) });
};

/** POST /api/manager/performance/goals { employeeId, title, kpi, target, weight, due, quarter } – a team member's goal */
exports.createGoal = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const e = await T.teamMember(req, res, (req.body || {}).employeeId, { fields: 'employeeId name' }); if (!e) return;
  const { v, errs } = goalInput(req.body || {}, false);
  if (!errs.length) { const we = await weightError(e._id, v.quarter, v.weight || 0); if (we) errs.push(we); }
  if (errs.length) return T.bad(res, errs);
  const goalId = 'G' + (await Counter.next('goal', 100)), by = await S.actorName(req);
  const g = await Goal.create({ goalId, employee: e._id, ...v, setBy: m._id, history: [{ by, action: `Goal set for ${v.quarter}` }] });
  await S.audit(req, 'Performance', `Set a goal for ${e.name} (${v.quarter}): ${v.title}`, goalId);
  await inbox.toEmployees([e._id], { icon: 'target', text: `${by} set a goal for you (${v.quarter}): ${v.title}`, link: 'hr-perf' });
  ok(res, { message: 'Goal added.', goal: goalRow(g, await T.directory([e._id])) }, 201);
};

/** A goal this request may change: your own, or one in your reporting team (HR: anyone). */
async function loadGoal(req, res) {
  const g = await Goal.findOne({ goalId: String(req.params.goalId || '').toUpperCase() });
  const me = await selfEmployee(req);
  if (!g) { T.fail(res, 404, 'Goal not found'); return {}; }
  const own = !!(me && g.employee.equals(me._id));
  if (!own && !(await T.inTeam(req, g.employee))) { T.fail(res, 403, 'This goal belongs to someone outside your reporting team.'); return {}; }
  return { g, own, me };
}

/** PATCH /api/manager/performance/goals/:goalId and /api/performance/goals/:goalId – details, weight, progress */
exports.updateGoal = async (req, res) => {
  const { g, own, me } = await loadGoal(req, res); if (!g) return;
  if (g.status === 'Removed') return T.fail(res, 409, 'This goal was removed.');
  // HR-037 (decided 14 Dec 2026): on a goal your manager set you may update its progress only. Any other field in the request
  // (title, KPI, target, weight, due date, quarter, …) refuses the whole request, so nothing is half-applied.
  if (own && !(g.setBy && me && g.setBy.equals(me._id))) {
    const other = Object.keys(req.body || {}).filter(k => k !== 'progress' && req.body[k] !== undefined);
    if (other.length) {
      await S.audit(req, 'Performance', `Refused: tried to change ${other.join(', ')} of a goal set by their manager ("${g.title}")`, g.goalId, other);
      return T.fail(res, 403, 'Your manager set this goal. You can update its progress; ask your manager to change anything else.');
    }
  }
  const { v, errs } = goalInput(req.body || {}, true);
  const quarter = v.quarter || goalQuarter(g);
  if (!errs.length && (v.weight !== undefined || v.quarter !== undefined)) {
    const we = await weightError(g.employee, quarter, v.weight !== undefined ? v.weight : g.weight, g._id);
    if (we) errs.push(we);
  }
  if (errs.length) return T.bad(res, errs);
  const changed = Object.keys(v).filter(k => String(g[k] ?? '') !== String(v[k]));
  if (!changed.length) return ok(res, { message: 'Nothing changed', goal: goalRow(g, await T.directory([g.employee])) });
  Object.assign(g, v);
  if (!g.quarter) g.quarter = quarter;
  if (v.progress === 100) g.status = 'Completed';
  else if (v.progress !== undefined && g.status === 'Completed') g.status = 'Active';
  g.history.push({ by: await S.actorName(req), action: 'Updated ' + changed.map(k => (k === 'progress' ? `progress ${v.progress}%` : k)).join(', ') });
  await g.save();
  const emp = await Employee.findById(g.employee, 'name').lean();
  await S.audit(req, 'Performance', `Updated ${emp.name}'s goal "${g.title}"` + (v.progress !== undefined ? ` (progress ${v.progress}%)` : ''), g.goalId, changed);
  ok(res, { message: v.progress === 100 ? 'Goal completed.' : 'Goal updated.', goal: goalRow(g, await T.directory([g.employee])) });
};

/** DELETE …/goals/:goalId – soft remove (the record and its history stay). Your own goal only if you set it yourself. */
exports.removeGoal = async (req, res) => {
  const { g, own, me } = await loadGoal(req, res); if (!g) return;
  if (own && !(g.setBy && me && g.setBy.equals(me._id))) return T.fail(res, 403, 'Your manager set this goal; ask them to remove it.');
  if (g.status === 'Removed') return T.fail(res, 409, 'This goal is already removed.');
  g.status = 'Removed';
  g.history.push({ by: await S.actorName(req), action: 'Removed' });
  await g.save();
  await S.audit(req, 'Performance', `Removed goal "${g.title}"`, g.goalId);
  ok(res, { message: 'Goal removed.' });
};

/** POST /api/performance/goals { title, kpi, target, weight, due, quarter } – a goal for yourself */
exports.addOwnGoal = async (req, res) => {
  const me = await T.me(req, res); if (!me) return;
  const { v, errs } = goalInput(req.body || {}, false);
  if (!errs.length) { const we = await weightError(me._id, v.quarter, v.weight || 0); if (we) errs.push(we); }
  if (errs.length) return T.bad(res, errs);
  const goalId = 'G' + (await Counter.next('goal', 100)), by = await S.actorName(req);
  await Goal.create({ goalId, employee: me._id, ...v, setBy: me._id, history: [{ by, action: `Set by the employee for ${v.quarter}` }] });
  await S.audit(req, 'Performance', `Set an own goal (${v.quarter}): ${v.title}`, goalId);
  const appr = await approverOf(me);
  if (appr) await inbox.toUsers([appr], { icon: 'target', text: `${by} added a goal (${v.quarter}): ${v.title}`, link: 'hr-perf' });
  ok(res, { message: 'Goal added', id: goalId }, 201);
};

/* ───────────── review cycles and reviews (HR-038) ───────────── */

const reviewRow = (r, dir) => ({
  id: r.reviewId, ...T.person(dir.get(String(r.employee))), cycle: r.cycle, status: r.status,
  selfRating: r.selfRating, selfText: r.selfText, managerRating: r.managerRating, managerText: r.managerText, reviewedAt: r.reviewedAt || null,
  reviewer: r.reviewer ? (dir.get(String(r.reviewer)) || {}).name || '' : '',
  reviewedBy: r.reviewedBy ? (dir.get(String(r.reviewedBy)) || {}).name || '' : '',
  history: (r.history || []).map(h => ({ at: h.at, by: h.by, action: h.action })),
});
const reviewDir = rows => T.directory(rows.flatMap(r => [r.employee, r.reviewer, r.reviewedBy]).filter(Boolean));

/** Completion of a cycle, from the review records. */
async function cycleStats(name) {
  const rows = await PerformanceReview.aggregate([{ $match: { cycle: name } }, { $group: { _id: '$status', n: { $sum: 1 } } }]);
  const n = s => (rows.find(x => x._id === s) || { n: 0 }).n;
  const completed = n('Completed'), managerReview = n('Manager review'), selfAssessment = n('Self-assessment');
  const total = completed + managerReview + selfAssessment;
  const noReviewer = await PerformanceReview.countDocuments({ cycle: name, status: { $ne: 'Completed' }, reviewer: null });
  return { total, selfAssessment, managerReview, completed, selfDone: completed + managerReview, pct: total ? Math.round(completed / total * 100) : 0, noReviewer };
}
exports.cycleStats = cycleStats;

/** GET /api/performance/cycles – every cycle with its completion */
exports.cycles = async (req, res) => {
  const rows = await ReviewCycle.find().sort({ createdAt: -1 }).lean();
  const items = [];
  for (const c of rows) items.push({ name: c.name, people: c.people, by: c.byName, at: c.createdAt, ...(await cycleStats(c.name)) });
  ok(res, { current: rows[0] ? rows[0].name : null, items });
};

/**
 * POST /api/performance/cycles (HR, Admin) { name } – one review for every active employee (every department; decided 14 Dec 2026),
 * with their reviewer: the nearest manager up the line who can approve. Someone with nobody above them is not left out: their
 * review is listed in the answer and in the cycle as "HR reviews", and HR or Admin can assign a reviewer (PUT …/reviewer).
 */
exports.startCycle = async (req, res) => {
  const name = T.clean((req.body || {}).name, 20);
  if (!CYCLE_RX.test(name)) return T.bad(res, [['name', 'Cycle name must look like Q1 2027, H1 2027 or 2027']]);
  if (await ReviewCycle.exists({ name })) return T.fail(res, 409, 'A cycle with this name already exists.');
  const emps = await Employee.find({ isActive: true, status: { $ne: 'Exited' } }, '_id employeeId name reportingManager').lean();
  const by = await S.actorName(req), cache = new Map();
  let made = 0; const noReviewer = [];
  for (const e of emps) {
    if (await PerformanceReview.exists({ employee: e._id, cycle: name })) continue;
    const u = await approverOf(e, { cache }), rv = u ? await Employee.findOne({ user: u }, '_id').lean() : null;
    if (!rv) noReviewer.push({ employeeId: e.employeeId, name: e.name });
    try {
      await PerformanceReview.create({ reviewId: 'R' + (await Counter.next('review', 100)), employee: e._id, cycle: name, reviewer: rv ? rv._id : undefined, history: [{ by, action: `Cycle ${name} started` }] });
      made++;
    } catch (err) { if (err.code !== 11000) throw err; }
  }
  await ReviewCycle.create({ name, people: emps.length, by: req.user._id, byName: by });
  await S.audit(req, 'Performance', `Started review cycle ${name} for ${emps.length} people`, name);
  await inbox.toEmployees(emps.map(e => e._id), { email: 'review_cycle', icon: 'target', text: `Review cycle ${name} started. Please complete your self-assessment.`, link: 'hr-perf' });
  ok(res, { message: `${name} started for ${emps.length} people${noReviewer.length ? `. ${noReviewer.length} ${noReviewer.length === 1 ? 'has' : 'have'} no manager to review them: HR reviews them unless you assign a reviewer` : ''}`, created: made, noReviewer }, 201);
};

/** GET /api/manager/performance/reviews?employeeId=&cycle=&status= */
exports.listReviews = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const ids = await perfScope(req, res); if (!ids) return;
  const f = { $or: [{ employee: { $in: ids } }, { reviewer: m._id }] }, pg = T.page(req.query); // HR-038: plus reviews assigned to me
  if (req.query.employeeId) { const one = await Employee.findOne({ employeeId: T.clean(req.query.employeeId, 12).toUpperCase() }, '_id').lean(); f.employee = one ? one._id : null; }
  if (req.query.cycle) f.cycle = T.clean(req.query.cycle, 20);
  if (req.query.status) f.status = T.clean(req.query.status, 20);
  const [total, items] = await Promise.all([PerformanceReview.countDocuments(f), PerformanceReview.find(f).sort({ cycle: -1, employee: 1 }).skip(pg.skip).limit(pg.limit).lean()]);
  const dir = await reviewDir(items);
  ok(res, { items: items.map(r => reviewRow(r, dir)), pagination: T.pageMeta(pg, total) });
};

/** PUT /api/performance/self-review { cycle, rating, text } – your self-assessment for a started cycle */
exports.saveSelfReview = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const b = req.body || {}, cycle = T.clean(b.cycle, 20), rating = Number(b.rating), text = T.clean(b.text, 3000), errs = [];
  if (!CYCLE_RX.test(cycle)) errs.push(['cycle', 'Cycle must look like Q3 2026']);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) errs.push(['rating', 'Rating must be a whole number from 1 to 5']);
  if (text.length < 3) errs.push(['text', 'Write your self-assessment']);
  if (errs.length) return T.bad(res, errs);
  if (!(await ReviewCycle.exists({ name: cycle }))) return T.fail(res, 404, `There is no ${cycle} review cycle.`);
  const r = await PerformanceReview.findOne({ employee: m._id, cycle });
  if (!r) return T.fail(res, 404, `You are not part of the ${cycle} review cycle.`);
  if (r.status !== 'Self-assessment') return T.fail(res, 409, 'Your self-assessment for this cycle is already submitted.');
  const by = await S.actorName(req);
  const done = await PerformanceReview.findOneAndUpdate({ _id: r._id, status: 'Self-assessment' },
    { $set: { selfRating: rating, selfText: text, status: 'Manager review' }, $push: { history: { by, action: `Self-assessment submitted (${rating}/5)` } } }, { new: true });
  if (!done) return T.fail(res, 409, 'Your self-assessment for this cycle is already submitted.');
  await S.audit(req, 'Performance', `Submitted a self-assessment for ${cycle}`, r.reviewId);
  const appr = await approverOf(m);
  if (appr) await inbox.toUsers([appr], { email: 'selfassess_submitted', icon: 'clipboard-check', text: `${by} submitted the ${cycle} self-assessment. Your review is next.`, link: 'hr-perf' });
  else await inbox.toRoles(['HR'], { icon: 'clipboard-check', text: `${by} submitted the ${cycle} self-assessment (no reporting manager: HR reviews).`, link: 'hr-perf' });
  ok(res, { message: 'Submitted to your manager.' });
};

/** PUT /api/manager/performance/reviews { employeeId, cycle, rating, feedback } – the reviewer's rating and comment, after the self-assessment */
exports.saveReview = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const b = req.body || {};
  // HR-038: your reporting team (HR and Admin: anyone), or a review HR assigned to you; never your own
  const id = String(b.employeeId || '').toUpperCase();
  if (!T.EMP_ID_RX.test(id)) return T.fail(res, 400, 'Employee ID must look like BV-1021');
  const e = await Employee.findOne({ employeeId: id }, 'employeeId name');
  if (!e) return T.fail(res, 404, 'Employee not found');
  if (e._id.equals(m._id)) return T.fail(res, 403, 'You cannot do this for yourself.');
  const assigned = await PerformanceReview.exists({ employee: e._id, cycle: T.clean(b.cycle, 20), reviewer: m._id });
  if (!assigned && !(await T.inTeam(req, e._id))) return T.fail(res, 403, 'This employee is not in your reporting team.');
  const cycle = T.clean(b.cycle, 20), rating = Number(b.rating), text = T.clean(b.feedback, 3000), errs = [];
  if (!CYCLE_RX.test(cycle)) errs.push(['cycle', 'Cycle must look like Q3 2026']);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) errs.push(['rating', 'Rating must be a whole number from 1 to 5']);
  if (text.length < 3) errs.push(['feedback', 'Write some feedback']);
  if (errs.length) return T.bad(res, errs);
  const r = await PerformanceReview.findOne({ employee: e._id, cycle });
  if (!r) return T.fail(res, 404, `${e.name} has no ${cycle} review.`);
  if (r.status === 'Completed') return T.fail(res, 409, 'This review is already completed.');
  if (r.status === 'Self-assessment') return T.fail(res, 409, `${e.name} has not submitted the self-assessment yet.`);
  const by = await S.actorName(req);
  const done = await PerformanceReview.findOneAndUpdate({ _id: r._id, status: 'Manager review' },
    { $set: { managerRating: rating, managerText: text, status: 'Completed', reviewedBy: m._id, reviewedAt: new Date() }, $push: { history: { by, action: `Reviewed (${rating}/5); completed` } } }, { new: true });
  if (!done) return T.fail(res, 409, 'This review was completed just now.');
  await S.audit(req, 'Performance', `Reviewed ${e.name} for ${cycle} (rating ${rating}/5)`, r.reviewId);
  await inbox.toEmployees([e._id], { email: 'review_complete', icon: 'clipboard-check', text: `Your ${cycle} review is complete (rating ${rating}/5).`, link: 'hr-perf' });
  ok(res, { message: 'Review saved.', review: reviewRow(done, await reviewDir([done])) });
};

/**
 * PUT /api/performance/reviews/:reviewId/reviewer (HR, Admin) { employeeId } – who reviews this person (for anyone with no
 * manager above them, or to hand a review to someone else). The reviewer needs an active manager, HR or Admin login and cannot be the person reviewed.
 */
exports.assignReviewer = async (req, res) => {
  const r = await PerformanceReview.findOne({ reviewId: String(req.params.reviewId || '').toUpperCase() });
  if (!r) return T.fail(res, 404, 'Review not found');
  if (r.status === 'Completed') return T.fail(res, 409, 'This review is already completed.');
  const id = String((req.body || {}).employeeId || '').toUpperCase();
  const rv = T.EMP_ID_RX.test(id) ? await Employee.findOne({ employeeId: id, isActive: true, status: { $ne: 'Exited' } }, 'name user').lean() : null;
  if (!rv) return T.bad(res, [['employeeId', 'Choose an active employee as reviewer']]);
  if (rv._id.equals(r.employee)) return T.bad(res, [['employeeId', 'Nobody can review themselves']]);
  // reviews are done on the manager screens, so the reviewer signs in as a manager, HR or Admin
  if (!rv.user || !(await require('../models/User').exists({ _id: rv.user, isActive: true, role: { $in: ['MANAGER', 'HR', 'ADMIN'] } }))) return T.bad(res, [['employeeId', `${rv.name} cannot review: a reviewer needs an active manager, HR or Admin login`]]);
  const emp = await Employee.findById(r.employee, 'name').lean(), by = await S.actorName(req);
  r.reviewer = rv._id; r.history.push({ by, action: `Reviewer set to ${rv.name}` }); await r.save();
  await S.audit(req, 'Performance', `Assigned ${rv.name} to review ${emp ? emp.name : ''} for ${r.cycle}`, r.reviewId);
  await inbox.toUsers([rv.user], { email: 'review_assigned', icon: 'clipboard-check', text: `You review ${emp ? emp.name : 'a colleague'} for ${r.cycle}.`, link: 'hr-perf' });
  ok(res, { message: `${rv.name} now reviews ${emp ? emp.name : 'this person'}` });
};

/** GET /api/manager/performance/history/:employeeId – every review and goal of one team member */
exports.history = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const e = await T.teamMember(req, res, req.params.employeeId, { fields: 'employeeId name designation department photo' }); if (!e) return;
  const [reviews, goals] = await Promise.all([PerformanceReview.find({ employee: e._id }).sort({ cycle: -1 }).lean(), Goal.find({ employee: e._id }).sort({ createdAt: -1 }).lean()]);
  const dir = await reviewDir(reviews); dir.set(String(e._id), e);
  ok(res, { employee: T.person(e), reviews: reviews.map(r => reviewRow(r, dir)), goals: goals.map(g => goalRow(g, dir)), summaries: summaries(goals, dir) });
};

/** GET /api/performance/mine – own goals (with quarter summaries) and reviews */
exports.myPerformance = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const [goals, reviews] = await Promise.all([Goal.find({ employee: m._id, status: { $ne: 'Removed' } }).sort({ createdAt: 1 }).lean(), PerformanceReview.find({ employee: m._id }).sort({ cycle: -1 }).lean()]);
  const dir = await reviewDir(reviews); dir.set(String(m._id), m);
  ok(res, { goals: goals.map(g => goalRow(g, dir)), summaries: summaries(goals, dir), reviews: reviews.map(r => reviewRow(r, dir)) });
};

/* ───────────── improvement plans and development actions (HR-039) ───────────── */

async function tree(req) { const me = await selfEmployee(req); return me && req.role === 'MANAGER' ? reportsUnder(me._id) : []; }
/** May this request act for this employee (team or HR)? `self` allows your own record too. */
async function forEmployee(req, res, employeeId, { self }) {
  const me = await selfEmployee(req);
  const emp = employeeId ? await S.findEmployee(req, res, employeeId) : me;
  if (!emp) { if (!employeeId) T.fail(res, 403, 'Your login is not linked to an employee record.'); return null; }
  if (me && me._id.equals(emp._id)) { if (self) return emp; T.fail(res, 403, 'This cannot be done for yourself.'); return null; }
  if (isHR(req) || (await tree(req)).some(id => id.equals(emp._id))) return emp;
  T.fail(res, 403, 'This employee is not in your reporting team.');
  return null;
}
async function planScope(req) {
  const me = await selfEmployee(req);
  if (isHR(req)) return null;
  return [...(me ? [me._id] : []), ...await tree(req)];
}
const planOut = (p, dir, mine) => ({ id: p.pipId, ...T.person(dir.get(String(p.employee))), reason: p.reason, actions: p.actions, start: p.start, end: p.end, status: p.status, checkins: p.checkins, by: p.createdByName || '', mine });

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
  await inbox.toEmployees([emp._id], { email: 'pip_started', icon: 'target', text: `An improvement plan was started with you (review on ${b.end})`, link: 'hr-perf' });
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
  p.checkins.push({ date: T.today(), by, note });
  await p.save();
  await S.audit(req, 'Performance', 'Check-in on an improvement plan', p.pipId);
  await inbox.toEmployees([p.employee], { icon: 'target', text: `New check-in on your improvement plan by ${by}`, link: 'hr-perf' });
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
  await inbox.toEmployees([p.employee], { email: 'pip_outcome', icon: 'target', text: `Your improvement plan: ${b.outcome.toLowerCase()}${b.outcome === 'Extended' ? ` to ${p.end}` : ''}`, link: 'hr-perf' });
  ok(res, { message: `Plan ${b.outcome.toLowerCase()}` });
};

/** GET /api/performance/development */
exports.listDev = async (req, res) => {
  const scope = await planScope(req);
  const rows = await DevelopmentAction.find(scope ? { employee: { $in: scope } } : {}).sort({ due: 1 }).lean();
  const dir = await T.directory(rows.map(d => d.employee));
  ok(res, { items: rows.map(d => ({ id: d.devId, ...T.person(dir.get(String(d.employee))), kind: d.kind, action: d.action, due: d.due, status: d.status, by: d.createdByName || '', history: (d.history || []).map(h => ({ at: h.at, by: h.by, action: h.action })) })) });
};

/** POST /api/performance/development { employeeId?, kind, action, due } – yourself, your team, or anyone (HR) */
exports.addDev = async (req, res) => {
  const b = req.body || {}, errs = [], action = T.clean(b.action, 300);
  if (!DEV_KINDS.includes(b.kind)) errs.push(['kind', 'Choose a type']);
  if (action.length < 3) errs.push(['action', 'Describe the action']);
  if (!T.isoOk(b.due)) errs.push(['due', 'Due must look like 2027-01-31']);
  if (errs.length) return T.bad(res, errs);
  const emp = await forEmployee(req, res, b.employeeId, { self: true }); if (!emp) return;
  const devId = 'DV' + (await Counter.next('dev', 100)), by = await S.actorName(req);
  await DevelopmentAction.create({ devId, employee: emp._id, kind: b.kind, action, due: b.due, createdBy: req.user._id, createdByName: by, history: [{ by, action: 'Added' }] });
  await S.audit(req, 'Performance', `Development action for ${emp.name}: ${action}`, devId);
  // HR-039: when someone else adds it, the person is told (as for an improvement plan)
  const me = await selfEmployee(req);
  if (!(me && me._id.equals(emp._id))) await inbox.toEmployees([emp._id], { email: 'dev_action', icon: 'graduation-cap', text: `${by} added a development action for you: ${action} (due ${b.due})`, link: 'hr-perf' });
  ok(res, { message: 'Development action added', id: devId }, 201);
};

/** PATCH /api/performance/development/:devId { status } */
exports.devStatus = async (req, res) => {
  const d = await DevelopmentAction.findOne({ devId: String(req.params.devId || '').toUpperCase() });
  const scope = await planScope(req);
  if (!d || (scope && !scope.some(id => id.equals(d.employee)))) return T.fail(res, 404, 'Development action not found');
  const status = (req.body || {}).status;
  if (!DEV_STATUS.includes(status)) return T.bad(res, [['status', 'Status: Planned, In progress, Done or Dropped']]);
  if (d.status === status) return ok(res, { message: 'Nothing changed' });
  // HR-039 (decided 14 Dec 2026): an action someone else assigned (manager, HR) may be dropped only by whoever assigned it, HR or
  // Admin – not by the employee, and not by another manager up the line. Self-made actions keep their rules (the employee may drop them).
  if (status === 'Dropped') {
    const me = await selfEmployee(req), own = !!(me && d.employee.equals(me._id)), assignedByOther = !!(d.createdBy && !d.createdBy.equals(req.user._id));
    const ownerUser = (await Employee.findById(d.employee, 'user').lean() || {}).user, selfMade = !!(ownerUser && d.createdBy && d.createdBy.equals(ownerUser));
    const allowed = selfMade ? (own || isHR(req) || req.role === 'MANAGER') : (isHR(req) || !assignedByOther);
    if (!allowed) {
      await S.audit(req, 'Performance', `Refused: tried to drop development action ${d.devId} assigned by ${d.createdByName || 'someone else'}`, d.devId, ['status']);
      return T.fail(res, 403, own ? `${d.createdByName || 'Your manager'} assigned this action. You can mark it Planned, In progress or Done; ask them to drop it.` : 'Only whoever assigned this action, HR or Admin can drop it.');
    }
  }
  const by = await S.actorName(req), was = d.status;
  d.status = status; d.history.push({ by, action: `${was} → ${status}` });
  await d.save();
  await S.audit(req, 'Performance', `Development action ${d.devId}: ${status}`, d.devId);
  ok(res, { message: 'Updated' });
};
