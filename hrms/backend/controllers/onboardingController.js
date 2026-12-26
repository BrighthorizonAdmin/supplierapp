/**
 * Onboarding: joiners (from recruitment or added directly), their checklist, and creating the employee record.
 *
 *   ADMIN, HR  everything: add joiners, edit details, tick any item, create the employee record and login
 *   MANAGER    joiners who will report to them: view (without CTC or contact details) and tick the items owned by "Manager"
 *   EMPLOYEE   no access (blocked in the routes)
 *
 * The employee record is created through the same code as POST /api/employees (same validation, same ID sequence),
 * once per joiner: the onboarding record is claimed first and linked afterwards, so a repeat cannot create a duplicate.
 */
const Onboarding = require('../models/Onboarding');
const Employee = require('../models/Employee');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const { isHR, selfEmployee } = require('../services/employeeAccess');
const { inviteLogin } = require('../services/userInvite');
const employees = require('./employeeController');
const { CHECKLIST } = require('../config/recruitment');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const pct = o => (o.tasks.length ? Math.round(o.tasks.filter(t => t.done).length / o.tasks.length * 100) : 0);

async function ctx(req) {
  if (req._ob) return req._ob;
  req._ob = { me: await selfEmployee(req), hr: isHR(req) };
  return req._ob;
}
const reportsToMe = (o, x) => !!(x.me && o.reportsTo && x.me._id.equals(o.reportsTo));
const canTick = (o, t, x) => o.status === 'In progress' && (x.hr || (t.owner === 'Manager' && reportsToMe(o, x)));

// HR-035: what would stop the employee record being created at the end (the same lists the Employees form checks)
const blockers = (o, m) => [
  !m.designations.includes(o.designation) && `Designation “${o.designation || '—'}” is not in the HR list`,
  !m.departments.includes(o.department) && `Department “${o.department || '—'}” is not in the HR list`,
  !m.offices.includes(o.location) && `Office “${o.location || '—'}” is not in the HR list`,
].filter(Boolean);

async function out(list, x) {
  const [dir, m] = await Promise.all([T.directory(list.flatMap(o => [o.reportsTo, o.employee]).filter(Boolean)), S.getMasters()]);
  return list.map(o => ({
    id: o.obId, name: o.name, designation: o.designation, department: o.department, location: o.location, joiningDate: o.joiningDate,
    reportsTo: (dir.get(String(o.reportsTo)) || {}).name || '', reportsToId: (dir.get(String(o.reportsTo)) || {}).employeeId || '',
    type: o.employmentType || 'Full-time', contractEnd: o.contractEnd || '',
    status: o.status, progress: pct(o), open: o.tasks.filter(t => !t.done).length, needsFix: o.employee ? [] : blockers(o, m), fromRecruitment: !!o.candidate, employeeId: o.employee ? (dir.get(String(o.employee)) || {}).employeeId || '' : '',
    tasks: o.tasks.map((t, i) => ({ index: i, title: t.title, owner: t.owner, done: t.done, doneBy: t.doneBy || '', doneAt: t.doneAt || null, canTick: canTick(o, t, x) })),
    // pay and contact details for HR and Admin only
    ...(x.hr ? { ctc: o.ctc || 0, phone: o.phone || '', workEmail: o.email || '', history: (o.history || []).map(h => ({ at: h.at, by: h.by, action: h.action })) } : {}),
  }));
}

/** GET /api/onboarding?status=&q=&page=&limit= */
exports.list = async (req, res) => {
  const x = await ctx(req), q = req.query, f = {};
  if (!x.hr) f.reportsTo = x.me ? x.me._id : null;
  if (q.status) f.status = T.clean(q.status, 20);
  if (q.q) { const rx = new RegExp(T.esc(T.clean(q.q, 60)), 'i'); f.$or = [{ obId: rx }, { name: rx }, { designation: rx }, { department: rx }]; }
  const pg = T.page(q);
  const [total, rows] = await Promise.all([Onboarding.countDocuments(f), Onboarding.find(f).sort({ status: 1, joiningDate: 1 }).skip(pg.skip).limit(pg.limit).lean()]);
  ok(res, { items: await out(rows, x), pagination: T.pageMeta(pg, total) });
};

async function load(req, res) {
  const o = await Onboarding.findOne({ obId: String(req.params.obId || '').toUpperCase() });
  const x = await ctx(req);
  if (!o || !(x.hr || reportsToMe(o, x))) { T.fail(res, 404, 'Joiner not found'); return {}; }
  return { o, x };
}

