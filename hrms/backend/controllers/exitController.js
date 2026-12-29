const EmployeeExit = require('../models/EmployeeExit');
const Employee = require('../models/Employee');
const User = require('../models/User');
const Counter = require('../models/Counter');
const { selfEmployee, accessLevel } = require('../services/employeeAccess');
const S = require('../services/employeeService');
const F = require('../services/employeeFields');
const { revokeAllForUser } = require('../services/session');
const { exitRow } = require('./employeeController');
const FNF = require('../services/fnf');
const XD = require('../services/exitDocs');
const LT = require('../services/letterTemplate');
const Loan = require('../models/Loan');
const Reimbursement = require('../models/Reimbursement');
const Asset = require('../models/Asset');
const AssetHistory = require('../models/AssetHistory');

const TYPES = ['Resignation', 'Termination', 'Retirement', 'End of contract', 'Absconding'];
const CHECKLIST = ['Handover and knowledge transfer', 'Company assets returned', 'Reimbursements and advances cleared', 'Email, HRMS and CRM access revoked', 'Exit interview', 'Full and final settlement'];
const ACTIVE = ['Pending approval', 'Serving notice'];
// items that may stay open (an absconding employee, for one, never sits an exit interview)
const OPTIONAL = ['Exit interview'];
/** Required checklist items still open, leaving out the ones named in `skip`. */
const openItems = (x, skip = []) => (x.checklist || []).filter(c => !c.done && !OPTIONAL.includes(c.t) && !skip.some(r => r.test(c.t))).map(c => c.t);
const stamp = () => { const d = new Date(); return `${d.getDate()} ${F.MON[d.getMonth()]}`; };

/**
 * Finishes an exit: status Exited, login disabled and signed out everywhere.
 * Attendance, leave, payroll, documents and history are kept untouched.
 */
async function finish(req, x, emp) {
  x.status = 'Completed';
  x.completedAt = new Date();
  emp.status = 'Exited';
  emp.exitedAt = new Date();
  emp.updatedBy = req.user._id;
  await emp.save();
  if (emp.user) {
    await User.updateOne({ _id: emp.user }, { $set: { isActive: false } });
    await revokeAllForUser(emp.user, 'employee exited');
    x.loginDisabled = true;
  }
}

/** POST /api/employees/:id/exit  { type, res, lwd, rehire, reason } (HR, Admin) */
exports.create = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id);
  if (!emp) return;
  const me = await selfEmployee(req);
  if (me && me._id.equals(emp._id)) return res.status(403).json({ success: false, message: 'Your own exit is processed by someone else in HR.' });
  if (req.role === 'HR' && emp.user && (await User.exists({ _id: emp.user, role: 'ADMIN' }))) return res.status(403).json({ success: false, message: 'Only an Admin can process the exit of an administrator.' });
  if (emp.status === 'Exited') return res.status(409).json({ success: false, message: `${emp.name} has already exited` });
  if (await EmployeeExit.exists({ employee: emp._id, status: { $in: ACTIVE } })) return res.status(409).json({ success: false, message: `${emp.name} already has an exit in progress` });
  const b = req.body || {}, errors = [];
  if (!TYPES.includes(b.type)) errors.push(['type', 'Choose the exit type']);
  if (!F.validDate(String(b.res || ''))) errors.push(['res', 'Resignation date must be a date']);
  if (!F.validDate(String(b.lwd || ''))) errors.push(['lwd', 'Last working day must be a date']);
  if (!errors.length && b.lwd < b.res) errors.push(['lwd', 'Last working day must be on or after the resignation date']);
  if (!['Yes', 'No'].includes(b.rehire)) errors.push(['rehire', 'Choose whether they can be rehired']);
  const reason = F.clean(b.reason, 1000, true);
  if (!reason) errors.push(['reason', 'Give the reason for leaving']);
  if (errors.length) return S.sendErrors(res, errors);

  const done = b.lwd <= S.localToday();
  const by = await S.actorName(req);
  const x = new EmployeeExit({
    exitId: 'EX' + (await Counter.next('exit', 1)), employee: emp._id, type: b.type, resignationDate: b.res, lastWorkingDay: b.lwd, reason, rehire: b.rehire,
    // HR-087: a back-dated exit has its checklist ticked, except the settlement, which is ticked only when it is paid
    status: 'Serving notice', checklist: CHECKLIST.map(t => ({ t, done: done && !/Full and final/.test(t) })), hist: [`${stamp()} · Exit form saved by ${by} (rehire: ${b.rehire})`], createdBy: req.user._id,
  });
  emp.rehireEligible = b.rehire;
  if (done) await finish(req, x, emp); else await emp.save();
  await x.save();
  await S.addHistory(req, emp, 'Exit', `${b.type}: resigned ${b.res}, last day ${b.lwd}. Rehire: ${b.rehire}. ${reason}`, b.res);
  await S.audit(req, 'Exit', `${b.type} for ${emp.name}, last day ${b.lwd}, rehire ${b.rehire}${done ? '; login disabled' : ''}`, x.exitId);
  await tellExit(emp, done ? `${emp.name}'s exit (${b.type.toLowerCase()}) is recorded; last working day ${b.lwd}` : `${emp.name}'s exit (${b.type.toLowerCase()}) has started; last working day ${b.lwd}`, done ? null : `HR started your exit (${b.type.toLowerCase()}); your last working day is ${b.lwd}`);
  return res.status(201).json({ success: true, message: done ? `${emp.name} marked as exited` : `Exit started; ${emp.name} serves notice until ${b.lwd}`, exit: exitRow(x, emp) });
};

