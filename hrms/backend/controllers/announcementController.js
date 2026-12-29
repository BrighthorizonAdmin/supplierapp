/**
 * Announcements.
 *
 *   ADMIN, HR          publish, edit, pin, delete; see every announcement and who has read it
 *   MANAGER, EMPLOYEE  only announcements for the whole company or their own department; mark them as read
 *
 * The audience check is done here on every request, so an announcement never reaches someone outside its audience.
 */
const Announcement = require('../models/Announcement');
const AnnouncementRead = require('../models/AnnouncementRead');
const Employee = require('../models/Employee');
const User = require('../models/User');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const { isHR, selfEmployee } = require('../services/employeeAccess');
const { sendNotice } = require('../services/notify');
const { CATEGORIES, ALL } = Announcement;

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const ACTIVE_EMP = { isActive: true, status: { $ne: 'Exited' } };

/** Audiences this request may see: everything for HR/Admin, else the whole company plus their own department. */
async function audiences(req) {
  if (isHR(req)) return null;
  const me = await selfEmployee(req);
  return me ? [ALL, me.department, OFFICE + me.office] : [ALL];
}

/** Active employees an audience reaches (for "Seen by X of Y" and email). */
const OFFICE = 'Office: ';
const audienceFilter = aud => ({ ...ACTIVE_EMP, ...(aud === ALL ? {} : aud.startsWith(OFFICE) ? { office: new RegExp('^' + T.esc(aud.slice(OFFICE.length)) + '$', 'i') } : { department: aud }) });

async function stats(list) {
  const out = new Map();
  for (const a of list) {
    const emps = await Employee.find(audienceFilter(a.audience), '_id').lean();
    const ids = emps.map(e => e._id);
    const seen = await AnnouncementRead.countDocuments({ announcement: a._id, employee: { $in: ids } });
    out.set(String(a._id), { seen, total: ids.length });
  }
  return out;
}

function out(a, read, st) {
  return {
    id: a.annId, title: a.title, category: a.category, audience: a.audience, body: a.body, by: a.authorName || '', date: a.createdAt.toLocaleDateString('en-CA'),
    pinned: a.pinned, edited: !!a.editedAt, read: !!read, ...(st ? { seenBy: st.seen, audienceSize: st.total } : {}),
  };
}

/**
 * GET /api/announcements/celebrations – HR-107 (decided 17 Dec 2026): today's and the next 6 days' work anniversaries of
 * colleagues (same department or office; HR/Admin: everyone) and birthdays – only your own, or everyone's for HR/Admin.
 * Never the year of birth or an age.
 */