/** GET /api/onboarding/:obId */
exports.getOne = async (req, res) => { const { o, x } = await load(req, res); if (!o) return; ok(res, { item: (await out([o], x))[0] }); };

async function readBody(b, partial) {
  const errs = [], v = {}, m = await S.getMasters();
  if (!partial || b.name !== undefined) { v.name = T.clean(b.name, 100); if (v.name.length < 2) errs.push(['name', 'Give the full name']); }
  if (!partial || b.designation !== undefined) { v.designation = T.clean(b.designation, 80); if (!m.designations.includes(v.designation)) errs.push(['designation', 'Choose a designation from the HR list']); } // HR-035: as on the Employees form
  if (!partial || b.department !== undefined) { v.department = T.clean(b.department, 60); if (!m.departments.includes(v.department)) errs.push(['department', 'Choose a department']); }
  if (!partial || b.location !== undefined) { v.location = T.clean(b.location, 80); if (!m.offices.includes(v.location)) errs.push(['location', 'Choose an office']); }
  if (!partial || b.joiningDate !== undefined) { v.joiningDate = String(b.joiningDate || ''); if (!T.isoOk(v.joiningDate)) errs.push(['joiningDate', 'Joining date must look like 2026-12-14']); }
  if (!partial || b.ctc !== undefined) { v.ctc = b.ctc === undefined || b.ctc === '' ? 0 : Math.round(Number(b.ctc)); if (!(v.ctc >= 0)) errs.push(['ctc', 'Annual CTC in rupees']); }
  if (b.phone !== undefined) v.phone = T.clean(b.phone, 20);
  if (b.workEmail !== undefined) { v.email = T.clean(b.workEmail, 254).toLowerCase(); if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email)) errs.push(['workEmail', 'Work email is not valid']); }
  if (!partial || b.reportsTo !== undefined) {
    const id = String(b.reportsTo || '').toUpperCase();
    if (!id) v.reportsTo = null;
    else { const e = T.EMP_ID_RX.test(id) ? await Employee.findOne({ employeeId: id, isActive: true, status: { $ne: 'Exited' } }, '_id') : null; if (!e) errs.push(['reportsTo', 'Choose who they report to']); else v.reportsTo = e._id; }
  }
  return { v, errs };
}

/** POST /api/onboarding (HR, Admin) { name, designation, department, reportsTo, location, joiningDate, ctc, phone?, workEmail? } – a joiner not from recruitment */
exports.create = async (req, res) => {
  const { v, errs } = await readBody(req.body || {}, false);
  if (errs.length) return T.bad(res, errs);
  const by = await S.actorName(req), obId = 'OB' + (await Counter.next('onboarding', 100));
  await Onboarding.create({ obId, ...v, tasks: CHECKLIST.map(([title, owner]) => ({ title, owner, done: false })), history: [{ by, action: 'Added directly' }], createdBy: req.user._id });
  await S.audit(req, 'Onboarding', `Started onboarding for ${v.name}`, obId);
  ok(res, { message: `Onboarding started for ${v.name}`, id: obId }, 201);
};

/** PUT /api/onboarding/:obId (HR, Admin) – details, while in progress */
exports.update = async (req, res) => {
  const { o } = await load(req, res); if (!o) return;
  if (o.status !== 'In progress') return T.fail(res, 409, `This onboarding is ${o.status.toLowerCase()}.`);
  const { v, errs } = await readBody(req.body || {}, true);
  if (errs.length) return T.bad(res, errs);
  const changed = Object.keys(v).filter(k => String(o[k] ?? '') !== String(v[k] ?? ''));
  if (!changed.length) return ok(res, { message: 'Nothing changed' });
  Object.assign(o, v); o.history.push({ by: await S.actorName(req), action: `Edited ${changed.join(', ')}` }); await o.save();
  await S.audit(req, 'Onboarding', `Edited onboarding of ${o.name}`, o.obId, changed);
  ok(res, { message: `${o.name} updated` });
};

