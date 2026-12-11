/**
 * Reimbursements (expense claims).
 *
 *   Everyone with an employee record   submit a claim with its bill, see their own claims, withdraw one still waiting
 *   MANAGER    first approval for people in their reporting tree (never their own claim)
 *   HR, ADMIN  first approval for anyone, Finance approval, pay with salary, see every claim (never approve their own)
 *
 * The caller's role and employee record come from the session (req.role, req.user), never from the request.
 */
const crypto = require('crypto');
const Reimbursement = require('../models/Reimbursement');
const Employee = require('../models/Employee');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const inbox = require('../services/inbox');
const { isHR, selfEmployee, reportsUnder } = require('../services/employeeAccess');
const { saveUpload, sendStored, detectType } = require('../services/fileStore');
const { LIMITS, MAX_AGE_DAYS } = require('../config/claims');
const { approverOf } = require('../services/approver');
const PayrollRun = require('../models/PayrollRun');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const inr = n => '₹' + Number(n).toLocaleString('en-IN');
const OPEN = ['Manager approval', 'Finance approval'];

/** Who the caller is, once per request: own employee record and (for a manager) their reporting tree. */
async function ctx(req) {
  if (req._claimCtx) return req._claimCtx;
  const me = await selfEmployee(req);
  const tree = me && req.role === 'MANAGER' ? [...await reportsUnder(me._id), ...await require('../services/delegation').delegatedTree(me._id, T.today())] : [];
  req._claimCtx = { me, tree, hr: isHR(req) };
  return req._claimCtx;
}
const own = (c, x) => x.me && c.employee.equals(x.me._id);
const inTree = (c, x) => x.tree.some(id => id.equals(c.employee));
const canView = (c, x) => x.hr || own(c, x) || inTree(c, x);
const canManagerStep = (c, x) => c.status === 'Manager approval' && !own(c, x) && (x.hr || inTree(c, x));
const canFinanceStep = (c, x) => c.status === 'Finance approval' && !own(c, x) && x.hr;

const dayLabel = d => new Date(d).toLocaleDateString('en-CA');
function out(c, x, dir) {
  const p = dir ? T.person(dir.get(String(c.employee))) : {};
  return {
    id: c.claimId, ...p, category: c.category, date: c.expenseDate, amount: c.amount, description: c.description,
    bill: c.receipt && c.receipt.originalName || '', status: c.status, rejectReason: c.rejectReason || '',
    payrollMonth: c.payment && c.payment.payrollMonth || '', submittedAt: c.createdAt,
    history: (c.history || []).map(h => `${dayLabel(h.at)} · ${h.action}${h.by ? ' by ' + h.by : ''}`),
    canApprove: canManagerStep(c, x) || canFinanceStep(c, x), canPay: x.hr && c.status === 'Approved',
    canWithdraw: own(c, x) && OPEN.includes(c.status),
  };
}

/* ───────────── policy and lists ───────────── */

/** GET /api/claims/policy – categories, limits, how far back a claim may go */
exports.policy = async (req, res) => ok(res, { limits: LIMITS, maxAgeDays: MAX_AGE_DAYS });

