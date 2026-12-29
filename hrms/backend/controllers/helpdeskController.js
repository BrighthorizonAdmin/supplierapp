/**
 * Helpdesk tickets with role-based queues.
 *
 *   Queues: HR (HR assistance, attendance, leave, payroll, workplace concern) and ADMIN (IT support).
 *   ADMIN      manages every ticket
 *   HR         manages the HR queue
 *   Assignee   (an HR or Admin user) works on the tickets assigned to them
 *   Everyone   raises tickets and sees, comments on and closes their own
 *
 * A ticket nobody may see answers 404, so an ID in the URL never reveals someone else's request.
 */
const HelpdeskTicket = require('../models/HelpdeskTicket');
const User = require('../models/User');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const inbox = require('../services/inbox');
const { selfEmployee } = require('../services/employeeAccess');
const { CATEGORIES, QUEUE_LABEL, SLA_DAYS, STATUSES } = require('../config/helpdesk');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const ACTIVE = ['Open', 'In progress'];

// Queues the caller manages: every queue for Admin, the HR queue for HR
const managedQueues = req => (req.role === 'ADMIN' ? ['HR', 'ADMIN'] : req.role === 'HR' ? ['HR'] : []);
// The person who raised it: the same login. A test account that plays a different employee per role (personas, "View as")
// counts as the raiser only in the persona it raised the request as, so Admin-Meera can handle HR-Lavanya's request.
// req._self (the caller's employee) is loaded by load() / list() before this is used.
const hasPersonas = req => !!(req.user.personas && req.user.personas.size);
const isRaiser = (t, req) => t.raisedBy.equals(req.user._id) && !(hasPersonas(req) && t.raisedByEmployee && req._self && !req._self._id.equals(t.raisedByEmployee));
const isAssignee = (t, req) => !!t.assignee && t.assignee.equals(req.user._id);
const manages = (t, req) => managedQueues(req).includes(t.queue) || isAssignee(t, req);
const canSee = (t, req) => isRaiser(t, req) || manages(t, req);
// Decided 23 Dec 2026: nobody handles their own request (an Admin or HR person who raises one can comment on it and close it
// as the person who raised it, but not assign it, change its priority, or resolve / reopen it as the handler)
const handles = (t, req) => !isRaiser(t, req) && manages(t, req);
const canAssign = (t, req) => !isRaiser(t, req) && managedQueues(req).includes(t.queue);
const OWN = 'Someone else must handle a request you raised.';
const queueRoles = q => (q === 'ADMIN' ? ['ADMIN'] : ['HR', 'ADMIN']);
/** Active users who could handle a request in this queue, other than the person who raised it */
const othersFor = async (queue, raiser) => User.countDocuments({ isActive: true, role: { $in: queueRoles(queue) }, _id: { $ne: raiser } });

/** What the caller may do with a ticket (the page shows only these buttons; every action checks again). */
function actions(t, req) {
  const m = handles(t, req), r = isRaiser(t, req), s = t.status;
  const next = [];
  if (m && s === 'Open') next.push('In progress');
  if (m && ACTIVE.includes(s)) next.push('Resolved');
  if ((m || r) && s === 'Resolved') next.push('Closed', 'In progress');
  if (m && s === 'Closed') next.push('Open');
  return { canManage: m, canAssign: canAssign(t, req), canComment: s !== 'Closed' && (m || r), nextStatus: [...new Set(next)] };
}

function out(t, req, full) {
  const today = T.today();
  return {
    id: t.ticketId, category: t.category, queue: t.queue, queueLabel: QUEUE_LABEL[t.queue], priority: t.priority, subject: t.subject, status: t.status,
    raisedBy: t.raisedByName, assignee: t.assigneeName || '', assigneeId: t.assignee ? String(t.assignee) : '', createdAt: t.createdAt, created: t.createdAt.toLocaleDateString('en-CA'),
    dueDate: t.dueDate, overdue: ACTIVE.includes(t.status) && t.dueDate < today, escalated: !!t.escalatedAt && ACTIVE.includes(t.status), comments: t.thread.length, mine: isRaiser(t, req), assignedToMe: isAssignee(t, req),
    ...actions(t, req),
    ...(full ? { thread: t.thread.map(m => ({ who: m.name, at: m.at, text: m.text })), history: t.history.map(h => ({ at: h.at, by: h.by, action: h.action })) } : {}),
  };
}

