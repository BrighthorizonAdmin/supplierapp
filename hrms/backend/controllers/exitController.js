const EmployeeExit = require('../models/EmployeeExit');
const Employee = require('../models/Employee');
const User = require('../models/User');
const Counter = require('../models/Counter');
const { selfEmployee, accessLevel } = require('../services/employeeAccess');
const S = require('../services/employeeService');
const F = require('../services/employeeFields');
const { revokeAllForUser } = require('../services/session');
const { exitRow } = require('./employeeController');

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
    status: 'Serving notice', checklist: CHECKLIST.map(t => ({ t, done: done })), hist: [`${stamp()} · Exit form saved by ${by} (rehire: ${b.rehire})`], createdBy: req.user._id,
  });
  emp.rehireEligible = b.rehire;
  if (done) await finish(req, x, emp); else await emp.save();
  await x.save();
  await S.addHistory(req, emp, 'Exit', `${b.type}: resigned ${b.res}, last day ${b.lwd}. Rehire: ${b.rehire}. ${reason}`, b.res);
  await S.audit(req, 'Exit', `${b.type} for ${emp.name}, last day ${b.lwd}, rehire ${b.rehire}${done ? '; login disabled' : ''}`, x.exitId);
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

/** PATCH /api/exits/:exitId/checklist/:index  { done } (HR, Admin) */
exports.checklist = async (req, res) => {
  const { x, emp } = await loadExit(req, res);
  if (!x) return;
  if (!ACTIVE.includes(x.status)) return res.status(409).json({ success: false, message: 'This exit is closed' });
  const i = Number(req.params.index);
  if (!Number.isInteger(i) || i < 0 || i >= x.checklist.length) return res.status(404).json({ success: false, message: 'Checklist item not found' });
  if (typeof (req.body || {}).done !== 'boolean') return S.sendErrors(res, [['done', 'done must be true or false']]);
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
exports.action = async (req, res) => {
  const { x, emp } = await loadExit(req, res);
  if (!x) return;
  const act = req.params.action, by = await S.actorName(req);
  if (!['approve', 'reject', 'withdraw', 'complete'].includes(act)) return res.status(404).json({ success: false, message: 'Unknown action' });
  if (!ACTIVE.includes(x.status)) return res.status(409).json({ success: false, message: `This exit is already ${x.status.toLowerCase()}` });
  if (act === 'approve') { if (x.status !== 'Pending approval') return res.status(409).json({ success: false, message: 'Already approved' }); x.status = 'Serving notice'; x.hist.push(`${stamp()} · Approved by ${by}`); }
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
  await S.audit(req, 'Exit', `${emp.name}: ${x.status.toLowerCase()}`, x.exitId);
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
    if (emp.user) { await User.updateOne({ _id: emp.user }, { $set: { isActive: true } }); restored = true; }
    x.loginDisabled = false;
  }
  x.hist.push(`${stamp()} · Last working day changed ${was} → ${lwd} by ${by}: ${reason}${restored ? '; login enabled again' : ''}`);
  await x.save();
  await S.addHistory(req, emp, 'Exit', `Last working day changed from ${was} to ${lwd}. ${reason}`, S.localToday());
  await S.audit(req, 'Exit', `${emp.name}: last working day ${was} → ${lwd}${restored ? ' (login enabled again)' : ''}`, x.exitId);
  await inbox.toEmployees([emp._id], { icon: 'door-open', text: `Your last working day is now ${lwd}`, link: 'hr-exit' });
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
  await inbox.toRoles(['HR'], { icon: 'door-open', text: `${me.name} resigned; proposed last day ${b.lwd}`, link: 'hr-exit' });
  if (me.reportingManager) await inbox.toEmployees([me.reportingManager], { icon: 'door-open', text: `${me.name} resigned; proposed last day ${b.lwd}`, link: 'hr-exit' });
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
  await inbox.toRoles(['HR'], { icon: 'door-open', text: `${emp.name} withdrew their resignation`, link: 'hr-exit' });
  return res.json({ success: true, message: 'Resignation withdrawn', exit: exitRow(x, emp) });
};