/** GET /api/claims?view=mine|approve|all&status=&category=&q=&sort=date|amount&page=&limit= */
exports.list = async (req, res) => {
  const x = await ctx(req), q = req.query, view = ['mine', 'approve', 'all'].includes(q.view) ? q.view : 'mine';
  let f;
  if (view === 'mine') {
    if (!x.me) return ok(res, { items: [], pagination: T.pageMeta(T.page(q), 0) });
    f = { employee: x.me._id };
  } else if (view === 'approve') {
    // waiting for this person: the first step for their team (HR/Admin: anyone), the Finance step for HR/Admin; never their own
    const or = [];
    if (x.hr) or.push({ status: { $in: OPEN } });
    else if (x.tree.length) or.push({ status: 'Manager approval', employee: { $in: x.tree } });
    if (!or.length) return ok(res, { items: [], pagination: T.pageMeta(T.page(q), 0) });
    f = { $or: or };
    if (x.me) f.employee = { $ne: x.me._id };
  } else {
    // all claims this person may see: everyone for HR/Admin, the reporting tree (and own) for a manager
    if (x.hr) f = {};
    else if (req.role === 'MANAGER') f = { employee: { $in: [...x.tree, ...(x.me ? [x.me._id] : [])] } };
    else return T.fail(res, 403, 'Only HR, Admin and managers can see other people\'s claims.');
  }
  if (q.status) f.status = T.clean(q.status, 30);
  if (q.category && LIMITS[q.category] !== undefined) f.category = q.category;
  if (q.q) {
    const rx = new RegExp(T.esc(T.clean(q.q, 60)), 'i');
    const people = await Employee.find({ $or: [{ name: rx }, { employeeId: rx }] }, '_id').lean();
    f.$and = [{ $or: [{ claimId: rx }, { description: rx }, { category: rx }, { 'receipt.originalName': rx }, { employee: { $in: people.map(p => p._id) } }] }];
  }
  const pg = T.page(q), sort = q.sort === 'amount' ? { amount: -1, createdAt: -1 } : { expenseDate: -1, createdAt: -1 };
  const [total, rows] = await Promise.all([Reimbursement.countDocuments(f), Reimbursement.find(f).sort(sort).skip(pg.skip).limit(pg.limit).lean()]);
  const dir = await T.directory(rows.map(r => r.employee));
  ok(res, { view, items: rows.map(r => out(r, x, dir)), pagination: T.pageMeta(pg, total) });
};

async function loadClaim(req, res) {
  const c = await Reimbursement.findOne({ claimId: String(req.params.claimId || '').toUpperCase() });
  if (!c) { T.fail(res, 404, 'Claim not found'); return {}; }
  const x = await ctx(req);
  // someone who may not see the claim gets the same answer as for a claim that does not exist
  if (!canView(c, x)) { T.fail(res, 404, 'Claim not found'); return {}; }
  return { c, x };
}

/** GET /api/claims/:claimId – details and history */
exports.getOne = async (req, res) => {
  const { c, x } = await loadClaim(req, res); if (!c) return;
  ok(res, { item: out(c, x, await T.directory([c.employee])) });
};

/** GET /api/claims/:claimId/receipt – the bill, for whoever may see the claim */
exports.receipt = async (req, res) => {
  const { c } = await loadClaim(req, res); if (!c) return;
  if (!c.receipt || !c.receipt.storageName) return T.fail(res, 404, 'This claim has no bill attached.');
  return sendStored(res, c.receipt, c.receipt.originalName || `${c.claimId}-bill`);
};

/* ───────────── submit and withdraw ───────────── */

