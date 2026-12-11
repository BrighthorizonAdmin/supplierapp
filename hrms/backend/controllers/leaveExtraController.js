/**
 * Leave: policy, editing your own pending request, attachments, HR cancelling approved leave, approval delegation and
 * the year-end close.
 *
 *   Everyone    edit their own pending request, attach a document, see their own leave's attachment
 *   MANAGER     delegate their approvals; see attachments of their team (and teams delegated to them)
 *   HR, ADMIN   change the policy, cancel approved leave (not their own), run the year-end close, manage any delegation
 */
const LeaveRequest = require('../models/LeaveRequest');
const LeaveSettings = require('../models/LeaveSettings');
const LeaveDelegation = require('../models/LeaveDelegation');
const LeaveYearEnd = require('../models/LeaveYearEnd');
const PayrollRun = require('../models/PayrollRun');
const Employee = require('../models/Employee');
const User = require('../models/User');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const inbox = require('../services/inbox');
const { isHR, selfEmployee, reportsUnder } = require('../services/employeeAccess');
const { getPolicy, baseFor, clearPolicyCache } = require('../services/leavePolicy');
const { saveUpload, sendStored, detectType } = require('../services/fileStore');
const { balanceFor } = require('./managerTimeController');
const SC = require('../services/schedule');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const OPEN = ['Pending', 'Manager approved'];

/* ───────────── policy ───────────── */

/** GET /api/leaves/policy – everyone; with the earned leave carried into this year for the people the caller may see */
exports.getPolicy = async (req, res) => {
  const y = +T.today().slice(0, 4), me = await selfEmployee(req), see = new Set([...(await T.teamIds(req)), ...(me ? [me._id] : [])].map(String));
  const ye = await LeaveYearEnd.findOne({ year: y - 1 }, 'rows').lean();
  ok(res, { items: (await getPolicy()).map(p => ({ ...p, base: baseFor(p, y) })), carried: Object.fromEntries(((ye && ye.rows) || []).filter(r => r.carry && see.has(String(r.employee))).map(r => [r.employeeId, r.carry])) });
};

/** PUT /api/leaves/policy (HR, Admin) { items: [{ type, days, carry, docAfter }] } – balances follow it at once */
exports.setPolicy = async (req, res) => {
  const items = Array.isArray((req.body || {}).items) ? req.body.items : null;
  if (!items) return T.bad(res, [['items', 'Send the policy rows']]);
  const cur = await getPolicy(), errs = [];
  const next = cur.map(p => {
    const x = items.find(i => i.type === p.type); if (!x) return p;
    const num = (v, hi) => (v === undefined ? undefined : Number(v));
    const days = num(x.days), carry = num(x.carry), docAfter = num(x.docAfter);
    if (days !== undefined && !(days >= 0 && days <= 60 && days * 2 === Math.round(days * 2))) errs.push([`${p.type}.days`, `${p.type}: 0 to 60 days, in half days`]);
    if (carry !== undefined && !(Number.isInteger(carry) && carry >= 0 && carry <= 60)) errs.push([`${p.type}.carry`, `${p.type}: carry forward 0 to 60 days`]);
    if (docAfter !== undefined && !(Number.isInteger(docAfter) && docAfter >= 0 && docAfter <= 30)) errs.push([`${p.type}.docAfter`, `${p.type}: document after 0 to 30 days`]);
    return { type: p.type, base: p.base, days: days ?? p.days, carry: carry ?? p.carry, docAfter: docAfter ?? p.docAfter };
  });
  if (errs.length) return T.bad(res, errs);
  const changed = next.filter((p, i) => JSON.stringify(p) !== JSON.stringify({ type: cur[i].type, base: cur[i].base, days: cur[i].days, carry: cur[i].carry, docAfter: cur[i].docAfter }));
  if (!changed.length) return ok(res, { message: 'Nothing changed', items: cur });
  await LeaveSettings.updateOne({ _id: 'leave' }, { $set: { policy: next, updatedBy: await S.actorName(req) } }); clearPolicyCache();
  await S.audit(req, 'Leave', `Changed the leave policy: ${changed.map(p => `${p.type} ${p.days} days, carry ${p.carry}${p.docAfter ? `, document after ${p.docAfter} days` : ''}`).join('; ')}`, 'LEAVE-POLICY');
  ok(res, { message: 'Leave policy saved. Balances follow it straight away.', items: next });
};