/** GET /api/helpdesk/categories – categories, their queues and the service levels */
exports.categories = async (req, res) => ok(res, { categories: Object.entries(CATEGORIES).map(([name, queue]) => ({ name, queue, queueLabel: QUEUE_LABEL[queue] })), slaDays: SLA_DAYS, statuses: STATUSES });

/** GET /api/helpdesk/tickets?scope=all|mine|assigned&status=&priority=&category=&q=&overdue=true&page=&limit= */
exports.list = async (req, res) => {
  const q = req.query, me = req.user._id, queues = managedQueues(req);
  // everything the caller may see
  const visible = { $or: [{ raisedBy: me }, { assignee: me }, ...(queues.length ? [{ queue: { $in: queues } }] : [])] };
  const and = [visible];
  if (q.scope === 'mine') and.push({ raisedBy: me });
  else if (q.scope === 'assigned') and.push({ assignee: me });
  if (q.status === 'Active') and.push({ status: { $in: ACTIVE } });
  else if (q.status && STATUSES.includes(q.status)) and.push({ status: q.status });
  if (q.priority && SLA_DAYS[q.priority]) and.push({ priority: q.priority });
  if (q.category && CATEGORIES[q.category]) and.push({ category: q.category });
  if (q.overdue === 'true') and.push({ status: { $in: ACTIVE }, dueDate: { $lt: T.today() } });
  if (q.q) { const rx = new RegExp(T.esc(T.clean(q.q, 60)), 'i'); and.push({ $or: [{ ticketId: rx }, { subject: rx }, { category: rx }, { raisedByName: rx }, { assigneeName: rx }] }); }
  const f = { $and: and }, pg = T.page(q);
  const [total, rows] = await Promise.all([HelpdeskTicket.countDocuments(f), HelpdeskTicket.find(f).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit), selfEmployee(req)]);
  ok(res, { items: rows.map(t => out(t, req, true)), pagination: T.pageMeta(pg, total) });
};

async function load(req, res) {
  await selfEmployee(req); // for isRaiser (personas)
  const t = await HelpdeskTicket.findOne({ ticketId: String(req.params.ticketId || '').toUpperCase() });
  if (!t || !canSee(t, req)) { T.fail(res, 404, 'Request not found'); return null; }
  return t;
}

/** GET /api/helpdesk/tickets/:ticketId – details, conversation and history */
exports.getOne = async (req, res) => { const t = await load(req, res); if (!t) return; ok(res, { item: out(t, req, true) }); };

/** POST /api/helpdesk/tickets { category, priority, subject, details } */
exports.create = async (req, res) => {
  const b = req.body || {}, errs = [];
  const category = b.category, priority = b.priority || 'Medium', subject = T.clean(b.subject, 150);
  const details = String(b.details == null ? '' : b.details).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, 4000);
  if (!CATEGORIES[category]) errs.push(['category', 'Choose a category']);
  if (!SLA_DAYS[priority]) errs.push(['priority', 'Priority must be Low, Medium or High']);
  if (subject.length < 3) errs.push(['subject', 'Give a short subject']);
  if (details.length < 3) errs.push(['details', 'Describe what you need']);
  if (errs.length) return T.bad(res, errs);
  const by = await S.actorName(req), me = await selfEmployee(req), home = CATEGORIES[category];
  // nobody handles their own request: when no one else is in the category's team (e.g. the only Admin asks for IT support),
  // it goes to the other team; when nobody else can handle it at all, it is still raised, with a warning
  let queue = home, note = '';
  if (!(await othersFor(home, req.user._id))) {
    const other = home === 'ADMIN' ? 'HR' : 'ADMIN';
    if (await othersFor(other, req.user._id)) { queue = other; note = ` (no one else in the ${QUEUE_LABEL[home]} can handle it)`; }
    else note = ' (nobody else can handle it yet)';
  }
  const ticketId = 'HR-' + String(await Counter.next('ticket', 0)).padStart(4, '0');
  await HelpdeskTicket.create({
    ticketId, raisedBy: req.user._id, raisedByEmployee: me ? me._id : undefined, raisedByName: by, category, queue, priority, subject,
    dueDate: T.addDays(T.today(), SLA_DAYS[priority]), slaFrom: T.today(), thread: [{ by: req.user._id, name: by, text: details }], history: [{ by, action: `Raised; sent to the ${QUEUE_LABEL[queue]}${note}` }],
  });
  await S.audit(req, 'Helpdesk', `Raised ${ticketId} (${category}, ${priority})`, ticketId);
  await inbox.toRoles(queueRoles(queue), { icon: 'life-buoy', text: `New ${priority.toLowerCase()} priority request ${ticketId}: ${subject}`, link: 'hr-helpdesk' }, { except: req.user._id });
  const warn = note === ' (nobody else can handle it yet)' ? ' Nobody else can handle it yet: add another HR or Admin user.' : '';
  ok(res, { message: `${ticketId} raised. The ${QUEUE_LABEL[queue]} picks it up${queue !== home ? ` (no one else in the ${QUEUE_LABEL[home]})` : ''}; target: ${SLA_DAYS[priority]} day${SLA_DAYS[priority] > 1 ? 's' : ''}.${warn}`, id: ticketId, queue }, 201);
};

