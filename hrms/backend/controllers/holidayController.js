/**
 * Holidays (one list per state) and offices (each office follows its state's list; a holiday can be limited to some of them).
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
const out = h => ({ id: h.holidayId, name: h.name, date: h.date, type: h.type, state: h.state, department: h.department || 'All departments', offices: h.offices || [], description: h.description || '', lastNotifiedAt: h.lastNotifiedAt || null });
const ALL_DEPTS = 'All departments';
const LeaveRequest = require('../models/LeaveRequest');
const inbox = require('../services/inbox');
const { lockReason } = require('../services/attLock');

/** HR-071 (decided 15 Dec 2026): a holiday is not added, moved or removed on a date locked for payroll (same rule as attendance). */
async function lockedDate(dates) {
  for (const d of [...new Set(dates.filter(Boolean))]) { const why = await lockReason(d, T.today()); if (why) return `${why} A holiday cannot be added, moved or removed on ${d}.`; }
  return '';
}

/**
 * HR-071 (decided 15 Dec 2026): leave on the dates a holiday change touches is counted again. Fewer days (a new holiday): the day is
 * given back on any open or approved request, the ledger follows, and a request left with no working day is cancelled. More days
 * (a holiday removed or moved away): pending requests are recounted; approved leave is not changed silently but listed for HR.
 */
async function recountLeave(req, dates, by) {
  dates = [...new Set(dates.filter(Boolean))].sort(); if (!dates.length) return { recounted: 0, cancelled: 0, review: [] };
  const leaves = await LeaveRequest.find({ status: { $in: ['Pending', 'Manager approved', 'Approved'] }, from: { $lte: dates[dates.length - 1] }, to: { $gte: dates[0] } });
  const out = { recounted: 0, cancelled: 0, review: [] };
  for (const l of leaves.filter(x => dates.some(d => x.from <= d && x.to >= d))) {
    const emp = await Employee.findById(l.employee); if (!emp) continue;
    const days = await SC.leaveDays(emp, l.type, l.from, l.to, l.halfDay);
    if (days === l.days) continue;
    const span = `${l.from}${l.to !== l.from ? ' to ' + l.to : ''}`;
    if (days > l.days && l.status === 'Approved') { out.review.push(`${l.requestId} (${emp.name}, ${span}: ${l.days} → ${days} day(s))`); continue; }
    const was = l.days, cancel = days === 0;
    await LeaveRequest.updateOne({ _id: l._id, status: l.status }, {
      $set: cancel ? { days: 0, status: 'Cancelled', cancelReason: 'Every day of it is now a holiday' } : { days },
      $push: { history: { by, action: cancel ? `Cancelled: every day is now a holiday (was ${was} day(s))` : `Recounted after a holiday change: ${was} → ${days} day(s)` } },
    });
    if (l.status === 'Approved') await require('../services/leaveLedger').follow(l.employee, l.from.slice(0, 4));
    await inbox.toEmployees([l.employee], { email: 'leave_cancelled', icon: 'calendar', text: cancel ? `Your ${l.type.toLowerCase()} (${span}) is cancelled: every day of it is now a holiday` : `Your ${l.type.toLowerCase()} (${span}) now counts ${days} day(s) instead of ${was}: the holiday list changed`, link: 'hr-leave' });
    if (cancel) out.cancelled++; else out.recounted++;
  }
  if (out.recounted || out.cancelled || out.review.length) await S.audit(req, 'Leave', `Holiday change: ${out.recounted} leave request(s) recounted, ${out.cancelled} cancelled${out.review.length ? `; approved leave to review: ${out.review.join(', ')}` : ''}`.slice(0, 590), 'HOLIDAY-RECOUNT');
  return out;
}
const recountText = r => [r.recounted ? `${r.recounted} leave request(s) recounted` : '', r.cancelled ? `${r.cancelled} cancelled (no working day left)` : '', r.review.length ? `Approved leave that now needs more days was not changed, review it: ${r.review.join(', ')}` : ''].filter(Boolean).join('; ');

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
  let items = await Holiday.find(f).sort({ date: 1, name: 1 }).lean();
  if (!isHR(req)) items = items.filter(h => SC.atOffice(h, me.office)); // and without holidays meant for other branches
  let optional = null;
  if (me) { const b = (await balanceFor(await Employee.findById(me._id).select('leaveOverrides dateOfJoining'), +year)).find(x => x.type === 'Optional holiday'); if (b) optional = { total: b.total, used: b.used, remaining: b.remaining }; }
  ok(res, { year, state, myState, states, offices: await officesOut(), items: items.map(out), optional });
};