/** POST /api/claims (multipart) { category, date, amount, description } + file (the bill) */
exports.create = async (req, res) => {
  const me = await T.me(req, res); if (!me) return;
  const b = req.body || {}, errs = [], today = T.today();
  const category = b.category, amount = Math.round(Number(b.amount) * 100) / 100, description = T.clean(b.description, 300);
  if (LIMITS[category] === undefined) errs.push(['category', 'Choose a category']);
  if (!T.isoOk(b.date)) errs.push(['date', 'Expense date must look like 2026-12-04']);
  else if (b.date > today) errs.push(['date', 'The expense date cannot be in the future']);
  else if (T.daysBetween(b.date, today) > MAX_AGE_DAYS) errs.push(['date', `Claims must be made within ${MAX_AGE_DAYS} days of the expense`]);
  if (!(amount >= 1)) errs.push(['amount', 'Enter the amount in rupees']);
  else if (LIMITS[category] !== undefined && amount > LIMITS[category]) errs.push(['amount', `Above the ${inr(LIMITS[category])} limit for ${category}. Raise a helpdesk request instead.`]);
  if (description.length < 3) errs.push(['description', 'Say what the expense was for']);
  if (!req.file) errs.push(['file', 'Attach the bill or receipt']);
  else if (!detectType(req.file)) errs.push(['file', 'The bill must be a PDF, JPG or PNG file']);
  if (errs.length) return T.bad(res, errs);
  // the same bill twice: refused before anything is stored
  const sha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
  const dup = await Reimbursement.findOne({ employee: me._id, 'receipt.sha256': sha256, status: { $in: [...OPEN, 'Approved', 'Paid'] } }, 'claimId').lean();
  if (dup) return T.fail(res, 409, `This bill is already on claim ${dup.claimId}.`);
  const receipt = saveUpload(req.file);
  const by = await S.actorName(req), claimId = 'EXP-' + (await Counter.next('claim', 100));
  // the first step goes to the nearest manager up the line whose login can approve; without one, straight to Finance
  const status = (await approverOf(me)) ? 'Manager approval' : 'Finance approval';
  try {
    await Reimbursement.create({ claimId, employee: me._id, category, expenseDate: b.date, amount, description, receipt, status, history: [{ by, action: 'Submitted' }] });
  } catch (e) { if (e.code === 11000) return T.fail(res, 409, 'This bill is already on another claim.'); throw e; }
  await S.audit(req, 'Reimbursements', `Submitted ${claimId} for ${inr(amount)} (${category})`, claimId);
  if (status === 'Manager approval') await inbox.toApprover(me, { icon: 'hand-coins', text: `${by} submitted ${claimId} for ${inr(amount)} (${category})`, link: 'hr-claims' });
  else await inbox.toRoles(['HR', 'ADMIN'], { icon: 'hand-coins', text: `${claimId} from ${by} (${inr(amount)}) is waiting for Finance approval`, link: 'hr-claims' }, { except: req.user._id });
  ok(res, { message: `${claimId} submitted. ${status === 'Manager approval' ? 'It goes to your reporting manager first.' : 'You have no reporting manager, so it goes to Finance.'}`, id: claimId }, 201);
};

/** POST /api/claims/:claimId/withdraw – the employee, while it is still waiting for approval */
exports.withdraw = async (req, res) => {
  const { c, x } = await loadClaim(req, res); if (!c) return;
  if (!own(c, x)) return T.fail(res, 403, 'You can only withdraw your own claims.');
  const by = await S.actorName(req);
  const done = await Reimbursement.findOneAndUpdate({ _id: c._id, status: { $in: OPEN } }, { $set: { status: 'Withdrawn' }, $push: { history: { by, action: 'Withdrawn' } } }, { new: true });
  if (!done) return T.fail(res, 409, `A claim that is ${c.status.toLowerCase()} cannot be withdrawn.`);
  await S.audit(req, 'Reimbursements', `Withdrew ${c.claimId}`, c.claimId);
  ok(res, { message: `${c.claimId} withdrawn` });
};

/* ───────────── approve, reject, pay ───────────── */

/** POST /api/claims/:claimId/approve { comment? } – the step that is waiting for this person */
exports.approve = async (req, res) => {
  const { c, x } = await loadClaim(req, res); if (!c) return;
  if (own(c, x)) return T.fail(res, 403, 'You cannot approve your own claim.');
  const by = await S.actorName(req), comment = T.clean((req.body || {}).comment, 500), d = { by: req.user._id, byName: by, role: req.role, at: new Date(), outcome: 'Approved', comment };
  let set, action, next;
  if (canManagerStep(c, x)) {
    // HR or Admin approving the first step is also Finance: the claim is fully approved
    if (x.hr) { set = { status: 'Approved', managerDecision: d, financeDecision: d }; action = 'Approved (manager and Finance step)'; next = 'Approved'; }
    else { set = { status: 'Finance approval', managerDecision: d }; action = 'Approved by manager'; next = 'Finance approval'; }
  } else if (canFinanceStep(c, x)) { set = { status: 'Approved', financeDecision: d }; action = 'Approved by Finance'; next = 'Approved'; }
  else return T.fail(res, c.status === 'Finance approval' || c.status === 'Manager approval' ? 403 : 409, OPEN.includes(c.status) ? 'This claim is not waiting for you.' : `This claim is already ${c.status.toLowerCase()}.`);
  const done = await Reimbursement.findOneAndUpdate({ _id: c._id, status: c.status }, { $set: set, $push: { history: { by, action } } }, { new: true });
  if (!done) return T.fail(res, 409, 'Someone else decided this claim just now. Refresh to see it.');
  await S.audit(req, 'Reimbursements', `${c.claimId} (${inr(c.amount)}): ${c.status} → ${next}`, c.claimId);
  await inbox.toEmployees([c.employee], { icon: 'hand-coins', text: `${c.claimId} (${inr(c.amount)}): ${next === 'Approved' ? 'approved; paid with your next salary' : 'approved by your manager, now with Finance'}`, link: 'hr-claims' });
  if (next === 'Finance approval') await inbox.toRoles(['HR', 'ADMIN'], { icon: 'hand-coins', text: `${c.claimId} (${inr(c.amount)}) is waiting for Finance approval`, link: 'hr-claims' }, { except: req.user._id });
  ok(res, { message: `${c.claimId}: ${next === 'Approved' ? 'approved; it is paid with the next salary' : 'approved, now with Finance'}` });
};