/** GET /api/exits/:exitId/fnf-estimate (HR, Admin) – a starting point for the settlement, from payroll data; HR checks and enters the amount */
exports.fnfEstimate = async (req, res) => {
  const { x, emp } = await loadExit(req, res); if (!x) return;
  const P = require('../services/payrollCalc'), Loan = require('../models/Loan');
  const { balanceFor } = require('./managerTimeController');
  const month = x.lastWorkingDay.slice(0, 7), D = P.daysIn(month), day = +x.lastWorkingDay.slice(8, 10);
  const g = await P.monthlyGross(emp, month), s = await P.getSettings();
  const lines = [];
  if (!g) return res.json({ success: true, estimate: null, message: `${emp.name} has no salary information; enter the settlement by hand.` });
  lines.push([`Salary for ${day} of ${D} days in ${month}`, Math.round(g.amount / D * day)]);
  const el = ((await balanceFor(emp, +month.slice(0, 4))).find(b => b.type === 'Earned leave') || { remaining: 0 }).remaining;
  if (el) lines.push([`Earned leave encashment (${el} days, basic ÷ 26)`, Math.round(g.amount * s.structure.basicPct / 100 / 26 * el)]);
  const loans = await Loan.find({ employee: emp._id, status: 'Active' }).lean(), bal = await P.loanBalances(loans);
  for (const l of loans) if (bal.get(String(l._id))) lines.push([`${l.type} balance (${l.loanId})`, -bal.get(String(l._id))]);
  // unreturned company assets (Assets register): their replacement value is recovered
  const held = await require('../models/Asset').find({ holder: emp._id, status: 'Assigned' }, 'tag model value').lean();
  for (const a of held) lines.push([`Unreturned asset ${a.tag} (${a.model})${a.value ? '' : ': value not set in Assets'}`, -(a.value || 0)]);
  const gr = P.gratuityFor(s, emp, x.lastWorkingDay, g.amount);
  if (gr.eligible) lines.push([`Gratuity (${gr.note.replace(/\.$/, '')})`, gr.amount]);
  res.json({ success: true, estimate: { lines, total: lines.reduce((a, [, v]) => a + v, 0), gratuity: gr,
    note: `Before statutory deductions (PF, PT, TDS) and notice-period recovery, which HR checks separately. ${gr.eligible ? '' : 'Gratuity: ' + gr.note + ' '}${held.length ? `${held.length} unreturned asset(s) deducted at their replacement value.` : 'No company assets outstanding.'}` } });
};

/** PUT /api/exits/:exitId/fnf (HR, Admin) { amount, status } – "Paid" only by Admin; it ticks the checklist */
exports.fnf = async (req, res) => {
  const { x, emp } = await loadExit(req, res); if (!x) return;
  const self = await selfEmployee(req);
  if (self && self._id.equals(emp._id)) return res.status(403).json({ success: false, message: 'Someone else has to handle your own settlement.' });
  const b = req.body || {}, amount = b.amount === '' || b.amount == null ? NaN : Math.round(Number(b.amount)), status = b.status;
  if (!(amount >= 0 && amount <= 100000000)) return S.sendErrors(res, [['amount', 'Net settlement in rupees']]);
  if (!['Not started', 'In progress', 'Paid'].includes(status)) return S.sendErrors(res, [['status', 'Status: Not started, In progress or Paid']]);
  if (status === 'Paid' && req.role !== 'ADMIN') return res.status(403).json({ success: false, message: 'Only Admin marks a settlement as paid.' });
  if (['Rejected', 'Withdrawn'].includes(x.status)) return res.status(409).json({ success: false, message: `This exit is ${x.status.toLowerCase()}.` });
  if (x.fnf && x.fnf.status === 'Paid') return res.status(409).json({ success: false, message: 'The settlement is already paid.' });
  if (status === 'Paid') {
    const open = openItems(x, [/Full and final/]);
    if (open.length) return res.status(409).json({ success: false, message: `Close the other checklist items before paying the settlement. Still open: ${open.join(', ')}.`, open });
  }
  const by = await S.actorName(req);
  x.fnf = { status, amt: amount };
  if (status === 'Paid') { const i = x.checklist.findIndex(c => /Full and final/.test(c.t)); if (i >= 0) x.checklist[i].done = true; }
  x.hist.push(`${stamp()} · Settlement ${status.toLowerCase()} · ₹${amount.toLocaleString('en-IN')} (${by})`);
  x.markModified('checklist'); await x.save();
  await S.audit(req, 'Exit', `Settlement for ${emp.name}: ${status}, ₹${amount.toLocaleString('en-IN')}`, x.exitId);
  if (status === 'Paid') await inbox.toEmployees([emp._id], { icon: 'wallet', text: `Your full and final settlement of ₹${amount.toLocaleString('en-IN')} is paid`, link: 'hr-exit' });
  return res.json({ success: true, message: `Settlement ${status.toLowerCase()}`, exit: exitRow(x, emp) });
};