/* ───────────── own request: edit, attachment ───────────── */

async function loadLeave(req, res) {
  const l = await LeaveRequest.findOne({ requestId: String(req.params.requestId || '').toUpperCase() });
  if (!l) { T.fail(res, 404, 'Leave request not found'); return {}; }
  return { l, me: await selfEmployee(req) };
}

/** PUT /api/leaves/:requestId { from, to, reason, halfDay? } – your own request while it waits for your manager */
exports.edit = async (req, res) => {
  const { l, me } = await loadLeave(req, res); if (!l) return;
  if (!me || !l.employee.equals(me._id)) return T.fail(res, 403, 'You can only change your own leave requests.');
  if (l.status !== 'Pending') return T.fail(res, 409, l.status === 'Manager approved' ? 'Your manager has already approved it. Cancel it and apply again.' : `A ${l.status.toLowerCase()} request cannot be changed.`);
  if (l.type === 'Optional holiday') return T.fail(res, 409, 'An optional holiday is one of the listed days. Cancel it and choose another one.');
  const b = req.body || {}, from = b.from, to = b.to || b.from, reason = T.clean(b.reason ?? l.reason, 1000), half = b.halfDay === true || b.halfDay === 'true', errs = [];
  if (!T.isoOk(from)) errs.push(['from', 'Start date must look like 2026-12-04']);
  if (!T.isoOk(to)) errs.push(['to', 'End date must look like 2026-12-04']);
  if (!errs.length && to < from) errs.push(['to', 'End date cannot be before the start date']);
  if (!errs.length && from.slice(0, 4) !== to.slice(0, 4)) errs.push(['to', 'Split a request that crosses into the next year']);
  if (!errs.length && half && from !== to) errs.push(['halfDay', 'A half day must be a single date']);
  if (reason.length < 3) errs.push(['reason', 'Give a reason']);
  if (errs.length) return T.bad(res, errs);
  const days = await SC.leaveDays(me, l.type, from, to, half), rule = (await getPolicy()).find(p => p.type === l.type);
  if (!days) return T.bad(res, [['from', 'Those dates are all weekly offs or holidays, so no leave is needed']]);
  if (rule && rule.docAfter && days > rule.docAfter && !(l.attachment && l.attachment.storageName)) return T.bad(res, [['file', `${l.type} over ${rule.docAfter} days needs a document. Attach it first.`]]);
  if (await LeaveRequest.exists({ _id: { $ne: l._id }, employee: me._id, status: { $in: [...OPEN, 'Approved'] }, from: { $lte: to }, to: { $gte: from } })) return T.fail(res, 409, 'You already have a leave request on those dates.');
  if (!['Loss of pay', 'Maternity leave', 'Paternity leave'].includes(l.type)) {
    const bal = (await balanceFor(await Employee.findById(me._id).select('leaveOverrides'), +from.slice(0, 4))).find(x => x.type === l.type);
    const pending = (await LeaveRequest.aggregate([{ $match: { _id: { $ne: l._id }, employee: me._id, type: l.type, status: { $in: OPEN } } }, { $group: { _id: null, d: { $sum: '$days' } } }]))[0];
    if (bal && days + (pending ? pending.d : 0) > bal.remaining) return T.fail(res, 400, `You have ${bal.remaining} day(s) of ${l.type} left.`);
  }
  const by = await S.actorName(req), was = `${l.from}${l.to !== l.from ? '–' + l.to : ''}`;
  const done = await LeaveRequest.findOneAndUpdate({ _id: l._id, status: 'Pending' }, { $set: { from, to, days, halfDay: half, reason }, $push: { history: { by, action: `Changed from ${was} to ${from}${to !== from ? '–' + to : ''}` } } }, { new: true });
  if (!done) return T.fail(res, 409, 'It was decided just now. Refresh to see it.');
  await S.audit(req, 'Leave', `Changed ${l.type} ${l.requestId}: ${was} → ${from}${to !== from ? '–' + to : ''}`, l.requestId);
  await inbox.toApprover(me, { icon: 'plane', text: `${by} changed their ${l.type.toLowerCase()} request to ${from}${to !== from ? ' – ' + to : ''}`, link: 'hr-leave' });
  ok(res, { message: 'Leave request updated' });
};