async function loadExit(req, res) {
  if (!/^EX\d{1,9}$/.test(String(req.params.exitId || ''))) { res.status(400).json({ success: false, message: 'Exit ID must look like EX2' }); return {}; }
  const x = await EmployeeExit.findOne({ exitId: req.params.exitId });
  if (!x) { res.status(404).json({ success: false, message: 'Exit not found' }); return {}; }
  const emp = await Employee.findById(x.employee);
  if (!emp) { res.status(404).json({ success: false, message: 'Employee not found' }); return {}; }
  return { x, emp };
}

/** GET /api/exits/:exitId — HR/Admin, the person, or their manager */
exports.getOne = async (req, res) => {
  const { x, emp } = await loadExit(req, res);
  if (!x) return;
  if ((await accessLevel(req, emp)) === 'public') return res.status(403).json({ success: false, message: 'You do not have permission to do this.' });
  return res.json({ success: true, exit: exitRow(x, emp) });
};

/**
 * HR-043: GET /api/exits/:exitId/letter/:kind (relieving | experience) – the letter as a PDF, made on the server.
 * HR and Admin, or the person who left; only once the exit is completed. The company's name and address come from
 * Settings › Payroll › Company; the letter says the settlement is paid only when it is. Every download is logged.
 */
exports.letter = async (req, res) => {
  const kind = String(req.params.kind || '');
  if (!['relieving', 'experience'].includes(kind)) return res.status(400).json({ success: false, message: 'Letter must be relieving or experience' });
  const { x, emp } = await loadExit(req, res);
  if (!x) return;
  const lv = await accessLevel(req, emp);
  if (lv !== 'hr' && lv !== 'self') return res.status(403).json({ success: false, message: 'Only HR, Admin or the person who left can download this letter.' });
  if (x.status !== 'Completed') return res.status(409).json({ success: false, message: 'The letter is available once the exit is completed.' });
  const settings = await require('../services/payrollCalc').getSettings(), company = XD.companyOf(settings);
  if (!company.name) return res.status(409).json({ success: false, message: 'Add the company name in Settings › Payroll before issuing letters.' });
  // the wording is the saved template (Employees › Documents › Templates); the values are the saved records
  const today = S.localToday(), title = kind === 'experience' ? 'Experience-letter' : 'Relieving-letter', ref = `${x.exitId}/${kind === 'experience' ? 'EXP' : 'REL'}`;
  const pdf = await require('../services/letterPdf').letterPdf({
    kind, template: await LT.getTemplate(kind), data: XD.dataFor({ x, emp, company, issued: today, ref }), company, logo: XD.logoOf(settings), ref, issued: today,
  });
  await S.audit(req, 'Exit', `Downloaded the ${kind === 'experience' ? 'experience letter' : 'relieving letter'} of ${emp.name}`, x.exitId);
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${title}-${emp.employeeId}.pdf"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }).send(pdf);
};