/** POST /api/claims/:claimId/reject { reason } */
exports.reject = async (req, res) => {
  const reason = T.clean((req.body || {}).reason, 500);
  if (reason.length < 3) return T.bad(res, [['reason', 'Give a reason']]);
  const { c, x } = await loadClaim(req, res); if (!c) return;
  if (own(c, x)) return T.fail(res, 403, 'You cannot decide your own claim.');
  const step = canManagerStep(c, x) ? 'managerDecision' : canFinanceStep(c, x) ? 'financeDecision' : null;
  if (!step) return T.fail(res, OPEN.includes(c.status) ? 403 : 409, OPEN.includes(c.status) ? 'This claim is not waiting for you.' : `This claim is already ${c.status.toLowerCase()}.`);
  const by = await S.actorName(req);
  const done = await Reimbursement.findOneAndUpdate({ _id: c._id, status: c.status }, { $set: { status: 'Rejected', rejectReason: reason, [step]: { by: req.user._id, byName: by, role: req.role, at: new Date(), outcome: 'Rejected', comment: reason } }, $push: { history: { by, action: 'Rejected: ' + reason } } }, { new: true });
  if (!done) return T.fail(res, 409, 'Someone else decided this claim just now. Refresh to see it.');
  await S.audit(req, 'Reimbursements', `Rejected ${c.claimId} (${inr(c.amount)}): ${reason}`, c.claimId);
  await inbox.toEmployees([c.employee], { icon: 'hand-coins', text: `${c.claimId} was rejected: ${reason}`, link: 'hr-claims' });
  ok(res, { message: `${c.claimId} rejected` });
};

/** POST /api/claims/:claimId/pay (HR, Admin) { month? } – adds an approved claim to a month's salary (default: this month) */
exports.pay = async (req, res) => {
  const { c, x } = await loadClaim(req, res); if (!c) return;
  if (!x.hr) return T.fail(res, 403, 'Only HR or Admin can pay claims.');
  const cur = T.today().slice(0, 7), month = (req.body || {}).month || cur;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month < cur) return T.bad(res, [['month', 'Choose this month or a later one, like ' + cur]]);
  // a frozen payroll (HR review done) would never pick the claim up
  const run = await PayrollRun.findOne({ month }, 'step').lean();
  if (run && run.step >= 3) return T.fail(res, 409, `The ${month} payroll is already frozen. Choose the next month.`);
  const by = await S.actorName(req);
  const done = await Reimbursement.findOneAndUpdate({ _id: c._id, status: 'Approved' }, { $set: { status: 'Paid', payment: { method: 'With salary', payrollMonth: month, by: req.user._id, byName: by, at: new Date() } }, $push: { history: { by, action: `Added to the ${month} salary` } } }, { new: true });
  if (!done) return T.fail(res, 409, c.status === 'Paid' ? `${c.claimId} is already paid.` : 'Only an approved claim can be paid.');
  await S.audit(req, 'Reimbursements', `${c.claimId} (${inr(c.amount)}) added to the ${month} salary`, c.claimId);
  await inbox.toEmployees([c.employee], { icon: 'banknote', text: `${c.claimId} (${inr(c.amount)}) will be paid with the ${month} salary`, link: 'hr-claims' });
  ok(res, { message: `${c.claimId} added to the ${month} salary` });
};