/** POST /api/helpdesk/tickets/:ticketId/comments { text } – the person who raised it, the assignee, or the queue's managers */
exports.comment = async (req, res) => {
  const t = await load(req, res); if (!t) return;
  const text = String((req.body || {}).text == null ? '' : req.body.text).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, 4000);
  if (text.length < 1) return T.bad(res, [['text', 'Write a comment first']]);
  if (!actions(t, req).canComment) return T.fail(res, t.status === 'Closed' ? 409 : 403, t.status === 'Closed' ? 'This request is closed. Reopen it to comment.' : 'You cannot comment on this request.');
  const by = await S.actorName(req);
  await HelpdeskTicket.updateOne({ _id: t._id }, { $push: { thread: { by: req.user._id, name: by, at: new Date(), text } } });
  // the other side of the conversation hears about it
  await inbox.toUsers(isRaiser(t, req) ? [t.assignee] : [t.raisedBy], { email: 'ticket_reply', icon: 'message-square', text: `${by} commented on ${t.ticketId}: ${t.subject}`, link: 'hr-helpdesk' }, { except: req.user._id });
  ok(res, { message: 'Comment added' });
};

/** GET /api/helpdesk/assignees?queue=HR|ADMIN[&ticket=HR-0001] (HR, Admin) – who a ticket in that queue can be assigned to (never the person who raised it) */
exports.assignees = async (req, res) => {
  const queue = req.query.queue === 'ADMIN' ? 'ADMIN' : 'HR';
  if (!managedQueues(req).includes(queue)) return T.fail(res, 403, 'You do not manage that queue.');
  const tk = typeof req.query.ticket === 'string' ? await HelpdeskTicket.findOne({ ticketId: T.clean(req.query.ticket, 20).toUpperCase() }, 'raisedBy').lean() : null;
  const users = await User.find({ isActive: true, role: { $in: queueRoles(queue) }, ...(tk ? { _id: { $ne: tk.raisedBy } } : {}) }, 'name role').sort({ name: 1 }).lean();
  ok(res, { items: users.map(u => ({ id: String(u._id), name: u.name, role: u.role })) });
};

/** POST /api/helpdesk/tickets/:ticketId/assign { assigneeId } – the queue's managers; only to an HR or Admin user who can handle it */
exports.assign = async (req, res) => {
  const t = await load(req, res); if (!t) return;
  if (!managedQueues(req).includes(t.queue)) return T.fail(res, 403, 'Only the team that handles this queue can assign it.');
  if (isRaiser(t, req)) return T.fail(res, 403, OWN);
  const id = String((req.body || {}).assigneeId || '');
  const u = S.isObjectId(id) ? await User.findOne({ _id: id, isActive: true }, 'name role').lean() : null;
  if (!u || !queueRoles(t.queue).includes(u.role)) return T.bad(res, [['assigneeId', `Choose someone from the ${QUEUE_LABEL[t.queue]}`]]);
  if (t.raisedBy.equals(u._id)) return T.bad(res, [['assigneeId', `${u.name} raised this request: choose someone else`]]);
  if (t.assignee && t.assignee.equals(u._id)) return ok(res, { message: `Already assigned to ${u.name}` });
  if (t.status === 'Closed') return T.fail(res, 409, 'Reopen the request before assigning it.');
  const by = await S.actorName(req);
  await HelpdeskTicket.updateOne({ _id: t._id }, { $set: { assignee: u._id, assigneeName: u.name }, $push: { history: { by, action: `Assigned to ${u.name}${t.assigneeName ? ' (was ' + t.assigneeName + ')' : ''}` } } });
  await S.audit(req, 'Helpdesk', `${t.ticketId} assigned to ${u.name}`, t.ticketId);
  await inbox.toUsers([u._id], { email: 'ticket_assigned', icon: 'life-buoy', text: `${t.ticketId} was assigned to you: ${t.subject}`, link: 'hr-helpdesk' }, { except: req.user._id });
  ok(res, { message: `Assigned to ${u.name}` });
};