/** PATCH /api/exits/:exitId/checklist/:index  { done } (HR, Admin) */
exports.checklist = async (req, res) => {
  const { x, emp } = await loadExit(req, res);
  if (!x) return;
  if (!ACTIVE.includes(x.status)) return res.status(409).json({ success: false, message: 'This exit is closed' });
  const i = Number(req.params.index);
  if (!Number.isInteger(i) || i < 0 || i >= x.checklist.length) return res.status(404).json({ success: false, message: 'Checklist item not found' });
  if (typeof (req.body || {}).done !== 'boolean') return S.sendErrors(res, [['done', 'done must be true or false']]);
  // HR-043: nobody ticks their own exit checklist
  const self = await selfEmployee(req);
  if (self && self._id.equals(emp._id)) return res.status(403).json({ success: false, message: 'Your own exit is processed by someone else in HR.' });
  // HR-043: the settlement item follows the settlement itself (ticked when Admin marks it paid), so an exit cannot be completed
  // with the settlement unpaid by ticking the box
  if (/Full and final/.test(x.checklist[i].t)) return res.status(409).json({ success: false, message: 'This item is ticked when the settlement is marked paid (Settlement › Paid, by Admin).' });
  if (req.body.done === true && /assets returned/i.test(x.checklist[i].t)) {
    const held = await require('../models/Asset').find({ holder: emp._id, status: 'Assigned' }, 'tag model').lean();
    if (held.length) return res.status(409).json({ success: false, message: `${emp.name} still holds ${held.map(a => `${a.tag} (${a.model})`).join(', ')}. Record the return in Assets first.`, assets: held.map(a => a.tag) });
  }
  x.checklist[i].done = req.body.done;
  x.markModified('checklist');
  x.hist.push(`${stamp()} · ${req.body.done ? 'Done' : 'Reopened'}: ${x.checklist[i].t}`);
  await x.save();
  await S.audit(req, 'Exit', `${emp.name}: ${req.body.done ? 'done' : 'reopened'} “${x.checklist[i].t}”`, x.exitId);
  return res.json({ success: true, message: 'Checklist updated', exit: exitRow(x, emp) });
};

/** POST /api/exits/:exitId/:action  approve | reject | withdraw | complete (HR, Admin) */
/** HR-042: tells the reporting manager (and, when `toEmployee` is given, the person) about an exit. */
async function tellExit(emp, toManager, toEmployee) {
  if (emp.reportingManager) await inbox.toEmployees([emp.reportingManager], { icon: 'door-open', text: toManager, link: 'hr-employees?tab=resigned' });
  if (toEmployee) await inbox.toEmployees([emp._id], { email: 'exit_update', icon: 'door-open', text: toEmployee, link: 'hr-exit' });
}

