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
const Employee = require('../models/Employee');
const User = require('../models/User');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const inbox = require('../services/inbox');
const { isHR, selfEmployee, reportsUnder } = require('../services/employeeAccess');
const { getPolicy, baseFor, clearPolicyCache, yearEndText } = require('../services/leavePolicy');
const { saveUpload, sendStored, detectType, storedExists } = require('../services/fileStore');
const { balanceFor } = require('./managerTimeController');
const SC = require('../services/schedule');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const OPEN = ['Pending', 'Manager approved'];

/* ───────────── policy ───────────── */

/** GET /api/leaves/policy – everyone; with the earned leave carried into this year for the people the caller may see */
exports.getPolicy = async (req, res) => {
  const y = +T.today().slice(0, 4), me = await selfEmployee(req), see = new Set([...(await T.teamIds(req)), ...(me ? [me._id] : [])].map(String));
  const ye = await LeaveYearEnd.findOne({ year: y - 1 }, 'rows').lean();
  // what each person the caller may see has earned and can still use (nobody else's balance can be worked out from the policy)
  const CO = require('../services/compOff'), ids = [...see], data = await CO.load(ids), names = new Map((await Employee.find({ _id: { $in: ids } }, 'employeeId').lean()).map(e => [String(e._id), e.employeeId])), compOff = {};
  for (const id of ids) { const d = data(id); if (d.credits.length) { const v = CO.yearView(d.credits, d.leaves, y, T.today()); compOff[names.get(id)] = [v.remaining, v.used + v.remaining]; } }
  ok(res, { compOff, items: (await getPolicy()).map(p => ({ ...p, base: baseFor(p, y), yearEnd: yearEndText(p), ...(p.type === 'Comp-off' ? { days: 0, expires: p.expires || CO.EXPIRY_DAYS } : {}) })), carried: Object.fromEntries(((ye && ye.rows) || []).filter(r => r.carry && see.has(String(r.employee))).map(r => [r.employeeId, r.carry])) });
};

/**
 * PUT /api/leaves/policy (HR, Admin) { items: [{ type, days, carry, docAfter, credit, halfDay, active }] } – balances follow it at once.
 * HR-065: a row with a new name adds a paid leave type; a type HR added can be switched off (active: false), never deleted, because
 * past requests keep its name.
 */