/** May this request see a leave's attachment? The employee, their reporting line (and delegates), HR and Admin. */
async function canSeeLeave(req, l, me) {
  if (isHR(req) || (me && l.employee.equals(me._id))) return true;
  return (await T.teamIds(req)).some(id => id.equals(l.employee));
}

/** GET /api/leaves/:requestId/attachment */
exports.attachment = async (req, res) => {
  const { l, me } = await loadLeave(req, res); if (!l) return;
  if (!(await canSeeLeave(req, l, me))) return T.fail(res, 404, 'Leave request not found');
  if (!l.attachment || !l.attachment.storageName) return T.fail(res, 404, 'No document attached');
  return sendStored(res, l.attachment, l.attachment.originalName || `${l.requestId}-document`);
};

/** PUT /api/leaves/:requestId/attachment (multipart file) – your own request, until it is final */
exports.uploadAttachment = async (req, res) => {
  const { l, me } = await loadLeave(req, res); if (!l) return;
  if (!me || !l.employee.equals(me._id)) return T.fail(res, 403, 'You can only attach documents to your own leave.');
  if (!OPEN.includes(l.status)) return T.fail(res, 409, `A ${l.status.toLowerCase()} request cannot be changed.`);
  if (!req.file) return T.bad(res, [['file', 'Attach the document']]);
  if (!detectType(req.file)) return T.bad(res, [['file', 'The document must be a PDF, JPG or PNG file']]);
  l.attachment = saveUpload(req.file); l.history.push({ by: await S.actorName(req), action: 'Document attached' }); await l.save();
  await S.audit(req, 'Leave', `Attached a document to ${l.requestId}`, l.requestId);
  ok(res, { message: 'Document attached' });
};

/** POST /api/leaves/:requestId/hr-cancel (HR, Admin) { reason } – also approved leave, unless that month's payroll is frozen */
exports.hrCancel = async (req, res) => {
  const reason = T.clean((req.body || {}).reason, 500);
  if (reason.length < 3) return T.bad(res, [['reason', 'Give a reason']]);
  const { l, me } = await loadLeave(req, res); if (!l) return;
  if (me && l.employee.equals(me._id)) return T.fail(res, 403, 'Someone else in HR has to cancel your own leave.');
  if (![...OPEN, 'Approved'].includes(l.status)) return T.fail(res, 409, `This request is already ${l.status.toLowerCase()}.`);
  const months = [...new Set([l.from.slice(0, 7), l.to.slice(0, 7)])];
  if (await PayrollRun.exists({ month: { $in: months }, step: { $gte: 3 } })) return T.fail(res, 409, 'Payroll for that month is frozen. Correct it with an arrears adjustment instead.');
  const by = await S.actorName(req);
  const done = await LeaveRequest.findOneAndUpdate({ _id: l._id, status: l.status }, { $set: { status: 'Cancelled', cancelledBy: by, cancelReason: reason }, $push: { history: { by, action: `Cancelled by HR: ${reason}` } } }, { new: true });
  if (!done) return T.fail(res, 409, 'Someone else changed this request just now.');
  const emp = await Employee.findById(l.employee, 'name').lean();
  await S.audit(req, 'Leave', `Cancelled ${emp.name}'s ${l.status.toLowerCase()} ${l.type}, ${l.from} to ${l.to}: ${reason}`, l.requestId);
  await inbox.toEmployees([l.employee], { icon: 'plane', text: `Your ${l.type.toLowerCase()} (${l.from}${l.to !== l.from ? ' to ' + l.to : ''}) was cancelled by HR: ${reason}`, link: 'hr-leave' });
  ok(res, { message: 'Leave cancelled; the balance is back' });
};

/* ───────────── delegation ───────────── */