exports.action = async (req, res) => {
  const { x, emp } = await loadExit(req, res);
  if (!x) return;
  const act = req.params.action, by = await S.actorName(req);
  if (!['approve', 'reject', 'withdraw', 'complete'].includes(act)) return res.status(404).json({ success: false, message: 'Unknown action' });
  // HR-042: nobody decides their own exit (the page hid the buttons; the server now refuses as well)
  const self = await selfEmployee(req);
  if (self && self._id.equals(emp._id)) return res.status(403).json({ success: false, message: 'Your own exit is processed by someone else in HR.' });
  if (!ACTIVE.includes(x.status)) return res.status(409).json({ success: false, message: `This exit is already ${x.status.toLowerCase()}` });
  if (act === 'approve') {
    if (x.status !== 'Pending approval') return res.status(409).json({ success: false, message: 'Already approved' });
    // HR-042: a resignation gets its rehire flag when HR approves it (an exit HR starts has it from the form)
    const rehire = (req.body || {}).rehire;
    if (!x.rehire && !['Yes', 'No'].includes(rehire)) return S.sendErrors(res, [['rehire', 'Choose whether they can be rehired']]);
    if (['Yes', 'No'].includes(rehire)) { x.rehire = rehire; emp.rehireEligible = rehire; await emp.save(); }
    x.status = 'Serving notice'; x.hist.push(`${stamp()} · Approved by ${by} (rehire: ${x.rehire})`);
  }
  else if (act === 'reject') { x.status = 'Rejected'; x.hist.push(`${stamp()} · Rejected by ${by}`); }
  else if (act === 'withdraw') { x.status = 'Withdrawn'; x.hist.push(`${stamp()} · Withdrawn by ${by}`); }
  else {
    if (req.role === 'HR' && emp.user && (await User.exists({ _id: emp.user, role: 'ADMIN' }))) return res.status(403).json({ success: false, message: 'Only an Admin can complete the exit of an administrator.' });
    if (x.status !== 'Serving notice') return res.status(409).json({ success: false, message: 'Approve the exit before completing it.' });
    const open = openItems(x);
    if (open.length) return res.status(409).json({ success: false, message: `Close the checklist first. Still open: ${open.join(', ')}.`, open });
    await finish(req, x, emp);
    x.hist.push(`${stamp()} · Exit completed by ${by}${x.loginDisabled ? '; login disabled' : ''}`);
    await S.addHistory(req, emp, 'Exit', `Exit completed. Last working day ${x.lastWorkingDay}.`, S.localToday());
  }
  await x.save();
  await S.audit(req, 'Exit', `${emp.name}: ${x.status.toLowerCase()}${act === 'approve' ? ` (rehire ${x.rehire})` : ''}`, x.exitId);
  const msg = { approve: [`${emp.name}'s resignation is approved; last working day ${x.lastWorkingDay}`, `Your resignation is approved. Your last working day is ${x.lastWorkingDay}.`],
    reject: [`${emp.name}'s resignation was not approved`, 'Your resignation was not approved. Talk to HR.'], withdraw: [`${emp.name}'s exit was withdrawn`, 'Your exit was withdrawn by HR.'] }[act];
  if (msg) await tellExit(emp, ...msg);
  return res.json({ success: true, message: `${emp.name}: ${x.status.toLowerCase()}`, exit: exitRow(x, emp) });
};

/**
 * PUT /api/exits/:exitId/lwd { lwd, reason } (HR, Admin) – change the last working day of an open exit (extension or earlier
 * release). If the scheduler already disabled the login and the new day is today or later, the login is switched back on.
 */