exports.setPolicy = async (req, res) => {
  const items = Array.isArray((req.body || {}).items) ? req.body.items : null;
  if (!items || items.length > 40 || items.some(i => !i || typeof i !== 'object')) return T.bad(res, [['items', 'Send the policy rows']]);
  const KEYS = ['type', 'base', 'days', 'carry', 'docAfter', 'credit', 'halfDay', 'custom', 'active', 'expires'];
  const pick = p => ({ type: p.type, base: p.base || 0, days: p.days, carry: p.carry || 0, docAfter: p.docAfter || 0, credit: p.credit || 'Yearly', halfDay: p.halfDay !== false, custom: !!p.custom, active: p.active !== false, ...(p.type === 'Comp-off' ? { expires: p.expires || 90 } : {}) });
  const cur = (await getPolicy()).map(pick), errs = [], low = s => String(s).toLowerCase();
  const read = (p, x) => {
    const num = v => (v === undefined ? undefined : v === null || v === '' ? NaN : Number(v));
    const days = num(x.days), carry = num(x.carry), docAfter = num(x.docAfter), t = p.type;
    if (days !== undefined && !(days >= 0 && days <= 60 && days * 2 === Math.round(days * 2))) errs.push([`${t}.days`, `${t}: 0 to 60 days, in half days`]);
    if (carry !== undefined && !(Number.isInteger(carry) && carry >= 0 && carry <= 60)) errs.push([`${t}.carry`, `${t}: carry forward 0 to 60 days`]);
    // HR-065 (decided 15 Dec 2026): only Earned leave carries forward; every other type lapses at the close, so it has no cap
    if (carry && t !== 'Earned leave') errs.push([`${t}.carry`, `Only Earned leave is carried forward at the year-end close; ${t} lapses, so it cannot have a carry-forward limit`]);
    if (docAfter !== undefined && !(Number.isInteger(docAfter) && docAfter >= 0 && docAfter <= 30)) errs.push([`${t}.docAfter`, `${t}: document after 0 to 30 days`]);
    if (x.credit !== undefined && !['Yearly', 'Monthly'].includes(x.credit)) errs.push([`${t}.credit`, `${t}: credited Yearly or Monthly`]);
    const expires = num(x.expires);
    if (expires !== undefined && !(t === 'Comp-off' && Number.isInteger(expires) && expires >= 1 && expires <= 365)) errs.push([`${t}.expires`, t === 'Comp-off' ? 'Comp-off: usable for 1 to 365 days after the day worked' : `${t} does not expire this way`]);
    if (t === 'Comp-off' && days) errs.push(['Comp-off.days', 'Comp-off has no yearly days: it is earned by approved work on a weekly off or holiday']);
    for (const k of ['halfDay', 'active']) if (x[k] !== undefined && typeof x[k] !== 'boolean') errs.push([`${t}.${k}`, `${t}: ${k} must be true or false`]);
    if (x.active === false && !p.custom) errs.push([`${t}.active`, `${t} is a standard type and stays on. Set its days to 0 instead.`]);
    return { ...p, days: days ?? p.days, carry: carry ?? p.carry, docAfter: docAfter ?? p.docAfter, credit: x.credit ?? p.credit, halfDay: x.halfDay ?? p.halfDay, active: x.active ?? p.active, ...(t === 'Comp-off' ? { days: 0, expires: expires ?? p.expires } : {}) };
  };
  const next = cur.map(p => { const x = items.find(i => i.type === p.type); return x ? read(p, x) : p; });
  for (const x of items.filter(i => !cur.some(p => p.type === i.type))) {
    const type = T.clean(x.type, 40).replace(/\s+/g, ' ');
    if (!/^[A-Za-z][A-Za-z -]{2,39}$/.test(type)) { errs.push(['type', 'Leave type name: 3 to 40 letters, spaces or hyphens']); continue; }
    if ([...LeaveRequest.TYPES, ...next.map(p => p.type)].some(t => low(t) === low(type))) { errs.push(['type', `There is already a leave type called ${type}`]); continue; }
    if (x.days === undefined) { errs.push([`${type}.days`, `${type}: enter the days a year`]); continue; }
    next.push(read({ type, base: 0, days: 0, carry: 0, docAfter: 0, credit: 'Yearly', halfDay: true, custom: true, active: true }, x));
  }
  if (errs.length) return T.bad(res, errs);
  const same = (a, b) => b && KEYS.every(k => a[k] === b[k]), changed = next.filter((p, i) => !same(p, cur[i]));
  if (!changed.length) return ok(res, { message: 'Nothing changed', items: cur });
  await LeaveSettings.updateOne({ _id: 'leave' }, { $set: { policy: next, updatedBy: await S.actorName(req) } }); clearPolicyCache();
  await S.audit(req, 'Leave', `Changed the leave policy: ${changed.map(p => `${cur.some(c => c.type === p.type) ? '' : 'added '}${p.type} ${p.active ? `${p.days} days credited ${p.credit.toLowerCase()}, carry ${p.carry}${p.docAfter ? `, document after ${p.docAfter} days` : ''}${p.halfDay ? '' : ', no half days'}` : 'switched off'}`).join('; ')}`.slice(0, 590), 'LEAVE-POLICY');
  ok(res, { message: 'Leave policy saved. Balances follow it straight away.', items: next });
};

/* ───────────── ledger (HR-060) ───────────── */

/**
 * GET /api/leaves/ledger?year= – your own; GET /api/leaves/ledger/:employeeId?year= – HR/Admin anyone, a manager their team.
 * Every credit and debit with the running balance per type. Brought up to date first, so it always explains the current balance.
 */