exports.celebrations = async (req, res) => {
  const { onDay } = require('../services/celebrate'), hr = isHR(req), me = await selfEmployee(req), today = T.today();
  const days = Array.from({ length: 7 }, (_, i) => T.addDays(today, i));
  const f = hr ? ACTIVE_EMP : { ...ACTIVE_EMP, ...(me ? { $or: [{ department: me.department }, { office: me.office }, { _id: me._id }] } : { _id: null }) };
  const emps = await Employee.find(f, 'employeeId name department office dateOfJoining personal.dob').lean(), items = [];
  for (const e of emps) {
    const mine = !!(me && me._id.equals(e._id)), doj = e.dateOfJoining ? new Date(e.dateOfJoining).toISOString().slice(0, 10) : '';
    const dob = (hr || mine) && e.personal && /^\d{4}-\d{2}-\d{2}/.test(String(e.personal.dob || '')) ? String(e.personal.dob).slice(0, 10) : '';
    for (const d of days) {
      if (doj && +doj.slice(0, 4) < +d.slice(0, 4) && onDay(doj.slice(5, 10), d)) items.push({ kind: 'anniversary', date: d, employeeId: e.employeeId, name: e.name, department: e.department, years: +d.slice(0, 4) - +doj.slice(0, 4), me: mine });
      if (dob && onDay(dob.slice(5, 10), d)) items.push({ kind: 'birthday', date: d, employeeId: e.employeeId, name: e.name, department: e.department, me: mine });
    }
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  ok(res, { today, items });
};

/** GET /api/announcements?category=&audience=&q=&unread=true&page=&limit= */
exports.list = async (req, res) => {
  const q = req.query, aud = await audiences(req), f = { active: true };
  if (aud) f.audience = { $in: aud };
  if (q.audience) { const a = T.clean(q.audience, 60); if (aud && !aud.includes(a)) return ok(res, { items: [], pagination: T.pageMeta(T.page(q), 0) }); f.audience = a; }
  if (q.category && CATEGORIES.includes(q.category)) f.category = q.category;
  if (q.q) { const rx = new RegExp(T.esc(T.clean(q.q, 60)), 'i'); f.$or = [{ title: rx }, { body: rx }]; }
  const myReads = new Set((await AnnouncementRead.find({ user: req.user._id }, 'announcement').lean()).map(r => String(r.announcement)));
  if (q.unread === 'true') f._id = { $nin: [...myReads] };
  const pg = T.page(q);
  const [total, rows] = await Promise.all([Announcement.countDocuments(f), Announcement.find(f).sort({ pinned: -1, createdAt: -1 }).skip(pg.skip).limit(pg.limit).lean()]);
  const st = isHR(req) ? await stats(rows) : null;
  ok(res, { items: rows.map(a => out(a, myReads.has(String(a._id)), st && st.get(String(a._id)))), unread: await Announcement.countDocuments({ ...(aud ? { audience: { $in: aud } } : {}), active: true, _id: { $nin: [...myReads] } }), pagination: T.pageMeta(pg, total) });
};

/** Loads an announcement this request may see; others get 404, as if it did not exist. */
async function load(req, res) {
  const a = await Announcement.findOne({ annId: String(req.params.annId || '').toUpperCase(), active: true });
  const aud = await audiences(req);
  if (!a || (aud && !aud.includes(a.audience))) { T.fail(res, 404, 'Announcement not found'); return null; }
  return a;
}

/** GET /api/announcements/:annId */
exports.getOne = async (req, res) => {
  const a = await load(req, res); if (!a) return;
  const read = await AnnouncementRead.exists({ announcement: a._id, user: req.user._id });
  const st = isHR(req) ? (await stats([a])).get(String(a._id)) : null;
  ok(res, { item: out(a, read, st) });
};

async function readBody(b, partial) {
  const errs = [], v = {};
  if (!partial || b.title !== undefined) { v.title = T.clean(b.title, 150); if (v.title.length < 3) errs.push(['title', 'Give the announcement a title']); }
  if (!partial || b.category !== undefined) { v.category = b.category || 'General'; if (!CATEGORIES.includes(v.category)) errs.push(['category', `Category must be one of: ${CATEGORIES.join(', ')}`]); }
  if (!partial || b.audience !== undefined) {
    v.audience = T.clean(b.audience, 60) || ALL;
    const ms = await S.getMasters();
    if (v.audience !== ALL && !ms.departments.includes(v.audience) && !(v.audience.startsWith(OFFICE) && ms.offices.includes(v.audience.slice(OFFICE.length)))) errs.push(['audience', 'Choose All company, a department or an office']);
  }
  if (!partial || b.body !== undefined) { v.body = String(b.body == null ? '' : b.body).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, 4000); if (v.body.length < 3) errs.push(['body', 'Write the message']); }
  if (b.pinned !== undefined) v.pinned = b.pinned === true || b.pinned === 'true' || b.pinned === 'yes';
  return { v, errs };
}

/** Emails the audience (only when NOTIFY_EMAIL_ENABLED=true). */
async function emailAudience(req, a) {
  const emps = await Employee.find(audienceFilter(a.audience), 'workEmail user').lean();
  const users = await User.find({ _id: { $in: emps.map(e => e.user).filter(Boolean) }, isActive: true }, 'email').lean();
  const mail = new Map(users.map(u => [String(u._id), u.email]));
  const to = emps.map(e => e.workEmail || mail.get(String(e.user))).filter(Boolean);
  const r = await sendNotice(to, `${a.category}: ${a.title}`, `${a.body}\n\n— ${a.authorName}, Buvvas One`, undefined, { event: 'announcement', composedBy: { user: req.user && req.user._id, name: a.authorName || '' } });
  await S.audit(req, 'Announcements', `Emailed "${a.title}": ${r.sent} sent${r.skipped ? `, ${r.skipped} not sent (${r.reason})` : ''}`, a.annId);
  return r.sent ? ` ${r.sent} people emailed.` : to.length ? ` Nobody was emailed: ${r.reason}. Everyone in the audience sees it in the app.` : '';
}

/** POST /api/announcements (HR, Admin) { title, category, audience, body, pinned?, notify? } */
exports.create = async (req, res) => {
  const b = req.body || {}, { v, errs } = await readBody(b, false);
  if (errs.length) return T.bad(res, errs);
  const by = await S.actorName(req), annId = 'A' + (await Counter.next('announcement', 100));
  const a = await Announcement.create({ annId, ...v, pinned: !!v.pinned, author: req.user._id, authorName: by });
  // the author has seen it
  const me = await selfEmployee(req);
  await AnnouncementRead.updateOne({ announcement: a._id, user: req.user._id }, { $setOnInsert: { employee: me ? me._id : undefined, readAt: new Date() } }, { upsert: true });
  await S.audit(req, 'Announcements', `Published "${a.title}" to ${a.audience}`, annId);
  const note = b.notify === true || b.notify === 'true' || b.notify === 'yes' ? await emailAudience(req, a) : '';
  ok(res, { message: `Announcement published to ${a.audience === ALL ? 'the whole company' : a.audience.startsWith(OFFICE) ? 'the ' + a.audience.slice(OFFICE.length) + ' office' : a.audience}.${note}`, id: annId }, 201);
};