exports.changeLwd = async (req, res) => {
  const { x, emp } = await loadExit(req, res); if (!x) return;
  const self = await selfEmployee(req);
  if (self && self._id.equals(emp._id)) return res.status(403).json({ success: false, message: 'Someone else in HR has to change your own last working day.' });
  if (req.role === 'HR' && emp.user && (await User.exists({ _id: emp.user, role: 'ADMIN' }))) return res.status(403).json({ success: false, message: 'Only an Admin can change the exit of an administrator.' });
  if (!ACTIVE.includes(x.status)) return res.status(409).json({ success: false, message: `This exit is already ${x.status.toLowerCase()}` });
  const b = req.body || {}, lwd = String(b.lwd || ''), reason = F.clean(b.reason, 300), errors = [];
  if (!F.validDate(lwd)) errors.push(['lwd', 'Last working day must be a date']);
  else if (lwd < x.resignationDate) errors.push(['lwd', 'Last working day must be on or after the resignation date']);
  else if (lwd === x.lastWorkingDay) errors.push(['lwd', 'That is already the last working day']);
  if (reason.length < 3) errors.push(['reason', 'Give the reason for the change']);
  if (errors.length) return S.sendErrors(res, errors);
  const by = await S.actorName(req), was = x.lastWorkingDay;
  x.lastWorkingDay = lwd;
  let restored = false;
  if (x.loginDisabled && lwd >= S.localToday() && emp.status !== 'Exited') {
    // the new day has not ended yet: the scheduler checks this exit again after it
    if (emp.user && emp.isActive !== false) { await User.updateOne({ _id: emp.user }, { $set: { isActive: true } }); restored = true; }
    x.loginDisabled = false;
  }
  x.hist.push(`${stamp()} · Last working day changed ${was} → ${lwd} by ${by}: ${reason}${restored ? '; login enabled again' : ''}`);
  await x.save();
  await S.addHistory(req, emp, 'Exit', `Last working day changed from ${was} to ${lwd}. ${reason}`, S.localToday());
  await S.audit(req, 'Exit', `${emp.name}: last working day ${was} → ${lwd}${restored ? ' (login enabled again)' : ''}`, x.exitId);
  await inbox.toEmployees([emp._id], { email: 'lwd_changed', icon: 'door-open', text: `Your last working day is now ${lwd}`, link: 'hr-exit' });
  return res.json({ success: true, message: `Last working day is now ${lwd}${restored ? '. Login enabled again.' : ''}`, exit: exitRow(x, emp) });
};

/* ───────────── self-service resignation and full & final ───────────── */
const T = require('../services/teamScope');
const inbox = require('../services/inbox');

/** POST /api/exits/resign { lwd, reason, details? } – your own resignation; HR approves it (status Pending approval) */
exports.resign = async (req, res) => {
  const me = await selfEmployee(req);
  if (!me) return res.status(403).json({ success: false, message: 'Your login is not linked to an employee record.' });
  const b = req.body || {}, errs = [], today = S.localToday();
  if (!T.isoOk(b.lwd) || b.lwd <= today) errs.push(['lwd', 'Pick a last working day after today']);
  const reason = F.clean(b.reason, 120), details = F.clean(b.details, 800);
  if (reason.length < 3) errs.push(['reason', 'Choose the main reason']);
  if (errs.length) return S.sendErrors(res, errs);
  if (me.status === 'Exited') return res.status(409).json({ success: false, message: 'You have already left.' });
  if (await EmployeeExit.exists({ employee: me._id, status: { $in: ACTIVE } })) return res.status(409).json({ success: false, message: 'You already have a resignation or exit in progress.' });
  const notice = me.status === 'Probation' ? 15 : (me.noticeDays || 30), short = T.daysBetween(today, b.lwd) < notice;
  const exitId = 'EX' + (await Counter.next('exit', 1)), by = await S.actorName(req);
  const x = await EmployeeExit.create({ exitId, employee: me._id, type: 'Resignation', resignationDate: today, lastWorkingDay: b.lwd, reason: reason + (details ? ': ' + details : ''), status: 'Pending approval',
    checklist: CHECKLIST.map(t => ({ t, done: false })), hist: [`${stamp()} · Resignation submitted by ${by}, last day ${b.lwd}${short ? ` (shorter than the ${notice}-day notice)` : ''}`], createdBy: req.user._id });
  await S.audit(req, 'Exit', `Resignation submitted, last day ${b.lwd}`, exitId);
  await inbox.toRoles(['HR'], { email: 'resignation', icon: 'door-open', text: `${me.name} resigned; proposed last day ${b.lwd}`, link: 'hr-exit' });
  if (me.reportingManager) await inbox.toEmployees([me.reportingManager], { email: 'resignation', icon: 'door-open', text: `${me.name} resigned; proposed last day ${b.lwd}`, link: 'hr-exit' });
  return res.status(201).json({ success: true, message: `Resignation sent to HR${me.reportingManager ? ' and your manager' : ''}${short ? `. Your notice period is ${notice} days; an earlier last day needs approval.` : ''}`, exit: exitRow(x, me) });
};