exports.ledger = async (req, res) => {
  const year = req.query.year === undefined ? +T.today().slice(0, 4) : Number(req.query.year), now = +T.today().slice(0, 4);
  if (!(Number.isInteger(year) && year >= 2020 && year <= now + 1)) return T.bad(res, [['year', `Year: 2020 to ${now + 1}`]]);
  const emp = req.params.employeeId ? await T.teamMember(req, res, req.params.employeeId, { allowSelf: true }) : await T.me(req, res); if (!emp) return;
  await require('../services/leaveLedger').sync(emp._id, year);
  const rows = await require('../models/LeaveLedger').find({ employee: emp._id, year }).sort({ date: 1, createdAt: 1, _id: 1 }).lean();
  const run = {}, r2 = n => Math.round(n * 100) / 100, items = rows.map(r => { run[r.type] = r2((run[r.type] || 0) + r.days); return { date: r.date, type: r.type, kind: r.kind, days: r.days, balance: run[r.type], text: r.text || '', postedAt: r.createdAt }; });
  const sum = (t, f) => r2(rows.filter(r => r.type === t && f(r)).reduce((a, r) => a + r.days, 0));
  // the year-end close moves what is left out of the year; it is shown apart so `balance` is the balance the Leave page shows
  const isC = r => ['Credit', 'Carried forward'].includes(r.kind), closed = t => r2(0 - sum(t, r => r.kind === 'Year-end'));
  ok(res, { employeeId: emp.employeeId, name: emp.name, year, items, totals: Object.keys(run).map(t => ({ type: t, credits: sum(t, isC), debits: r2(0 - sum(t, r => !isC(r) && r.kind !== 'Year-end')), balance: sum(t, r => r.kind !== 'Year-end'), closed: closed(t) })) });
};

/* ───────────── own request: edit, attachment ───────────── */

async function loadLeave(req, res) {
  const l = await LeaveRequest.findOne({ requestId: String(req.params.requestId || '').toUpperCase() });
  if (!l) { T.fail(res, 404, 'Leave request not found'); return {}; }
  return { l, me: await selfEmployee(req) };
}

/** PUT /api/leaves/:requestId { from, to, reason, halfDay? } – your own request while it waits for your manager */
exports.edit = (req, res) => require('../services/inTurn').inTurn('leave:' + req.user._id, () => edit(req, res));
async function edit(req, res) {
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
  if (half && ((await getPolicy()).find(p => p.type === l.type) || {}).halfDay === false) errs.push(['halfDay', `${l.type} cannot be taken as a half day`]);
  if (reason.length < 3) errs.push(['reason', 'Give a reason']);
  if (errs.length) return T.bad(res, errs);
  if (T.daysBetween(from, to) > 90) return T.bad(res, [['to', 'A request can cover at most 90 days']]); // HR-057: same as applying
  const days = await SC.leaveDays(me, l.type, from, to, half), rule = (await getPolicy()).find(p => p.type === l.type);
  if (!days) return T.bad(res, [['from', 'Those dates are all weekly offs or holidays, so no leave is needed']]);
  const lk = await require('../services/leaveLock').firstLocked(from, to, T.today());
  if (lk) return T.fail(res, 409, `${lk.why} Leave on ${lk.date} cannot be applied for any more; ask HR to record it.`);
  if (rule && rule.docAfter && days > rule.docAfter && !(l.attachment && l.attachment.storageName)) return T.bad(res, [['file', `${l.type} over ${rule.docAfter} days needs a document. Attach it first.`]]);
  if (await LeaveRequest.exists({ _id: { $ne: l._id }, employee: me._id, status: { $in: [...OPEN, 'Approved'] }, from: { $lte: to }, to: { $gte: from } })) return T.fail(res, 409, 'You already have a leave request on those dates.');
  if (l.type === 'Comp-off') {
    const free = await require('../services/compOff').freeFor(me._id, from, to, l._id);
    if (days > free) return T.fail(res, 400, `You have ${free} day(s) of comp-off that can be used on those dates.`);
  } else if (!['Loss of pay', 'Maternity leave', 'Paternity leave'].includes(l.type)) {
    const bal = (await balanceFor(await Employee.findById(me._id).select('leaveOverrides dateOfJoining'), +from.slice(0, 4))).find(x => x.type === l.type);
    const pending = (await LeaveRequest.aggregate([{ $match: { _id: { $ne: l._id }, employee: me._id, type: l.type, status: { $in: OPEN }, from: { $gte: from.slice(0, 4) + '-01-01', $lte: from.slice(0, 4) + '-12-31' } } }, { $group: { _id: null, d: { $sum: '$days' } } }]))[0];
    if (bal && days + (pending ? pending.d : 0) > bal.remaining) return T.fail(res, 400, `You have ${bal.remaining} day(s) of ${l.type} left.`);
  }
  const by = await S.actorName(req), was = `${l.from}${l.to !== l.from ? '–' + l.to : ''}`;
  const done = await LeaveRequest.findOneAndUpdate({ _id: l._id, status: 'Pending' }, { $set: { from, to, days, halfDay: half, reason }, $push: { history: { by, action: `Changed from ${was} to ${from}${to !== from ? '–' + to : ''}` } } }, { new: true });
  if (!done) return T.fail(res, 409, 'It was decided just now. Refresh to see it.');
  await S.audit(req, 'Leave', `Changed ${l.type} ${l.requestId}: ${was} → ${from}${to !== from ? '–' + to : ''}`, l.requestId);
  await inbox.toApprover(me, { icon: 'plane', text: `${by} changed their ${l.type.toLowerCase()} request to ${from}${to !== from ? ' – ' + to : ''}`, link: 'hr-leave' });
  ok(res, { message: 'Leave request updated' });
}