const dgOut = (d, dir) => ({ id: d.delegationId, from: (dir.get(String(d.from)) || {}).name || '', fromId: (dir.get(String(d.from)) || {}).employeeId || '', to: (dir.get(String(d.to)) || {}).name || '', toId: (dir.get(String(d.to)) || {}).employeeId || '', start: d.start, end: d.end, note: d.note, active: d.active });

/** GET /api/leaves/delegations – HR/Admin all, others the ones from or to them */
exports.listDelegations = async (req, res) => {
  const me = await selfEmployee(req);
  const f = isHR(req) ? { active: true } : { active: true, $or: [{ from: me ? me._id : null }, { to: me ? me._id : null }] };
  const rows = await LeaveDelegation.find(f).sort({ start: -1 }).lean();
  const dir = await T.directory(rows.flatMap(d => [d.from, d.to]));
  // who this person may delegate to: the same rules addDelegation checks (an approver login, active, not themselves,
  // not someone in their own reporting tree), so the form offers only choices the server accepts
  let approvers = [];
  if (me && req.role !== 'EMPLOYEE') {
    const logins = await User.find({ isActive: true, role: { $in: ['MANAGER', 'HR', 'ADMIN'] } }, '_id').lean();
    const below = new Set((await reportsUnder(me._id)).map(String));
    const emps = await Employee.find({ user: { $in: logins.map(u => u._id) }, isActive: true, status: { $ne: 'Exited' }, _id: { $ne: me._id } }, 'employeeId name designation').sort({ name: 1 }).lean();
    approvers = emps.filter(e => !below.has(String(e._id))).map(e => ({ employeeId: e.employeeId, name: e.name, designation: e.designation }));
  }
  ok(res, { items: rows.map(d => dgOut(d, dir)), approvers });
};

/** POST /api/leaves/delegations { to (employee ID), start, end, note } – a manager (or HR/Admin) for their own approvals */
exports.addDelegation = async (req, res) => {
  const me = await T.me(req, res); if (!me) return;
  if (req.role === 'EMPLOYEE') return T.fail(res, 403, 'Only managers, HR and Admin approve requests, so only they can delegate.');
  const b = req.body || {}, errs = [];
  if (!T.isoOk(b.start)) errs.push(['start', 'From must look like 2026-12-04']);
  if (!T.isoOk(b.end)) errs.push(['end', 'To must look like 2026-12-04']);
  if (!errs.length && b.end < b.start) errs.push(['end', '“To” must be on or after “From”']);
  if (!errs.length && b.end < T.today()) errs.push(['end', 'The period has already ended']);
  if (!errs.length && T.daysBetween(b.start, b.end) > 90) errs.push(['end', 'At most 90 days']);
  if (errs.length) return T.bad(res, errs);
  const to = T.EMP_ID_RX.test(String(b.to || '').toUpperCase()) ? await Employee.findOne({ employeeId: String(b.to).toUpperCase(), isActive: true, status: { $ne: 'Exited' } }, 'name user') : null;
  if (!to) return T.bad(res, [['to', 'Choose who approves for you']]);
  if (to._id.equals(me._id)) return T.bad(res, [['to', 'Choose someone else']]);
  const u = to.user && await User.findOne({ _id: to.user, isActive: true, role: { $in: ['MANAGER', 'HR', 'ADMIN'] } }, '_id');
  if (!u) return T.bad(res, [['to', `${to.name} cannot approve: choose a manager, HR or Admin`]]);
  if ((await reportsUnder(me._id)).some(id => id.equals(to._id))) return T.bad(res, [['to', `${to.name} reports to you; they cannot approve their own team's requests`]]);
  if (await LeaveDelegation.exists({ from: me._id, active: true, start: { $lte: b.end }, end: { $gte: b.start } })) return T.fail(res, 409, 'You already delegated for part of those dates.');
  const id = 'DG' + (await Counter.next('delegation', 100));
  await LeaveDelegation.create({ delegationId: id, from: me._id, to: to._id, start: b.start, end: b.end, note: T.clean(b.note, 200), createdBy: req.user._id });
  await S.audit(req, 'Leave', `Delegated approvals to ${to.name} (${b.start} – ${b.end})`, id);
  await inbox.toUsers([to.user], { icon: 'user-check', text: `${me.name} asked you to approve their team's requests from ${b.start} to ${b.end}`, link: 'hr-leave' });
  ok(res, { message: `Approvals delegated to ${to.name}`, id }, 201);
};