/** POST /api/exits/:exitId/withdraw-mine – your own resignation, while it waits for approval */
exports.withdrawMine = async (req, res) => {
  const { x, emp } = await loadExit(req, res); if (!x) return;
  const me = await selfEmployee(req);
  if (!me || !me._id.equals(emp._id)) return res.status(403).json({ success: false, message: 'You can only withdraw your own resignation.' });
  if (x.status !== 'Pending approval') return res.status(409).json({ success: false, message: 'It is already approved. Ask HR to withdraw it.' });
  x.status = 'Withdrawn'; x.hist.push(`${stamp()} · Withdrawn by ${emp.name}`); await x.save();
  await S.audit(req, 'Exit', `${emp.name} withdrew their resignation`, x.exitId);
  await inbox.toRoles(['HR'], { email: 'resignation_withdrawn', icon: 'door-open', text: `${emp.name} withdrew their resignation`, link: 'hr-exit' });
  return res.json({ success: true, message: 'Resignation withdrawn', exit: exitRow(x, emp) });
};

/** GET /api/exits/:exitId/fnf-estimate (HR, Admin) – the settlement worked out from payroll data (services/fnf.js) */
exports.fnfEstimate = async (req, res) => {
  const { x, emp } = await loadExit(req, res); if (!x) return;
  const est = await FNF.estimate(x, emp);
  if (!est) return res.json({ success: true, estimate: null, message: `${emp.name} has no salary information; enter the settlement by hand, with the reason.` });
  res.json({ success: true, estimate: est });
};

const inr = n => (n < 0 ? '−' : '') + '₹' + Math.abs(Math.round(n)).toLocaleString('en-IN');

/**
 * PUT /api/exits/:exitId/fnf (HR, Admin) { amount, status, reason } – HR-087: the amount may be below zero (the leaver owes the
 * company); an amount that differs from the estimate needs a reason; the working is saved with it. "Paid" only by Admin: it
 * ticks the checklist and closes the loans recovered in the settlement.
 */