/**
 * Shared checks for a leave on dates (HR-057): working days, overlap, balance. Returns { days } or { status, message, field }.
 * exceptId leaves one request out (editing); comp-off and the unlimited types follow their own rules.
 */
async function balanceLeft(emp, type, from, to, exceptId) {
  if (type === 'Comp-off') return require('../services/compOff').freeFor(emp._id, from, to, exceptId);
  if (require('../config/leavePolicy').UNLIMITED.includes(type)) return null;
  const bal = (await balanceFor(await Employee.findById(emp._id).select('leaveOverrides dateOfJoining'), +from.slice(0, 4))).find(x => x.type === type);
  if (!bal) return null;
  const pm = { employee: emp._id, type, status: { $in: OPEN }, from: { $gte: from.slice(0, 4) + '-01-01', $lte: from.slice(0, 4) + '-12-31' } }; if (exceptId) pm._id = { $ne: exceptId };
  return bal.remaining - (((await LeaveRequest.aggregate([{ $match: pm }, { $group: { _id: null, d: { $sum: '$days' } } }]))[0] || {}).d || 0);
}
async function leaveCheck(emp, type, from, to, half, exceptId) {
  const days = await SC.leaveDays(emp, type, from, to, half);
  if (!days) return { status: 400, field: 'from', message: 'Those dates are all weekly offs or holidays, so no leave is needed' };
  const ov = { employee: emp._id, status: { $in: [...OPEN, 'Approved'] }, from: { $lte: to }, to: { $gte: from } }; if (exceptId) ov._id = { $ne: exceptId };
  const left = await balanceLeft(emp, type, from, to, exceptId); // shown even when the dates are taken
  if (await LeaveRequest.exists(ov)) return { status: 409, message: 'There is already a leave request on those dates.', days, remaining: left };
  if (type === 'Comp-off') {
    const free = await require('../services/compOff').freeFor(emp._id, from, to, exceptId);
    if (days > free) return { status: 400, message: `${free} day(s) of comp-off can be used on those dates.`, days, remaining: free };
    return { days, remaining: free };
  }
  if (require('../config/leavePolicy').UNLIMITED.includes(type)) return { days, remaining: null };
  const bal = (await balanceFor(await Employee.findById(emp._id).select('leaveOverrides dateOfJoining'), +from.slice(0, 4))).find(x => x.type === type);
  const pm = { employee: emp._id, type, status: { $in: OPEN }, from: { $gte: from.slice(0, 4) + '-01-01', $lte: from.slice(0, 4) + '-12-31' } }; if (exceptId) pm._id = { $ne: exceptId };
  const pending = ((await LeaveRequest.aggregate([{ $match: pm }, { $group: { _id: null, d: { $sum: '$days' } } }]))[0] || {}).d || 0;
  const remaining = bal ? bal.remaining - pending : null;
  if (bal && days > remaining) return { status: 400, message: `${remaining} day(s) of ${type} left (after requests waiting for approval). Use Loss of pay for the rest.`, days, remaining };
  return { days, remaining };
}

/**
 * GET /api/leaves/preview?type=&from=&to=&halfDay=&requestId= – HR-057: what a request would take before it is sent:
 * the working days counted (weekly offs and holidays left out, listed), the balance left, and whether it can be applied.
 */