/** PATCH /api/onboarding/:obId/tasks/:index { done } – HR any item; the reporting manager the "Manager" items */
exports.tick = async (req, res) => {
  const { o, x } = await load(req, res); if (!o) return;
  const i = Number(req.params.index), t = o.tasks[i], done = (req.body || {}).done;
  if (!t) return T.fail(res, 404, 'Checklist item not found');
  if (typeof done !== 'boolean') return T.bad(res, [['done', 'done must be true or false']]);
  if (o.status !== 'In progress') return T.fail(res, 409, `This onboarding is ${o.status.toLowerCase()}.`);
  if (!canTick(o, t, x)) return T.fail(res, 403, `“${t.title}” is owned by ${t.owner}.`);
  if (t.done === done) return ok(res, { message: 'Nothing changed', progress: pct(o) });
  const by = await S.actorName(req);
  const r = await Onboarding.updateOne({ _id: o._id, status: 'In progress', [`tasks.${i}.done`]: !done }, { $set: { [`tasks.${i}.done`]: done, [`tasks.${i}.doneBy`]: done ? by : null, [`tasks.${i}.doneAt`]: done ? new Date() : null }, $push: { history: { by, action: `${done ? 'Done' : 'Reopened'}: ${t.title}` } } });
  if (!r.modifiedCount) return T.fail(res, 409, 'Someone else changed this item just now.');
  const now = await Onboarding.findById(o._id).lean();
  await S.audit(req, 'Onboarding', `${o.name}: ${done ? 'done' : 'reopened'} “${t.title}”`, o.obId);
  ok(res, { message: done ? 'Marked done' : 'Marked not done', progress: pct(now) });
};

/** Runs POST /api/employees with this body and returns { status, body } (same validation and ID sequence as the Employees screen). */
function termsForEmployee(o) {
  const type = o.employmentType || 'Full-time';
  if (type === 'Intern') return { type, st: 'Active', probMonths: 0, notice: 7, ...(o.contractEnd ? { endDate: o.contractEnd } : {}) };
  if (type === 'Part-time') return { type, probMonths: 6, notice: 15 };
  return { type };
}
function createEmployee(req, body) {
  return new Promise((resolve, reject) => {
    const fake = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; } };
    employees.create({ ...req, body, role: req.role, user: req.user, ip: req.ip }, fake).catch(reject);
  });
}

/**
 * POST /api/onboarding/:obId/complete (HR, Admin) { createLogin?: true } – checklist at 100%: creates the employee record
 * (once) and, if asked, their login. The record is claimed first, so two clicks or a retry cannot create two employees.
 */
exports.complete = async (req, res) => {
  const { o } = await load(req, res); if (!o) return;
  if (o.employee) return T.fail(res, 409, `${o.name} already has an employee record.`);
  if (o.status !== 'In progress') return T.fail(res, 409, `This onboarding is ${o.status.toLowerCase()}.`);
  if (pct(o) < 100) return T.fail(res, 409, `Finish the checklist first (${pct(o)}% done).`);
  const claimed = await Onboarding.findOneAndUpdate({ _id: o._id, status: 'In progress', employee: { $exists: false }, creating: { $ne: true } }, { $set: { creating: true } }, { new: true });
  if (!claimed) return T.fail(res, 409, 'The employee record is already being created.');
  const mgr = o.reportsTo ? await Employee.findById(o.reportsTo, 'name').lean() : null;
  let r;
  try {
    r = await createEmployee(req, { name: o.name, des: o.designation, dep: o.department, loc: o.location, doj: o.joiningDate, mgr: mgr ? mgr.name : '—', ctc: o.ctc || 0, phone: o.phone || '', email: o.email || '', source: `Onboarding ${o.obId}`,
      // from the accepted offer (decided 26 Dec 2026): an intern has no probation and 7 days' notice; part-time 15 days' notice
      ...termsForEmployee(o), createLogin: (req.body || {}).createLogin === true });
  } catch (e) { await Onboarding.updateOne({ _id: o._id }, { $unset: { creating: 1 } }); throw e; }
  if (r.status >= 300) {
    await Onboarding.updateOne({ _id: o._id }, { $unset: { creating: 1 } });
    const why = (r.body.errors || []).map(e => e.message).join('; ') || r.body.message;
    return res.status(r.status).json({ ...r.body, message: `The employee record could not be created: ${why}. Fix the joiner's details and try again.` });
  }
  const emp = await Employee.findOne({ employeeId: r.body.employee.id });
  const by = await S.actorName(req);
  await Onboarding.updateOne({ _id: o._id }, { $set: { employee: emp._id, status: 'Completed' }, $unset: { creating: 1 }, $push: { history: { by, action: `Employee record ${emp.employeeId} created` } } });
  await S.audit(req, 'Onboarding', `Created employee record ${emp.employeeId} for ${o.name}`, o.obId);
  // the login (when asked) is created by the Add employee step itself (HR-019)
  const login = r.body.login || ((req.body || {}).createLogin === true && !o.email ? { ok: false, message: 'A work email is needed to create the login.' } : null);
  ok(res, { message: `${o.name} added as ${emp.employeeId}.${login ? ' ' + login.message : ''}`, employeeId: emp.employeeId, login });
};