/** PUT /api/announcements/:annId (HR, Admin) { title?, category?, audience?, body? } */
exports.update = async (req, res) => {
  const a = await load(req, res); if (!a) return;
  const { v, errs } = await readBody(req.body || {}, true);
  delete v.pinned; // pinning has its own endpoint
  if (errs.length) return T.bad(res, errs);
  const changed = Object.keys(v).filter(k => a[k] !== v[k]);
  if (!changed.length) return ok(res, { message: 'Nothing changed' });
  Object.assign(a, v, { editedAt: new Date(), updatedBy: req.user._id });
  await a.save();
  await S.audit(req, 'Announcements', `Edited "${a.title}"`, a.annId, changed);
  ok(res, { message: 'Announcement updated' });
};

/** POST /api/announcements/:annId/pin (HR, Admin) { pinned: true|false } */
exports.pin = async (req, res) => {
  const a = await load(req, res); if (!a) return;
  const pinned = (req.body || {}).pinned;
  if (typeof pinned !== 'boolean') return T.bad(res, [['pinned', 'pinned must be true or false']]);
  if (a.pinned === pinned) return ok(res, { message: pinned ? 'Already pinned' : 'Not pinned' });
  await Announcement.updateOne({ _id: a._id }, { $set: { pinned, updatedBy: req.user._id } });
  await S.audit(req, 'Announcements', `${pinned ? 'Pinned' : 'Unpinned'} "${a.title}"`, a.annId);
  ok(res, { message: pinned ? 'Pinned to the top' : 'Unpinned' });
};

/** DELETE /api/announcements/:annId (HR, Admin) – hidden from everyone; the record and read history are kept */
exports.remove = async (req, res) => {
  const a = await load(req, res); if (!a) return;
  await Announcement.updateOne({ _id: a._id, active: true }, { $set: { active: false, deletedAt: new Date(), deletedBy: req.user._id } });
  await S.audit(req, 'Announcements', `Deleted "${a.title}"`, a.annId);
  ok(res, { message: 'Announcement deleted' });
};

/** POST /api/announcements/read { ids: ["A101", …] } – marks what the user can see as read; anything else is ignored */
exports.markRead = async (req, res) => {
  const ids = Array.isArray((req.body || {}).ids) ? req.body.ids.slice(0, 200).map(x => String(x).toUpperCase()) : [];
  if (!ids.length) return T.bad(res, [['ids', 'Send the announcement IDs to mark as read']]);
  const aud = await audiences(req), me = await selfEmployee(req);
  const list = await Announcement.find({ annId: { $in: ids }, active: true, ...(aud ? { audience: { $in: aud } } : {}) }, '_id').lean();
  let marked = 0;
  for (const a of list) {
    const r = await AnnouncementRead.updateOne({ announcement: a._id, user: req.user._id }, { $setOnInsert: { employee: me ? me._id : undefined, readAt: new Date() } }, { upsert: true });
    marked += r.upsertedCount || 0;
  }
  ok(res, { message: marked ? `${marked} marked as read` : 'Nothing new', marked, ignored: ids.length - list.length });
};

/** GET /api/announcements/:annId/reads (HR, Admin) – who in the audience has read it and who has not */
exports.reads = async (req, res) => {
  const a = await load(req, res); if (!a) return;
  const emps = await Employee.find(audienceFilter(a.audience), 'employeeId name department').sort({ name: 1 }).lean();
  const reads = await AnnouncementRead.find({ announcement: a._id, employee: { $in: emps.map(e => e._id) } }).lean();
  const at = new Map(reads.map(r => [String(r.employee), r.readAt]));
  ok(res, {
    id: a.annId, audience: a.audience, seenBy: reads.length, audienceSize: emps.length,
    read: emps.filter(e => at.has(String(e._id))).map(e => ({ employeeId: e.employeeId, name: e.name, department: e.department, readAt: at.get(String(e._id)) })),
    notRead: emps.filter(e => !at.has(String(e._id))).map(e => ({ employeeId: e.employeeId, name: e.name, department: e.department })),
  });
};