exports.preview = async (req, res) => {
  const me = await selfEmployee(req); if (!me) return T.fail(res, 403, 'Your login is not linked to an employee record.');
  const q = req.query, type = String(q.type || ''), from = String(q.from || ''), to = String(q.to || q.from || ''), half = q.halfDay === 'true';
  if (!T.isoOk(from) || !T.isoOk(to) || to < from || T.daysBetween(from, to) > 90 || (half && from !== to)) return ok(res, { ok: false, message: 'Choose valid dates' });
  const exc = q.requestId ? await LeaveRequest.findOne({ requestId: String(q.requestId).toUpperCase(), employee: me._id }, '_id').lean() : null;
  const r = await leaveCheck(me, type, from, to, half, exc && exc._id);
  const off = []; for (const d of SC.dates(from, to)) if (!(await SC.leaveDays(me, type, d, d, false))) off.push(d);
  const lk = await require('../services/leaveLock').firstLocked(from, to, T.today());
  ok(res, { ok: !r.status && !lk, days: r.days || 0, remaining: r.remaining, notCounted: off, message: lk ? `${lk.why} Ask HR to record leave on ${lk.date}.` : r.status ? r.message : '' });
};

/**
 * POST /api/leaves/record (HR, Admin) { employeeId, type, from, to, halfDay, reason } – HR-057: HR records leave for an
 * employee, already approved (e.g. for days locked for payroll, which employees can no longer apply for). On locked days
 * the reason must explain it (10+ characters) and the leave is flagged for an arrears adjustment. Not for your own leave.
 */