exports.fnf = async (req, res) => {
  const { x, emp } = await loadExit(req, res); if (!x) return;
  const self = await selfEmployee(req);
  if (self && self._id.equals(emp._id)) return res.status(403).json({ success: false, message: 'Someone else has to handle your own settlement.' });
  const b = req.body || {}, amount = b.amount === '' || b.amount == null ? NaN : Math.round(Number(b.amount)), status = b.status, reason = F.clean(b.reason, 500, true) || '';
  if (!(amount >= -100000000 && amount <= 100000000)) return S.sendErrors(res, [['amount', 'Net settlement in rupees (below zero when the employee owes the company)']]);
  if (!['Not started', 'In progress', 'Paid'].includes(status)) return S.sendErrors(res, [['status', 'Status: Not started, In progress or Paid']]);
  if (status === 'Paid' && req.role !== 'ADMIN') return res.status(403).json({ success: false, message: 'Only Admin marks a settlement as paid.' });
  if (['Rejected', 'Withdrawn', 'Pending approval'].includes(x.status)) return res.status(409).json({ success: false, message: x.status === 'Pending approval' ? 'Approve the exit first.' : `This exit is ${x.status.toLowerCase()}.` });
  if (x.fnf && x.fnf.status === 'Paid') return res.status(409).json({ success: false, message: 'The settlement is already paid.' });
  if (status === 'Paid') {
    const open = openItems(x, [/Full and final/]);
    if (open.length) return res.status(409).json({ success: false, message: `Close the other checklist items before paying the settlement. Still open: ${open.join(', ')}.`, open });
  }
  const est = await FNF.estimate(x, emp), estTotal = est ? est.total : null;
  if ((estTotal === null || amount !== estTotal) && reason.length < 5) return S.sendErrors(res, [['reason', estTotal === null ? 'No estimate (no salary information): say how the amount was worked out' : `The amount differs from the estimate (${inr(estTotal)}): say why (e.g. notice-period recovery, PF/PT/TDS)`]]);
  const by = await S.actorName(req), prev = x.fnf || {};
  const closed = [];
  if (status === 'Paid' && est) for (const l of est.loans) {
    const done = await Loan.findOneAndUpdate({ loanId: l.loanId, status: 'Active' }, { $set: { status: 'Closed' }, $push: { repayments: { amount: l.balance, date: S.localToday(), reason: `Recovered in the full and final settlement ${x.exitId}`, by, at: new Date() } } });
    if (done) closed.push(l.loanId);
  }
  // HR-089: claims paid in this settlement
  if (status === 'Paid' && est && est.claims.length) await Reimbursement.updateMany({ claimId: { $in: est.claims }, status: { $in: ['Approved', 'Added to salary', 'Paid'] } }, { $set: { status: 'Paid', 'payment.method': 'Full and final settlement', 'payment.exitId': x.exitId, 'payment.paidAt': new Date(), 'payment.byName': by }, $push: { history: { by, action: `Paid in the full and final settlement ${x.exitId}` } } });
  x.fnf = { status, amt: amount, lines: est ? est.lines : [], estimate: estTotal, reason, by, at: new Date(), closedLoans: closed,
    ...(status === 'Paid' ? { paidBy: by, paidAt: new Date() } : {}), previous: [...(prev.previous || []), ...(prev.at || prev.amt ? [{ status: prev.status, amt: prev.amt, estimate: prev.estimate, reason: prev.reason, by: prev.by, at: prev.at }] : [])].slice(-20) };
  if (status === 'Paid') { const i = x.checklist.findIndex(c => /Full and final/.test(c.t)); if (i >= 0) x.checklist[i].done = true; }
  const owes = amount < 0, word = owes ? `recovery of ${inr(-amount)} from the employee` : inr(amount);
  x.hist.push(`${stamp()} · Settlement ${status.toLowerCase()} · ${word}${reason ? ` – ${reason}` : ''} (${by})${closed.length ? `; loans closed: ${closed.join(', ')}` : ''}`);
  x.markModified('checklist'); x.markModified('fnf'); await x.save();
  await S.audit(req, 'Exit', `Settlement for ${emp.name}: ${status}, ${word}${estTotal !== null ? ` (estimate ${inr(estTotal)})` : ''}${reason ? `; ${reason}` : ''}${closed.length ? `; closed ${closed.join(', ')}` : ''}`, x.exitId);
  if (status === 'Paid') await inbox.toEmployees([emp._id], { icon: 'wallet', text: owes ? `Your full and final settlement is closed: ${inr(-amount)} is due from you to the company` : `Your full and final settlement of ${inr(amount)} is paid`, link: 'hr-exit' });
  return res.json({ success: true, message: `Settlement ${status.toLowerCase()}${closed.length ? `; ${closed.length} loan(s) closed` : ''}`, exit: exitRow(x, emp) });
};

/**
 * POST /api/exits/:exitId/assets/:tag/recover (HR, Admin) { note } – HR-087: an asset the leaver does not return is recovered
 * through the settlement at its replacement value. It leaves the person and is retired, so "Company assets returned" can be ticked.
 */