/** DELETE /api/leaves/delegations/:id – whoever delegated, or HR/Admin */
exports.removeDelegation = async (req, res) => {
  const d = await LeaveDelegation.findOne({ delegationId: String(req.params.id || '').toUpperCase(), active: true });
  if (!d) return T.fail(res, 404, 'Delegation not found');
  const me = await selfEmployee(req);
  if (!isHR(req) && !(me && d.from.equals(me._id))) return T.fail(res, 403, 'Only the person who delegated, or HR, can remove it.');
  d.active = false; d.removedBy = req.user._id; d.removedAt = new Date(); await d.save();
  await S.audit(req, 'Leave', `Removed approval delegation ${d.delegationId}`, d.delegationId);
  ok(res, { message: 'Delegation removed' });
};

/* ───────────── year-end close ───────────── */

async function yearEndRows(year) {
  const policy = await getPolicy(), el = policy.find(p => p.type === 'Earned leave') || { carry: 0 };
  const emps = await Employee.find({ isActive: true, status: { $ne: 'Exited' } }, 'employeeId name leaveOverrides').sort({ name: 1 });
  const rows = [];
  for (const e of emps) {
    const b = await balanceFor(e, year), earned = (b.find(x => x.type === 'Earned leave') || { remaining: 0 }).remaining;
    const carry = Math.min(earned, el.carry || 0), encash = Math.min(Math.max(earned - carry, 0), 10), lapse = Math.max(earned - carry - encash, 0);
    rows.push({ employee: e._id, employeeId: e.employeeId, name: e.name, earnedLeft: earned, carry, encash, lapse });
  }
  return rows;
}

/** GET /api/leaves/year-end?year= (HR, Admin) – what the close would do, or what it did */
exports.yearEndPreview = async (req, res) => {
  const year = Number(req.query.year) || +T.today().slice(0, 4);
  const done = await LeaveYearEnd.findOne({ year }).lean();
  ok(res, { year, done: !!done, ranAt: done ? done.createdAt : null, ranBy: done ? done.byName : '', rows: done ? done.rows : await yearEndRows(year), rules: 'Earned leave carries forward up to the policy limit; up to 10 more days are encashed (basic ÷ 26 a day, paid with January payroll); the rest lapses. Other leave types do not carry forward.' });
};

/** POST /api/leaves/year-end (HR, Admin) { year } – once per year */
exports.yearEndRun = async (req, res) => {
  const year = Number((req.body || {}).year);
  if (!(year >= 2020 && year <= +T.today().slice(0, 4))) return T.bad(res, [['year', 'Choose this year or an earlier one']]);
  if (year === +T.today().slice(0, 4) && T.today().slice(5, 7) !== '12') return T.fail(res, 409, `The ${year} leave year can be closed from December.`);
  if (await LeaveYearEnd.exists({ year })) return T.fail(res, 409, `The ${year} leave year is already closed.`);
  const rows = await yearEndRows(year), by = await S.actorName(req);
  try { await LeaveYearEnd.create({ year, rows, by: req.user._id, byName: by }); }
  catch (e) { if (e.code === 11000) return T.fail(res, 409, `The ${year} leave year is already closed.`); throw e; }
  const enc = rows.reduce((a, r) => a + r.encash, 0), car = rows.reduce((a, r) => a + r.carry, 0);
  await S.audit(req, 'Leave', `Closed the ${year} leave year: ${car} days carried forward, ${enc} days to encash in January ${year + 1} payroll`, `YE-${year}`);
  await inbox.toEmployees(rows.map(r => r.employee), { icon: 'calendar-check', text: `${year} leave year closed. Your ${year + 1} balances include earned leave carried forward.`, link: 'hr-leave' });
  ok(res, { message: `${year} closed: ${car} days carried forward, ${enc} days encashed in January ${year + 1} payroll` });
};
