/**
 * Holidays (one list per state) and offices (each office follows its state's list).
 *
 *   ADMIN, HR  add, edit and remove holidays in any state's list, send reminders, add offices
 *   MANAGER, EMPLOYEE  the list of their own office's state (holidays for other departments hidden);
 *                      optional holidays are taken as "Optional holiday" leave (POST /api/leaves)
 */
const Holiday = require('../models/Holiday');
const Office = require('../models/Office');
const Employee = require('../models/Employee');
const User = require('../models/User');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const SC = require('../services/schedule');
const { isHR, selfEmployee } = require('../services/employeeAccess');
const { sendNotice } = require('../services/notify');
const { balanceFor } = require('./managerTimeController');
const { HOLIDAY_TYPES, STATES } = require('../config/schedule');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const out = h => ({ id: h.holidayId, name: h.name, date: h.date, type: h.type, state: h.state, department: h.department || 'All departments', description: h.description || '', lastNotifiedAt: h.lastNotifiedAt || null });
const ALL_DEPTS = 'All departments';

/** States that have an active office, in name order: these are the holiday lists. */
async function listStates() {
  await SC.ensureOffices();
  const offices = await Office.find({ active: true, state: { $ne: null } }, 'state').lean();
  return [...new Set(offices.map(o => o.state))].sort();
}

/** The caller's employee record and the state of their office (null when not linked or the office has no state yet). */
async function myPlace(req) {
  const me = await selfEmployee(req);
  if (!me) return { me: null, state: null };
  const states = await SC.officeStates();
  return { me, state: SC.stateOf(states, me.office) };
}

/* ───────────── holidays ───────────── */

/** GET /api/holidays?year=&state=&type= */
exports.list = async (req, res) => {
  const q = req.query, year = /^\d{4}$/.test(q.year || '') ? q.year : T.today().slice(0, 4);
  const [states, { me, state: myState }] = await Promise.all([listStates(), myPlace(req)]);
  const f = { active: true, date: { $gte: year + '-01-01', $lte: year + '-12-31' } };
  let state;
  if (isHR(req)) {
    state = q.state && q.state !== 'All' ? T.clean(q.state, 60) : 'All';
    if (state !== 'All') f.state = state;
  } else {
    // managers and employees see their own office's list only, without holidays meant for other departments
    state = myState;
    if (!state) return ok(res, { year, state: null, myState: null, states: [], offices: await officesOut(), items: [], optional: null, notice: me ? 'Your office has no state set yet. Ask HR to set it.' : 'Your login is not linked to an employee record.' });
    f.state = state; f.department = { $in: [ALL_DEPTS, me.department] };
  }
  if (q.type && HOLIDAY_TYPES.includes(q.type)) f.type = q.type;
  const items = await Holiday.find(f).sort({ date: 1, name: 1 }).lean();
  let optional = null;
  if (me) { const b = (await balanceFor(await Employee.findById(me._id).select('leaveOverrides'), +year)).find(x => x.type === 'Optional holiday'); if (b) optional = { total: b.total, used: b.used, remaining: b.remaining }; }
  ok(res, { year, state, myState, states, offices: await officesOut(), items: items.map(out), optional });
};

async function readHoliday(req, b, partial) {
  const errs = [], v = {};
  if (!partial || b.name !== undefined) { v.name = T.clean(b.name, 80); if (v.name.length < 2) errs.push(['name', 'Give the holiday a name']); }
  if (!partial || b.date !== undefined) { v.date = String(b.date || ''); if (!T.isoOk(v.date)) errs.push(['date', 'Date must look like 2026-12-25']); }
  if (!partial || b.type !== undefined) { v.type = b.type; if (!HOLIDAY_TYPES.includes(v.type)) errs.push(['type', `Type must be one of: ${HOLIDAY_TYPES.join(', ')}`]); }
  if (!partial || b.state !== undefined) { v.state = b.state; if (!STATES.includes(v.state)) errs.push(['state', 'Choose a state']); }
  if (!partial || b.department !== undefined) {
    v.department = T.clean(b.department, 60) || ALL_DEPTS;
    if (v.department !== ALL_DEPTS && !(await S.getMasters()).departments.includes(v.department)) errs.push(['department', 'Choose a department from the list']);
  }
  if (!partial || b.description !== undefined) v.description = T.clean(b.description, 300);
  return { v, errs };
}