exports.recoverAsset = async (req, res) => {
  const { x, emp } = await loadExit(req, res); if (!x) return;
  const self = await selfEmployee(req);
  if (self && self._id.equals(emp._id)) return res.status(403).json({ success: false, message: 'Someone else has to handle your own settlement.' });
  if (!FNF.LEAVING.includes(x.status)) return res.status(409).json({ success: false, message: 'Only for an approved or completed exit.' });
  if (x.fnf && x.fnf.status === 'Paid') return res.status(409).json({ success: false, message: 'The settlement is already paid.' });
  const note = F.clean((req.body || {}).note, 300, true) || '';
  if (note.length < 5) return S.sendErrors(res, [['note', 'Say why it is recovered instead of returned (e.g. lost, kept by the employee)']]);
  const a = await Asset.findOne({ tag: String(req.params.tag || '').toUpperCase(), holder: emp._id, status: 'Assigned' });
  if (!a) return res.status(404).json({ success: false, message: `${emp.name} does not hold that asset.` });
  if (!(a.value > 0)) return res.status(409).json({ success: false, message: `Set the replacement value of ${a.tag} in Assets first.` });
  const by = await S.actorName(req);
  const done = await Asset.findOneAndUpdate({ _id: a._id, holder: emp._id, status: 'Assigned' }, { $set: { status: 'Retired', holder: null, recoveredInFnf: { exitId: x.exitId, employee: emp._id, amount: a.value, note, by, at: new Date() } } });
  if (!done) return res.status(409).json({ success: false, message: 'This asset changed just now.' });
  await AssetHistory.create({ asset: a._id, tag: a.tag, action: 'Retired', employee: emp._id, employeeName: emp.name, date: S.localToday(), note: `Not returned: ${inr(a.value)} recovered in the settlement ${x.exitId}. ${note}`.slice(0, 300), by: req.user._id, byName: by });
  x.hist.push(`${stamp()} · Asset ${a.tag} not returned: ${inr(a.value)} recovered in the settlement (${by})`); await x.save();
  await S.audit(req, 'Exit', `${emp.name}: asset ${a.tag} recovered in the settlement (${inr(a.value)}): ${note}`, x.exitId);
  const ex = await require('../services/assetExit').sync(emp._id, `${a.tag} recovered in the settlement`); // HR-113
  const fresh = ex ? await EmployeeExit.findById(x._id) : x;
  return res.json({ success: true, message: `${a.tag} will be recovered in the settlement (${inr(a.value)})${ex && ex.done ? '. No assets left: "Company assets returned" is ticked.' : ''}`, exit: exitRow(fresh, emp) });
};

/** GET /api/exits/:exitId/fnf-statement (HR, Admin, or the person) – HR-087: the saved settlement as a PDF; HR views are logged */
exports.fnfStatement = async (req, res) => {
  const { x, emp } = await loadExit(req, res); if (!x) return;
  const self = await selfEmployee(req), own = !!(self && self._id.equals(emp._id));
  if (!own && !['HR', 'ADMIN'].includes(req.role)) return res.status(403).json({ success: false, message: 'You do not have permission to do this.' });
  if (!x.fnf || !x.fnf.at) return res.status(404).json({ success: false, message: 'No settlement has been recorded yet.' });
  if (own && x.fnf.status !== 'Paid') return res.status(404).json({ success: false, message: 'Your settlement statement is available once it is paid.' });
  const settings = await require('../services/payrollCalc').getSettings(), company = XD.companyOf(settings), today = S.localToday(), f = x.fnf;
  // the wording is the saved template; every amount is the saved settlement (lines and net), only grouped for printing
  const pdf = await require('../services/fnfPdf').fnfPdf({ template: await LT.getTemplate('fnf'), data: XD.dataFor({ x, emp, company, issued: today, ref: `${x.exitId}/FNF` }), company, logo: XD.logoOf(settings), ref: `${x.exitId}/FNF`, issued: today,
    breakdown: XD.breakdown(f), payment: { status: f.status || 'Not started', paidOn: f.status === 'Paid' ? XD.longDate(f.paidAt) : '', by: f.paidBy || f.by || '', recordedOn: XD.longDate(f.paidAt || f.at), closedLoans: f.closedLoans || [] } });
  if (!own) await S.audit(req, 'Exit', `Opened the settlement statement of ${emp.name}`, x.exitId);
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="FnF-${x.exitId}-${emp.employeeId}.pdf"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
  return res.send(pdf);
};