/**
 * POST /api/helpdesk/tickets/:ticketId/priority { priority, reason } – HR-115 (decided 18 Dec 2026): the team handling the
 * queue changes the priority; the resolve-by date is worked out again from the day the service level started (raised or
 * reopened), the change is in the history and the person who raised it is told.
 */
exports.setPriority = async (req, res) => {
  const t = await load(req, res); if (!t) return;
  if (!managedQueues(req).includes(t.queue)) return T.fail(res, 403, 'Only the team that handles this queue can change its priority.');
  if (isRaiser(t, req)) return T.fail(res, 403, OWN);
  if (!ACTIVE.includes(t.status)) return T.fail(res, 409, `A ${t.status.toLowerCase()} request keeps its priority. Reopen it first.`);
  const b = req.body || {}, to = b.priority, reason = T.clean(b.reason, 300);
  if (!SLA_DAYS[to]) return T.bad(res, [['priority', 'Priority must be Low, Medium or High']]);
  if (reason.length < 3) return T.bad(res, [['reason', 'Say why the priority changes']]);
  if (to === t.priority) return ok(res, { message: 'Nothing changed' });
  const from = t.slaFrom || t.createdAt.toLocaleDateString('en-CA'), due = T.addDays(from, SLA_DAYS[to]), by = await S.actorName(req);
  const done = await HelpdeskTicket.findOneAndUpdate({ _id: t._id, priority: t.priority, status: t.status },
    { $set: { priority: to, dueDate: due, ...(due >= T.today() ? { escalatedAt: null } : {}) }, $push: { history: { by, action: `Priority ${t.priority} → ${to} (resolve by ${t.dueDate} → ${due}): ${reason}` } } }, { new: true });
  if (!done) return T.fail(res, 409, 'Someone else changed this request just now. Refresh to see it.');
  await S.audit(req, 'Helpdesk', `${t.ticketId} priority ${t.priority} → ${to}: ${reason}`, t.ticketId);
  await inbox.toUsers([t.raisedBy, t.assignee], { icon: 'life-buoy', text: `${t.ticketId} is now ${to.toLowerCase()} priority (resolve by ${due}): ${reason}`, link: 'hr-helpdesk' }, { except: req.user._id });
  ok(res, { message: `${t.ticketId}: ${to} priority, resolve by ${due}`, dueDate: due });
};

/** POST /api/helpdesk/tickets/:ticketId/status { status, comment? } – only the moves allowed for this person and this status */
exports.setStatus = async (req, res) => {
  const t = await load(req, res); if (!t) return;
  const b = req.body || {}, to = b.status, a = actions(t, req);
  if (!STATUSES.includes(to)) return T.bad(res, [['status', `Status must be one of: ${STATUSES.join(', ')}`]]);
  if (!a.nextStatus.includes(to)) return T.fail(res, a.canManage || isRaiser(t, req) ? 409 : 403, `You cannot move this request from ${t.status} to ${to}.`);
  const by = await S.actorName(req), comment = String(b.comment == null ? '' : b.comment).trim().slice(0, 4000);
  const set = { status: to };
  if (to === 'Resolved') set.resolvedAt = new Date();
  if (to === 'Closed') set.closedAt = new Date();
  // reopening restarts the service level
  // HR-115: … and can be escalated again
  if ((to === 'Open' || to === 'In progress') && !ACTIVE.includes(t.status)) Object.assign(set, { dueDate: T.addDays(T.today(), SLA_DAYS[t.priority]), slaFrom: T.today(), escalatedAt: null });
  const push = { history: { by, action: `Status ${t.status} → ${to}` } };
  if (comment) push.thread = { by: req.user._id, name: by, at: new Date(), text: comment };
  const done = await HelpdeskTicket.findOneAndUpdate({ _id: t._id, status: t.status }, { $set: set, $push: push }, { new: true });
  if (!done) return T.fail(res, 409, 'Someone else changed this request just now. Refresh to see it.');
  await S.audit(req, 'Helpdesk', `${t.ticketId} moved to ${to}`, t.ticketId);
  await inbox.toUsers([t.raisedBy, t.assignee], { email: 'ticket_status', icon: 'life-buoy', text: `${t.ticketId} is now ${to.toLowerCase()}: ${t.subject}`, link: 'hr-helpdesk' }, { except: req.user._id });
  ok(res, { message: `${t.ticketId} is now ${to.toLowerCase()}` });
};