exports.record = async (req, res) => {
  const b = req.body || {}, type = String(b.type || ''), from = b.from, to = b.to || b.from, half = b.halfDay === true || b.halfDay === 'true', reason = T.clean(b.reason, 1000), errs = [];
  const rule = (await getPolicy()).find(p => p.type === type);
  if (!(LeaveRequest.TYPES.includes(type) || (rule && rule.active !== false)) || type === 'Optional holiday') errs.push(['type', 'Choose a leave type']);
  if (!T.isoOk(from)) errs.push(['from', 'Start date must look like 2026-12-04']);
  if (!T.isoOk(to)) errs.push(['to', 'End date must look like 2026-12-04']);
  if (!errs.length && to < from) errs.push(['to', 'End date cannot be before the start date']);
  if (!errs.length && T.daysBetween(from, to) > 90) errs.push(['to', 'A request can cover at most 90 days']);
  if (!errs.length && from.slice(0, 4) !== to.slice(0, 4)) errs.push(['to', 'Split a request that crosses into the next year']);
  if (!errs.length && half && from !== to) errs.push(['halfDay', 'A half day must be a single date']);
  if (half && rule && rule.halfDay === false) errs.push(['halfDay', `${type} cannot be taken as a half day`]);
  if (reason.length < 3) errs.push(['reason', 'Give a reason']);
  if (errs.length) return T.bad(res, errs);
  const emp = await S.findEmployee(req, res, b.employeeId); if (!emp) return;
  const me = await selfEmployee(req);
  if (me && me._id.equals(emp._id)) return T.fail(res, 403, 'You cannot record your own leave. Apply for it, or ask another HR person.');
  const lk = await require('../services/leaveLock').firstLocked(from, to, T.today());
  if (lk && reason.length < 10) return T.bad(res, [['reason', 'Explain why leave is recorded on locked days (at least 10 characters)']]);
  const r = await require('../services/inTurn').inTurn('leave:' + (emp.user || emp._id), async () => { // same turn as the employee applying
    const c = await leaveCheck(emp, type, from, to, half); if (c.status) return c;
    const by = await S.actorName(req), requestId = 'LV' + (await Counter.next('leave', 100)), now = new Date();
    await LeaveRequest.create({ requestId, employee: emp._id, type, from, to, days: c.days, halfDay: half, reason, status: 'Approved', recordedBy: by,
      hrDecision: { by: req.user._id, byName: by, at: now, comment: 'Recorded by HR', outcome: 'Approved' }, history: [{ by, action: `Recorded by ${req.role === 'ADMIN' ? 'Admin' : 'HR'}${lk ? ' on days locked for payroll' : ''}` }],
      ...(lk ? { arrears: { open: true, at: now, by, reason, lock: lk.why } } : {}) });
    return { requestId, days: c.days };
  });
  if (r.status) return T.fail(res, r.status, r.message);
  await require('../services/leaveLedger').follow(emp._id, from.slice(0, 4));
  await S.audit(req, 'Leave', `${lk ? 'LOCKED DAYS: ' : ''}Recorded ${r.days} day(s) of ${type} for ${emp.name}, ${from} to ${to} (${reason})${lk ? ` · ${lk.why} · flagged for arrears` : ''}`, r.requestId);
  await inbox.toEmployees([emp._id], { email: 'leave_recorded', icon: 'plane', text: `HR recorded ${r.days} day(s) of ${type.toLowerCase()} for you (${from}${to !== from ? ' to ' + to : ''}): ${reason}`, link: 'hr-leave' });
  ok(res, { message: lk ? `Leave recorded for ${emp.name}. The days are locked for payroll, so it is flagged for an arrears adjustment.` : `Leave recorded for ${emp.name}.`, id: r.requestId, days: r.days, arrears: !!lk }, 201);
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
  // HR-133: the attached document (often a medical certificate) opened by anyone but the employee is logged
  if (!(me && l.employee.equals(me._id)) && storedExists(l.attachment)) { const e = await Employee.findById(l.employee, 'name').lean(); await S.audit(req, 'Leave', `Opened the document attached to leave ${l.requestId}${e ? ` (${e.name})` : ''}`, l.requestId); }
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

/**
 * POST /api/leaves/:requestId/hr-cancel (HR, Admin) { reason } – also approved leave.
 * HR-058 (decided 15 Dec 2026): approved leave on days locked for payroll (cut-off passed or payroll started, also paid
 * months) can still be cancelled, with a reason of 10+ characters; it is audited and flagged for an arrears adjustment.
 */
exports.hrCancel = async (req, res) => {
  const reason = T.clean((req.body || {}).reason, 500);
  if (reason.length < 3) return T.bad(res, [['reason', 'Give a reason']]);
  const { l, me } = await loadLeave(req, res); if (!l) return;
  if (me && l.employee.equals(me._id)) return T.fail(res, 403, 'Someone else in HR has to cancel your own leave.');
  if (![...OPEN, 'Approved'].includes(l.status)) return T.fail(res, 409, `This request is already ${l.status.toLowerCase()}.`);
  // only approved leave reaches payroll, so only its cancellation on locked days needs an arrears adjustment
  const lk = l.status === 'Approved' ? await require('../services/leaveLock').firstLocked(l.from, l.to, T.today()) : null;
  if (lk && reason.length < 10) return T.bad(res, [['reason', `${lk.why} Say why it is cancelled now (at least 10 characters); it will be flagged for an arrears adjustment.`]]);
  const by = await S.actorName(req), now = new Date();
  const done = await LeaveRequest.findOneAndUpdate({ _id: l._id, status: l.status }, { $set: { status: 'Cancelled', cancelledBy: by, cancelReason: reason, ...(lk ? { arrears: { open: true, at: now, by, reason, lock: lk.why } } : {}) }, $push: { history: { by, action: `Cancelled by HR: ${reason}${lk ? ' (days locked for payroll: arrears)' : ''}` } } }, { new: true });
  if (!done) return T.fail(res, 409, 'Someone else changed this request just now.');
  const emp = await Employee.findById(l.employee, 'name').lean();
  await S.audit(req, 'Leave', `${lk ? 'LOCKED DAYS: ' : ''}Cancelled ${emp.name}'s ${l.status.toLowerCase()} ${l.type}, ${l.from} to ${l.to}: ${reason}${lk ? ` · ${lk.why} · flagged for arrears` : ''}`, l.requestId);
  await inbox.toEmployees([l.employee], { email: 'leave_cancelled', icon: 'plane', text: `Your ${l.type.toLowerCase()} (${l.from}${l.to !== l.from ? ' to ' + l.to : ''}) was cancelled by HR: ${reason}`, link: 'hr-leave' });
  if (l.status === 'Approved') await require('../services/leaveLedger').follow(l.employee, l.from.slice(0, 4));
  ok(res, { message: lk ? 'Leave cancelled; the balance is back. The days are locked for payroll, so it is flagged for an arrears adjustment.' : 'Leave cancelled; the balance is back', arrears: !!lk });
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
  await inbox.toUsers([to.user], { email: 'delegation_request', icon: 'user-check', text: `${me.name} asked you to approve their team's requests from ${b.start} to ${b.end}`, link: 'hr-leave' });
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
  const emps = await Employee.find({ isActive: true, status: { $ne: 'Exited' } }, 'employeeId name leaveOverrides dateOfJoining').sort({ name: 1 });
  const rows = [];
  for (const e of emps) {
    const b = await balanceFor(e, year, `${year}-12-31`), earned = (b.find(x => x.type === 'Earned leave') || { remaining: 0 }).remaining;
    const carry = Math.min(earned, el.carry || 0), encash = Math.min(Math.max(earned - carry, 0), 10), lapse = Math.max(earned - carry - encash, 0);
    rows.push({ employee: e._id, employeeId: e.employeeId, name: e.name, earnedLeft: earned, carry, encash, lapse });
  }
  return rows;
}

/** GET /api/leaves/year-end?year= (HR, Admin) – what the close would do, or what it did */
exports.yearEndPreview = async (req, res) => {
  const year = Number(req.query.year) || +T.today().slice(0, 4);
  const done = await LeaveYearEnd.findOne({ year }).lean();
  const later = done ? null : await LeaveYearEnd.findOne({ year: { $gt: year } }, 'year').sort({ year: 1 }).lean();
  ok(res, { year, done: !!done, laterClosed: later ? later.year : null, ranAt: done ? done.createdAt : null, ranBy: done ? done.byName : '', rows: done ? done.rows : await yearEndRows(year), rules: 'Earned leave carries forward up to the policy limit; up to 10 more days are encashed (basic ÷ 26 a day, paid with January payroll); the rest lapses. Other leave types do not carry forward.' });
};

/** POST /api/leaves/year-end (HR, Admin) { year } – once per year */
exports.yearEndRun = async (req, res) => {
  const year = Number((req.body || {}).year);
  if (!(year >= 2020 && year <= +T.today().slice(0, 4))) return T.bad(res, [['year', 'Choose this year or an earlier one']]);
  // HR-062 (decided 15 Dec 2026): only once the year is over, so leave approved, cancelled or recorded in late December is in it
  if (year === +T.today().slice(0, 4)) return T.fail(res, 409, `The ${year} leave year can be closed from 1 January ${year + 1}, when its leave is final. The preview shows it as it stands today.`);
  if (await LeaveYearEnd.exists({ year })) return T.fail(res, 409, `The ${year} leave year is already closed.`);
  // decided 15 Dec 2026: years are closed in order; closing an earlier year after a later one would carry days into a year
  // whose close is already fixed, leaving those days neither carried, encashed nor lapsed
  const later = await LeaveYearEnd.findOne({ year: { $gt: year } }, 'year').sort({ year: 1 }).lean();
  if (later) return T.fail(res, 409, `The ${later.year} leave year is already closed, so ${year} can no longer be closed: closing it now would change ${later.year}'s opening balances after its close.`);
  const rows = await yearEndRows(year), by = await S.actorName(req);
  try { await LeaveYearEnd.create({ year, rows, by: req.user._id, byName: by }); }
  catch (e) { if (e.code === 11000) return T.fail(res, 409, `The ${year} leave year is already closed.`); throw e; }
  const enc = rows.reduce((a, r) => a + r.encash, 0), car = rows.reduce((a, r) => a + r.carry, 0);
  await S.audit(req, 'Leave', `Closed the ${year} leave year: ${car} days carried forward, ${enc} days to encash in January ${year + 1} payroll`, `YE-${year}`);
  await inbox.toEmployees(rows.map(r => r.employee), { icon: 'calendar-check', text: `${year} leave year closed. Your ${year + 1} balances include earned leave carried forward.`, link: 'hr-leave' });
  ok(res, { message: `${year} closed: ${car} days carried forward, ${enc} days encashed in January ${year + 1} payroll` });
};