/** Emails a holiday to everyone it applies to (active employees in that state and department). */
async function notifyHoliday(req, h) {
  const states = await SC.officeStates();
  const emps = await Employee.find({ isActive: true, status: { $ne: 'Exited' } }, 'office department workEmail user').lean();
  const who = emps.filter(e => SC.stateOf(states, e.office) === h.state && (h.department === ALL_DEPTS || e.department === h.department));
  const users = await User.find({ _id: { $in: who.map(e => e.user).filter(Boolean) }, isActive: true }, 'email').lean();
  const mail = new Map(users.map(u => [String(u._id), u.email]));
  const to = who.map(e => e.workEmail || mail.get(String(e.user))).filter(Boolean);
  const day = new Date(h.date + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const r = await sendNotice(to, `Holiday: ${h.name} on ${day}`, `${h.name} is a${h.type === 'Optional' ? 'n optional' : ''} holiday on ${day} for ${h.department === ALL_DEPTS ? 'all' : h.department} employees in ${h.state} offices.${h.description ? '\n\n' + h.description : ''}${h.type === 'Optional' ? '\n\nApply for it as "Optional holiday" leave in Buvvas One.' : ''}`);
  if (r.sent) await Holiday.updateOne({ _id: h._id }, { $set: { lastNotifiedAt: new Date() } });
  await S.audit(req, 'Holidays', `Reminder for ${h.name} (${h.state}): ${r.sent} emailed${r.skipped ? `, ${r.skipped} not emailed (${r.reason})` : ''}`, h.holidayId);
  return { ...r, recipients: to.length };
}
const notifyText = r => r.sent ? `${r.sent} people emailed${r.skipped ? `; ${r.skipped} could not be emailed (${r.reason})` : ''}` : r.recipients ? `Nobody was emailed: ${r.reason}. ${r.recipients} people would have been notified.` : 'Nobody to notify: no active employee with an email address in this list.';

/** POST /api/holidays (HR, Admin) { name, date, type, state, allStates?, department?, description?, notify? } */
exports.create = async (req, res) => {
  const b = req.body || {};
  const { v, errs } = await readHoliday(req, b, false);
  const all = v.type === 'National' && (b.allStates === true || b.allStates === 'true');
  if (errs.length && !(all && errs.length === 1 && errs[0][0] === 'state')) return T.bad(res, errs);
  const targets = all ? await listStates() : [v.state];
  if (!targets.length) return T.fail(res, 409, 'There is no office with a state yet. Add an office first.');
  const added = [], skipped = [];
  for (const st of targets) {
    if (await Holiday.exists({ active: true, state: st, date: v.date, name: new RegExp('^' + T.esc(v.name) + '$', 'i') })) { skipped.push(st); continue; }
    const holidayId = 'H' + (await Counter.next('holiday', 100));
    try { added.push(await Holiday.create({ holidayId, ...v, state: st, createdBy: req.user._id, updatedBy: req.user._id })); }
    catch (e) { if (e.code === 11000) skipped.push(st); else throw e; }
  }
  if (!added.length) return T.fail(res, 409, `${v.name} on ${v.date} is already in the ${skipped.join(', ')} list.`);
  await S.audit(req, 'Holidays', `Added ${v.type.toLowerCase()} holiday ${v.name} on ${v.date} to the ${added.map(h => h.state).join(', ')} list${added.length > 1 ? 's' : ''}${v.department !== ALL_DEPTS ? ` (${v.department} only)` : ''}`, added[0].holidayId);
  let note = '';
  if (b.notify === true || b.notify === 'yes' || b.notify === 'true') { const rs = []; for (const h of added) rs.push(await notifyHoliday(req, h)); const sum = rs.reduce((a, r) => ({ sent: a.sent + r.sent, skipped: a.skipped + r.skipped, recipients: a.recipients + r.recipients, reason: a.reason || r.reason }), { sent: 0, skipped: 0, recipients: 0, reason: '' }); note = ' ' + notifyText(sum) + '.'; }
  ok(res, { message: `${v.name} added${added.length > 1 ? ` to ${added.length} state lists` : ''}${skipped.length ? ` (already in ${skipped.join(', ')})` : ''}.${note}`, items: added.map(out) }, 201);
};

async function loadHoliday(req, res) {
  const h = await Holiday.findOne({ holidayId: String(req.params.holidayId || '').toUpperCase(), active: true });
  if (!h) { T.fail(res, 404, 'Holiday not found'); return null; }
  return h;
}

/** PUT /api/holidays/:holidayId (HR, Admin) { name?, date?, type?, state?, department?, description? } */
exports.update = async (req, res) => {
  const h = await loadHoliday(req, res); if (!h) return;
  const { v, errs } = await readHoliday(req, req.body || {}, true);
  if (errs.length) return T.bad(res, errs);
  const changed = Object.entries(v).filter(([k, x]) => (h[k] || '') !== x).map(([k]) => k);
  if (!changed.length) return ok(res, { message: 'Nothing changed', item: out(h) });
  const next = { name: h.name, date: h.date, state: h.state, ...v };
  if (await Holiday.exists({ _id: { $ne: h._id }, active: true, state: next.state, date: next.date, name: new RegExp('^' + T.esc(next.name) + '$', 'i') })) return T.fail(res, 409, `${next.name} on ${next.date} is already in the ${next.state} list.`);
  Object.assign(h, v); h.updatedBy = req.user._id;
  await h.save();
  await S.audit(req, 'Holidays', `Edited holiday ${h.name} on ${h.date} (${h.state})`, h.holidayId, changed);
  ok(res, { message: `${h.name} updated`, item: out(h) });
};

/** DELETE /api/holidays/:holidayId (HR, Admin) – removes it from the list; the record is kept for the audit trail */
exports.remove = async (req, res) => {
  const h = await loadHoliday(req, res); if (!h) return;
  await Holiday.updateOne({ _id: h._id, active: true }, { $set: { active: false, removedAt: new Date(), removedBy: req.user._id } });
  await S.audit(req, 'Holidays', `Removed holiday ${h.name} (${h.date}) from the ${h.state} list`, h.holidayId);
  ok(res, { message: `${h.name} removed` });
};

/** POST /api/holidays/:holidayId/notify (HR, Admin) – email everyone the holiday applies to */
exports.notify = async (req, res) => {
  const h = await loadHoliday(req, res); if (!h) return;
  const r = await notifyHoliday(req, h);
  ok(res, { message: notifyText(r), ...r });
};

/* ───────────── offices ───────────── */

async function officesOut() {
  await SC.ensureOffices();
  const [offices, counts] = await Promise.all([Office.find().sort({ name: 1 }).lean(), Employee.aggregate([{ $match: { isActive: true, status: { $ne: 'Exited' } } }, { $group: { _id: { $toLower: '$office' }, n: { $sum: 1 } } }])]);
  const n = new Map(counts.map(c => [c._id, c.n]));
  return offices.map(o => ({ name: o.name, state: o.state, active: o.active, employees: n.get(o.nameKey) || 0 }));
}

/** GET /api/offices */
exports.listOffices = async (req, res) => ok(res, { items: await officesOut(), states: STATES });

/** POST /api/offices (HR, Admin) { name, state } */
exports.createOffice = async (req, res) => {
  await SC.ensureOffices();
  const b = req.body || {}, name = T.clean(b.name, 80), errs = [];
  if (name.length < 2) errs.push(['name', 'Give the office a name']);
  if (!STATES.includes(b.state)) errs.push(['state', 'Choose the state the office is in']);
  if (errs.length) return T.bad(res, errs);
  try { await Office.create({ name, state: b.state, createdBy: req.user._id }); }
  catch (e) { if (e.code === 11000) return T.bad(res, [['name', 'An office with this name already exists']]); throw e; }
  await SC.syncMasters();
  await S.audit(req, 'Holidays', `Added office ${name} (${b.state})`, name);
  ok(res, { message: `${name} added. It follows the ${b.state} holiday list.` }, 201);
};

/** PUT /api/offices/:name (HR, Admin) { state?, active? } */
exports.updateOffice = async (req, res) => {
  await SC.ensureOffices();
  const o = await Office.findOne({ nameKey: String(req.params.name || '').trim().toLowerCase() });
  if (!o) return T.fail(res, 404, 'Office not found');
  const b = req.body || {}, errs = [];
  if (b.state !== undefined && !STATES.includes(b.state)) errs.push(['state', 'Choose a state']);
  if (b.active !== undefined && typeof b.active !== 'boolean') errs.push(['active', 'active must be true or false']);
  if (errs.length) return T.bad(res, errs);
  if (b.active === false && await Employee.exists({ isActive: true, status: { $ne: 'Exited' }, office: new RegExp('^' + T.esc(o.name) + '$', 'i') })) return T.fail(res, 409, `People still work at ${o.name}. Move them first.`);
  const changed = [];
  if (b.state !== undefined && b.state !== o.state) { o.state = b.state; changed.push('state'); }
  if (b.active !== undefined && b.active !== o.active) { o.active = b.active; changed.push('active'); }
  if (!changed.length) return ok(res, { message: 'Nothing changed' });
  await o.save();
  await SC.syncMasters();
  await S.audit(req, 'Holidays', `Office ${o.name}: ${changed.includes('state') ? 'now in ' + o.state : ''}${changed.includes('active') ? (o.active ? ' reopened' : ' closed') : ''}`.trim(), o.name, changed);
  ok(res, { message: `${o.name} updated` });
};