async function readHoliday(req, b, partial, cur) {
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
  // HRM-009: branches of the chosen state; none = all of them. Moving a holiday to another state needs its branches chosen again
  const state = v.state || (cur && cur.state);
  if (b.offices !== undefined && !(Array.isArray(b.offices) && b.offices.length <= 200 && b.offices.every(o => typeof o === 'string'))) errs.push(['offices', 'Send the offices as a list of names']);
  else if (b.offices !== undefined) {
    const all = await Office.find({ state, active: true }, 'name nameKey').lean(), want = [...new Set(b.offices.map(o => T.clean(o, 80).toLowerCase()).filter(Boolean))], bad = want.filter(o => !all.some(x => x.nameKey === o));
    if (bad.length) errs.push(['offices', `Not an open office in ${state || 'this state'}: ${bad.join(', ')}`]);
    v.offices = all.filter(x => want.includes(x.nameKey)).map(x => x.name).sort();
  } else if (cur && state !== cur.state && (cur.offices || []).length) errs.push(['offices', `This holiday is only for ${cur.offices.join(', ')}. Choose the offices in ${state}.`]);
  else if (!partial) v.offices = [];
  return { v, errs };
}

/** Emails a holiday to everyone it applies to (active employees in that state and department). */
async function notifyHoliday(req, h) {
  const states = await SC.officeStates();
  const emps = await Employee.find({ isActive: true, status: { $ne: 'Exited' } }, 'office department workEmail user').lean();
  const who = emps.filter(e => SC.appliesTo(h, e, SC.stateOf(states, e.office)));
  const users = await User.find({ _id: { $in: who.map(e => e.user).filter(Boolean) }, isActive: true }, 'email').lean();
  const mail = new Map(users.map(u => [String(u._id), u.email]));
  const to = who.map(e => e.workEmail || mail.get(String(e.user))).filter(Boolean);
  const day = new Date(h.date + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const r = await sendNotice(to, `Holiday: ${h.name} on ${day}`, `${h.name} is a${h.type === 'Optional' ? 'n optional' : ''} holiday on ${day} for ${h.department === ALL_DEPTS ? 'all' : h.department} employees in ${h.offices && h.offices.length ? `the ${h.offices.join(', ')} office${h.offices.length > 1 ? 's' : ''}` : `${h.state} offices`}.${h.description ? '\n\n' + h.description : ''}${h.type === 'Optional' ? '\n\nApply for it as "Optional holiday" leave in Buvvas One.' : ''}`, undefined, { event: 'holiday' });
  if (r.sent) await Holiday.updateOne({ _id: h._id }, { $set: { lastNotifiedAt: new Date() } });
  await S.audit(req, 'Holidays', `Reminder for ${h.name} (${h.state}): ${r.sent} emailed${r.skipped ? `, ${r.skipped} not emailed (${r.reason})` : ''}`, h.holidayId);
  return { ...r, recipients: to.length };
}
const notifyText = r => r.sent ? `${r.sent} people emailed${r.skipped ? `; ${r.skipped} could not be emailed (${r.reason})` : ''}` : r.recipients ? `Nobody was emailed: ${r.reason}. ${r.recipients} people would have been notified.` : 'Nobody to notify: no active employee with an email address in this list.';

/** POST /api/holidays (HR, Admin) { name, date, type, state, allStates?, department?, description?, notify? } – allStates: true adds it
 *  to every state's list (any type: "All states" in the form), each copy for every office of that state */
exports.create = async (req, res) => {
  const b = req.body || {};
  const { v, errs } = await readHoliday(req, b, false);
  const all = b.allStates === true || b.allStates === 'true';
  if (errs.length && !(all && errs.length === 1 && errs[0][0] === 'state')) return T.bad(res, errs);
  if (all && Array.isArray(b.offices) && b.offices.length) return T.bad(res, [['offices', 'A holiday for every state is for every office; choose one state to limit it to some offices']]);
  const targets = all ? await listStates() : [v.state];
  if (!targets.length) return T.fail(res, 409, 'There is no office with a state yet. Add an office first.');
  const lk = await lockedDate([v.date]); if (lk) return T.fail(res, 409, lk);
  const added = [], skipped = [];
  for (const st of targets) {
    if (await Holiday.exists({ active: true, state: st, date: v.date, name: new RegExp('^' + T.esc(v.name) + '$', 'i') })) { skipped.push(st); continue; }
    const holidayId = 'H' + (await Counter.next('holiday', 100));
    try { added.push(await Holiday.create({ holidayId, ...v, state: st, createdBy: req.user._id, updatedBy: req.user._id })); }
    catch (e) { if (e.code === 11000) skipped.push(st); else throw e; }
  }
  if (!added.length) return T.fail(res, 409, `${v.name} on ${v.date} is already in the ${skipped.join(', ')} list. Edit it to change its offices.`);
  await S.audit(req, 'Holidays', `Added ${v.type.toLowerCase()} holiday ${v.name} on ${v.date} to the ${added.map(h => h.state).join(', ')} list${added.length > 1 ? 's' : ''}${v.department !== ALL_DEPTS ? ` (${v.department} only)` : ''}${v.offices && v.offices.length ? ` (${v.offices.join(', ')} only)` : ''}`.slice(0, 590), added[0].holidayId);
  let note = '';
  if (b.notify === true || b.notify === 'yes' || b.notify === 'true') { const rs = []; for (const h of added) rs.push(await notifyHoliday(req, h)); const sum = rs.reduce((a, r) => ({ sent: a.sent + r.sent, skipped: a.skipped + r.skipped, recipients: a.recipients + r.recipients, reason: a.reason || r.reason }), { sent: 0, skipped: 0, recipients: 0, reason: '' }); note = ' ' + notifyText(sum) + '.'; }
  const rc = recountText(await recountLeave(req, [v.date], await S.actorName(req)));
  ok(res, { message: `${v.name} added${added.length > 1 ? ` to ${added.length} state lists` : ''}${skipped.length ? ` (already in ${skipped.join(', ')})` : ''}.${note}${rc ? ' ' + rc + '.' : ''}`, items: added.map(out) }, 201);
};

async function loadHoliday(req, res) {
  const h = await Holiday.findOne({ holidayId: String(req.params.holidayId || '').toUpperCase(), active: true });
  if (!h) { T.fail(res, 404, 'Holiday not found'); return null; }
  return h;
}

/** PUT /api/holidays/:holidayId (HR, Admin) { name?, date?, type?, state?, department?, description? } */
exports.update = async (req, res) => {
  const h = await loadHoliday(req, res); if (!h) return;
  const { v, errs } = await readHoliday(req, req.body || {}, true, h);
  if (errs.length) return T.bad(res, errs);
  const changed = Object.entries(v).filter(([k, x]) => (k === 'offices' ? JSON.stringify([...(h.offices || [])].sort()) !== JSON.stringify(x) : (h[k] || '') !== x)).map(([k]) => k);
  if (!changed.length) return ok(res, { message: 'Nothing changed', item: out(h) });
  const oldDate = h.date, lk = await lockedDate([h.date, v.date]); if (lk) return T.fail(res, 409, lk);
  const next = { name: h.name, date: h.date, state: h.state, ...v };
  if (await Holiday.exists({ _id: { $ne: h._id }, active: true, state: next.state, date: next.date, name: new RegExp('^' + T.esc(next.name) + '$', 'i') })) return T.fail(res, 409, `${next.name} on ${next.date} is already in the ${next.state} list.`);
  Object.assign(h, v); h.updatedBy = req.user._id;
  await h.save();
  await S.audit(req, 'Holidays', `Edited holiday ${h.name} on ${h.date} (${h.state})`, h.holidayId, changed);
  const rc = recountText(await recountLeave(req, [oldDate, h.date], await S.actorName(req)));
  ok(res, { message: `${h.name} updated${rc ? '. ' + rc : ''}`, item: out(h) });
};

/** DELETE /api/holidays/:holidayId (HR, Admin) – removes it from the list; the record is kept for the audit trail */
exports.remove = async (req, res) => {
  const h = await loadHoliday(req, res); if (!h) return;
  const lk = await lockedDate([h.date]); if (lk) return T.fail(res, 409, lk);
  await Holiday.updateOne({ _id: h._id, active: true }, { $set: { active: false, removedAt: new Date(), removedBy: req.user._id } });
  await S.audit(req, 'Holidays', `Removed holiday ${h.name} (${h.date}) from the ${h.state} list`, h.holidayId);
  const rc = recountText(await recountLeave(req, [h.date], await S.actorName(req)));
  ok(res, { message: `${h.name} removed${rc ? '. ' + rc : ''}` });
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
  return offices.map(o => ({ name: o.name, state: o.state, city: o.city || '', address: o.address || '', active: o.active, employees: n.get(o.nameKey) || 0,
    lat: Number.isFinite(o.lat) ? o.lat : null, lng: Number.isFinite(o.lng) ? o.lng : null, radius: o.radius || 200 }));
}

/** GET /api/offices */
exports.listOffices = async (req, res) => ok(res, { items: await officesOut(), states: STATES });

/** POST /api/offices (HR, Admin) { name, state } */
exports.createOffice = async (req, res) => {
  await SC.ensureOffices();
  const b = req.body || {}, name = T.clean(b.name, 80), errs = [];
  if (name.length < 2) errs.push(['name', 'Give the office a name']);
  if (!STATES.includes(b.state)) errs.push(['state', 'Choose the state the office is in']);
  const geo = officeGeo(b, {}); if (geo.err) errs.push(...geo.err);
  if (errs.length) return T.bad(res, errs);
  const g = Object.fromEntries(Object.entries(geo.set || {}).filter(([, v]) => v !== null));
  try { await Office.create({ name, state: b.state, city: T.clean(b.city, 80), address: T.clean(b.address, 300), ...g, createdBy: req.user._id }); }
  catch (e) { if (e.code === 11000) return T.bad(res, [['name', 'An office with this name already exists']]); throw e; }
  await SC.syncMasters();
  await S.audit(req, 'Holidays', `Added office ${name} (${b.state})`, name);
  ok(res, { message: `${name} added. It follows the ${b.state} holiday list.` }, 201);
};

/** PUT /api/offices/:name (HR, Admin) { state?, active? } */
/** { lat, lng, radius } from the request: both coordinates or neither (''/null clears them); radius 20–5000 m. → { set, err } */
function officeGeo(b, o) {
  const set = {}, err = [], has = k => b[k] !== undefined, num = v => (v === '' || v === null ? null : Number(v));
  if (has('lat') || has('lng')) {
    const lat = num(has('lat') ? b.lat : o.lat), lng = num(has('lng') ? b.lng : o.lng);
    if ((lat === null) !== (lng === null)) err.push(['lat', 'Give both latitude and longitude, or neither']);
    else if (lat !== null && !(Number.isFinite(lat) && lat >= -90 && lat <= 90 && Number.isFinite(lng) && lng >= -180 && lng <= 180)) err.push(['lat', 'Latitude -90 to 90 and longitude -180 to 180']);
    else { set.lat = lat === null ? null : Math.round(lat * 1e6) / 1e6; set.lng = lng === null ? null : Math.round(lng * 1e6) / 1e6; }
  }
  if (has('radius') && b.radius !== '') { const r = Number(b.radius); if (!(Number.isInteger(r) && r >= 20 && r <= 5000)) err.push(['radius', 'Office radius: 20 to 5000 metres']); else set.radius = r; }
  return err.length ? { err } : { set };
}

exports.updateOffice = async (req, res) => {
  await SC.ensureOffices();
  const o = await Office.findOne({ nameKey: String(req.params.name || '').trim().toLowerCase() });
  if (!o) return T.fail(res, 404, 'Office not found');
  const b = req.body || {}, errs = [];
  if (b.state !== undefined && !STATES.includes(b.state)) errs.push(['state', 'Choose a state']);
  if (b.active !== undefined && typeof b.active !== 'boolean') errs.push(['active', 'active must be true or false']);
  const newName = b.name !== undefined ? T.clean(b.name, 80) : undefined;
  if (newName !== undefined && newName.length < 2) errs.push(['name', 'Give the office a name']);
  if (errs.length) return T.bad(res, errs);
  if (newName && newName.toLowerCase() !== o.nameKey && await Office.exists({ nameKey: newName.toLowerCase() })) return T.bad(res, [['name', 'An office with this name already exists']]);
  // HR-126: at least one office stays open
  if (b.active === false && o.active && (await Office.countDocuments({ active: true })) <= 1) return T.fail(res, 409, 'This is the only open office. Add or reopen another office first.');
  if (b.active === false && await Employee.exists({ isActive: true, status: { $ne: 'Exited' }, office: new RegExp('^' + T.esc(o.name) + '$', 'i') })) return T.fail(res, 409, `People still work at ${o.name}. Move them first.`);
  // a branch holiday belongs to its state's list: moving the office would silently drop it
  if (b.state !== undefined && b.state !== o.state) { const n = await Holiday.countDocuments({ active: true, offices: o.name, date: { $gte: T.today() } }); if (n) return T.fail(res, 409, `${o.name} has ${n} holiday(s) of its own in the ${o.state} list. Change or remove them first.`); }
  const changed = [];
  if (b.state !== undefined && b.state !== o.state) { o.state = b.state; changed.push('state'); }
  if (b.active !== undefined && b.active !== o.active) { o.active = b.active; changed.push('active'); }
  for (const k of ['city', 'address']) if (b[k] !== undefined) { const v = T.clean(b[k], k === 'city' ? 80 : 300); if (v !== (o[k] || '')) { o[k] = v; changed.push(k); } }
  // decided 26 Dec 2026: the office's own location and radius for Office check-ins (empty latitude and longitude = not checked)
  { const geo = officeGeo(b, o); if (geo.err) return T.bad(res, geo.err); for (const [k, v] of Object.entries(geo.set)) { if ((o[k] ?? null) !== v) { o[k] = v === null ? undefined : v; changed.push(k); } } }
  const oldName = o.name;
  if (newName && newName !== o.name) { o.name = newName; changed.push('name'); }
  if (!changed.length) return ok(res, { message: 'Nothing changed' });
  await o.save();
  if (changed.includes('name')) {
    // people, openings and joiners keep the office by name: they move with the rename
    const rx = new RegExp('^' + T.esc(oldName) + '$', 'i');
    const [emps] = await Promise.all([
      Employee.updateMany({ office: rx }, { $set: { office: o.name } }),
      require('../models/RecruitmentJob').updateMany({ location: rx }, { $set: { location: o.name } }),
      require('../models/Onboarding').updateMany({ location: rx }, { $set: { location: o.name } }),
      Holiday.updateMany({ offices: oldName }, { $set: { 'offices.$': o.name } }),
      // HR-126 (29 Dec): biometric devices and announcements to this office follow the rename too
      require('../models/BiometricDevice').updateMany({ office: rx }, { $set: { office: o.name } }),
      require('../models/Announcement').updateMany({ audience: new RegExp('^Office: ' + T.esc(oldName) + '$', 'i') }, { $set: { audience: 'Office: ' + o.name } }),
    ]);
    await S.audit(req, 'Holidays', `Renamed office ${oldName} to ${o.name} (${emps.modifiedCount} employee record(s) moved with it)`, o.name, ['name']);
  }
  await SC.syncMasters();
  // the audit names every change (city, address, location … not only state and open/closed)
  const what = changed.filter(k => k !== 'name').map(k => k === 'state' ? `now in ${o.state}` : k === 'active' ? (o.active ? 'reopened' : 'closed') : k === 'lat' || k === 'lng' ? 'check-in location' : k === 'radius' ? `radius ${o.radius} m` : `${k} ${o[k] || '(cleared)'}`);
  if (what.length) await S.audit(req, 'Holidays', `Office ${o.name}: ${[...new Set(what)].join(', ')}`, o.name, changed);
  ok(res, { message: `${o.name} updated` });
};
