/**
 * Users & access (Admin only): logins, roles, invitations, sessions, the role permission matrix and the session policy.
 *
 *   - Roles are only ADMIN, HR, MANAGER, EMPLOYEE. Only Admin assigns them, and nobody can change their own role.
 *   - The last active Admin cannot be demoted, deactivated or removed.
 *   - A deactivated login is signed out everywhere at once. A role change ends that person's sessions.
 *   - The permission matrix can only switch a role's access to a module off (or back on to the approved policy); it can never
 *     give a role more than the policy allows, and Admin's own access is fixed.
 *   - Passwords and password hashes are never returned. Every change is audit-logged.
 */
const crypto = require('crypto');
const User = require('../models/User');
const Employee = require('../models/Employee');
const Session = require('../models/Session');
const AuditLog = require('../models/AuditLog');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const { getSecurity } = require('../services/security');
const { revokeSession, revokeAllForUser } = require('../services/session');
const { sendNotice } = require('../services/notify');
const { loginStaysOff } = require('../services/userInvite');
const { clearCache } = require('../middleware/moduleGate');
const { ROLES, MODULES } = require('../config/permissions');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const device = ua => {
  const s = String(ua || '');
  if (/PostmanRuntime|newman|node|undici|curl/i.test(s)) return 'API client';
  const b = /Edg\//.test(s) ? 'Edge' : /Chrome\//.test(s) ? 'Chrome' : /Firefox\//.test(s) ? 'Firefox' : /Safari\//.test(s) ? 'Safari' : 'Browser';
  const o = /Windows/.test(s) ? 'Windows' : /Android/.test(s) ? 'Android' : /iPhone|iPad/.test(s) ? 'iOS' : /Mac OS/.test(s) ? 'macOS' : /Linux/.test(s) ? 'Linux' : '';
  return o ? `${b} on ${o}` : b;
};
const activeAdmins = () => User.countDocuments({ role: 'ADMIN', isActive: true });

async function loadUser(req, res) {
  const id = String(req.params.userId || '');
  const u = S.isObjectId(id) ? await User.findById(id) : null;
  if (!u) { T.fail(res, 404, 'User not found'); return null; }
  return u;
}

/* ───────────── users ───────────── */

/** GET /api/access/users?q=&role=&status=active|deactivated|invited&page=&limit= */
exports.listUsers = async (req, res) => {
  const q = req.query, f = {};
  if (q.role && ROLES.includes(q.role)) f.role = q.role;
  if (q.status === 'active') f.isActive = true; else if (q.status === 'deactivated') f.isActive = false; else if (q.status === 'invited') { f.invitedAt = { $exists: true }; f.lastLoginAt = { $exists: false }; }
  if (q.q) { const rx = new RegExp(T.esc(T.clean(q.q, 60)), 'i'); f.$or = [{ name: rx }, { email: rx }]; }
  const pg = T.page(q);
  const [total, users] = await Promise.all([User.countDocuments(f), User.find(f).sort({ name: 1 }).skip(pg.skip).limit(pg.limit)]);
  const emps = new Map((await Employee.find({ user: { $in: users.map(u => u._id) } }, 'user employeeId name department').lean()).map(e => [String(e.user), e]));
  const sess = new Map((await Session.aggregate([{ $match: { user: { $in: users.map(u => u._id) }, revokedAt: null, expiresAt: { $gt: new Date() } } }, { $group: { _id: '$user', n: { $sum: 1 } } }])).map(s => [String(s._id), s.n]));
  ok(res, {
    items: users.map(u => { const e = emps.get(String(u._id)); return {
      id: String(u._id), name: u.name, email: u.email, role: u.role, roles: u.availableRoles(), isActive: u.isActive,
      employeeId: e ? e.employeeId : '', department: e ? e.department : '', lastLoginAt: u.lastLoginAt || null, invited: !!u.invitedAt && !u.lastLoginAt,
      activeSessions: sess.get(String(u._id)) || 0, me: u._id.equals(req.user._id), createdAt: u.createdAt,
    }; }),
    pagination: T.pageMeta(pg, total), roles: ROLES,
  });
};

/** POST /api/access/users/invite { email, role, employeeId?, name? } – a login through the existing sign-in system */
exports.invite = async (req, res) => {
  const b = req.body || {}, email = T.clean(b.email, 254).toLowerCase(), role = b.role, errs = [];
  if (!EMAIL_RX.test(email)) errs.push(['email', 'Give a valid work email']);
  if (!ROLES.includes(role)) errs.push(['role', 'Role must be ADMIN, HR, MANAGER or EMPLOYEE']);
  let emp = null;
  if (b.employeeId) {
    emp = await Employee.findOne({ employeeId: String(b.employeeId).toUpperCase(), isActive: true });
    if (!emp) errs.push(['employeeId', 'Employee not found']); else if (emp.user) errs.push(['employeeId', `${emp.name} already has a login`]);
  }
  const name = emp ? emp.name : T.clean(b.name, 100);
  if (!emp && name.length < 2) errs.push(['name', 'Give the person\'s name, or pick their employee record']);
  if (errs.length) return T.bad(res, errs);
  if (await User.exists({ email })) return T.fail(res, 409, 'A login with this email already exists.');
  // a random password nobody sees: the person sets their own with "Forgot password" (the existing code flow)
  let u;
  try { u = await User.create({ name, email, role, password: crypto.randomBytes(24).toString('base64url') + 'Aa1!', invitedAt: new Date(), invitedBy: req.user._id }); }
  catch (e) { if (e.code === 11000) return T.fail(res, 409, 'A login with this email already exists.'); throw e; }
  if (emp) await Employee.updateOne({ _id: emp._id, user: { $exists: false } }, { $set: { user: u._id } });
  const mail = await sendNotice([email], 'Your Buvvas One account', `Hello ${name},\n\nAn account has been created for you in Buvvas One (${role}).\nTo set your password, open the sign-in page, choose "Forgot password" and enter this email address.\n\n— Admin`, undefined, { event: 'account_invite' });
  await S.audit(req, 'Access', `Invited ${name} <${email}> as ${role}${emp ? ` (linked to ${emp.employeeId})` : ''}`, email);
  ok(res, { message: `${name} invited as ${role}. ${mail.sent ? 'An invite email was sent.' : `No email was sent (${mail.reason}): tell them to use "Forgot password" on the sign-in page.`}`, id: String(u._id) }, 201);
};

/** PUT /api/access/users/:userId { name } */
exports.updateUser = async (req, res) => {
  const u = await loadUser(req, res); if (!u) return;
  const name = T.clean((req.body || {}).name, 100);
  if (name.length < 2) return T.bad(res, [['name', 'Give the name']]);
  if (name === u.name) return ok(res, { message: 'Nothing changed' });
  const was = u.name; u.name = name; await u.save();
  await S.audit(req, 'Access', `Renamed the login ${was} → ${name}`, u.email);
  ok(res, { message: 'Saved' });
};

/** PUT /api/access/users/:userId/role { role } – Admin assigns; never your own; the last active Admin stays Admin */
exports.setRole = async (req, res) => {
  const u = await loadUser(req, res); if (!u) return;
  const role = (req.body || {}).role;
  if (!ROLES.includes(role)) return T.bad(res, [['role', 'Role must be ADMIN, HR, MANAGER or EMPLOYEE']]);
  if (u._id.equals(req.user._id)) return T.fail(res, 403, 'You cannot change your own role. Ask another Admin.');
  if (u.role === role) return ok(res, { message: `${u.name} is already ${role}` });
  if (u.role === 'ADMIN' && u.isActive && (await activeAdmins()) <= 1) return T.fail(res, 409, 'This is the last active Admin.');
  const was = u.role; u.role = role;
  if (u.allowedRoles && u.allowedRoles.length) u.allowedRoles = u.allowedRoles.filter(r => r !== was);
  await u.save();
  // the new role applies from the next sign-in; sessions with the old role end now
  await revokeAllForUser(u._id, 'role changed');
  await S.audit(req, 'Access', `Changed the role of ${u.name} from ${was} to ${role} (signed out everywhere)`, u.email, ['role']);
  ok(res, { message: `${u.name} is now ${role}. Their open sessions were ended.` });
};

/**
 * PUT /api/access/users/:userId/employee { employeeId } – links a login to an employee record, moves it, or removes the link (null).
 * The link decides whose profile, leave and payslips the person sees and that they cannot approve their own requests, so nobody
 * changes their own, and the person is signed out to start again with the right record.
 */
exports.setEmployee = async (req, res) => {
  const u = await loadUser(req, res); if (!u) return;
  if (u._id.equals(req.user._id)) return T.fail(res, 403, 'You cannot change your own link. Ask another Admin.');
  const v = (req.body || {}).employeeId;
  if (v !== null && !(typeof v === 'string' && T.EMP_ID_RX.test(v.trim().toUpperCase()))) return T.bad(res, [['employeeId', 'Choose an employee, or null to remove the link']]);
  const was = await Employee.findOne({ user: u._id }, 'employeeId name').lean(), emp = v === null ? null : await Employee.findOne({ employeeId: v.trim().toUpperCase() }, 'employeeId name user isActive status').lean();
  if (v !== null) {
    if (!emp) return T.bad(res, [['employeeId', 'Employee not found']]);
    if (was && was._id.equals(emp._id)) return ok(res, { message: 'Nothing changed' });
    if (emp.isActive === false || emp.status === 'Exited') return T.fail(res, 409, `${emp.name} is ${emp.status === 'Exited' ? 'no longer with the company' : 'deactivated'}.`);
    if (emp.user) return T.fail(res, 409, `${emp.name} already has a login. Remove that link first.`);
  } else if (!was) return ok(res, { message: 'Nothing changed' });
  if (was) await Employee.updateOne({ _id: was._id, user: u._id }, { $unset: { user: 1 } });
  if (emp) {
    let done = null;
    try { done = await Employee.updateOne({ _id: emp._id, user: null }, { $set: { user: u._id } }); } catch (e) { if (e.code !== 11000) throw e; }
    if (!done || !done.modifiedCount) { // someone else linked one of the two just now: put the old link back
      if (was) await Employee.updateOne({ _id: was._id, user: null }, { $set: { user: u._id } }).catch(() => {});
      return T.fail(res, 409, 'This link was changed by someone else just now. Reload and try again.');
    }
  }
  // the login keeps a copy of the employee ID (unique): clear an old copy elsewhere, then follow the link
  if (emp) await User.updateMany({ _id: { $ne: u._id }, employeeId: emp.employeeId }, { $unset: { employeeId: 1 } });
  await User.updateOne({ _id: u._id }, emp ? { $set: { employeeId: emp.employeeId } } : { $unset: { employeeId: 1 } });
  await revokeAllForUser(u._id, 'employee link changed');
  await S.audit(req, 'Access', `${emp ? `Linked the login ${u.email} to ${emp.name} (${emp.employeeId})` : `Removed the link of the login ${u.email}`}${was ? `; it was linked to ${was.name} (${was.employeeId})` : ''}`, u.email, ['employee']);
  ok(res, { message: emp ? `${u.name}'s login is now linked to ${emp.name} (${emp.employeeId}). They have to sign in again.` : `${u.name}'s login is no longer linked to an employee` });
};

/** POST /api/access/users/:userId/deactivate | activate */
exports.setActive = active => async (req, res) => {
  const u = await loadUser(req, res); if (!u) return;
  if (u._id.equals(req.user._id)) return T.fail(res, 409, 'You cannot deactivate your own login.');
  if (!active && u.role === 'ADMIN' && u.isActive && (await activeAdmins()) <= 1) return T.fail(res, 409, 'This is the last active Admin.');
  if (u.isActive === active) return ok(res, { message: `${u.name} is already ${active ? 'active' : 'deactivated'}` });
  if (active) { const why = await loginStaysOff(u._id); if (why) return T.fail(res, 409, why); } // HRM-002
  u.isActive = active; await u.save();
  if (!active) await revokeAllForUser(u._id, 'account deactivated');
  await S.audit(req, 'Access', `${active ? 'Activated' : 'Deactivated'} the login of ${u.name}${active ? '' : ' (signed out everywhere)'}`, u.email);
  ok(res, { message: `${u.name} ${active ? 'activated' : 'deactivated and signed out everywhere'}` });
};

/** DELETE /api/access/users/:userId – only an invitation that was never used; anyone who has signed in is deactivated instead */
exports.removeUser = async (req, res) => {
  const u = await loadUser(req, res); if (!u) return;
  if (u._id.equals(req.user._id)) return T.fail(res, 409, 'You cannot remove your own login.');
  if (u.lastLoginAt || !u.invitedAt || (await Session.exists({ user: u._id }))) return T.fail(res, 409, `${u.name} has signed in before. Deactivate the login instead; it keeps their history.`);
  await Employee.updateOne({ user: u._id }, { $unset: { user: 1 } });
  await User.deleteOne({ _id: u._id });
  await S.audit(req, 'Access', `Removed the unused invitation of ${u.name} <${u.email}>`, u.email);
  ok(res, { message: `Invitation for ${u.name} removed` });
};

/** GET /api/access/users/:userId/activity – sign-ins, sessions and audit entries by or about this login */
exports.activity = async (req, res) => {
  const u = await loadUser(req, res); if (!u) return;
  const [logs, sessions] = await Promise.all([
    AuditLog.find({ $or: [{ actor: u._id }, { target: u.email }] }).sort({ createdAt: -1 }).limit(50).lean(),
    Session.find({ user: u._id }).sort({ createdAt: -1 }).limit(20).lean(),
  ]);
  ok(res, {
    user: { id: String(u._id), name: u.name, email: u.email, role: u.role, isActive: u.isActive, lastLoginAt: u.lastLoginAt || null },
    sessions: sessions.map(s => ({ device: device(s.userAgent), ip: s.ip || '', method: s.method, started: s.createdAt, lastSeen: s.lastSeenAt || s.createdAt, ended: s.revokedAt || null, endedBecause: s.revokedReason || '', expires: s.expiresAt })),
    audit: logs.map(a => ({ when: a.createdAt, who: a.actorName, area: a.area, action: a.action })),
  });
};

/* ───────────── sessions ───────────── */

/** GET /api/access/sessions – every signed-in session that is still valid */
exports.listSessions = async (req, res) => {
  const rows = await Session.find({ revokedAt: null, expiresAt: { $gt: new Date() } }).sort({ lastSeenAt: -1, createdAt: -1 }).limit(500).lean();
  const users = new Map((await User.find({ _id: { $in: rows.map(r => r.user) } }, 'name email role').lean()).map(u => [String(u._id), u]));
  ok(res, { items: rows.map(s => { const u = users.get(String(s.user)) || {}; return { id: s._id, name: u.name || '—', email: u.email || '', role: s.activeRole || u.role || '', device: device(s.userAgent), ip: s.ip || '', method: s.method, started: s.createdAt, lastSeen: s.lastSeenAt || s.createdAt, current: s._id === req.session._id }; }) });
};

/** POST /api/access/sessions/:sessionId/revoke */
exports.revoke = async (req, res) => {
  const s = await Session.findById(String(req.params.sessionId || '')).lean();
  if (!s || s.revokedAt) return T.fail(res, 404, 'Session not found or already ended');
  await revokeSession(s._id, 'signed out by Admin');
  const u = await User.findById(s.user, 'name email').lean();
  await S.audit(req, 'Access', `Signed out ${u ? u.name : 'a user'} on ${device(s.userAgent)}`, u ? u.email : '');
  ok(res, { message: `${u ? u.name : 'Session'} signed out`, current: s._id === req.session._id });
};

/** POST /api/access/sessions/revoke-others – every session except the one making this request */
exports.revokeOthers = async (req, res) => {
  const open = await Session.find({ _id: { $ne: req.session._id }, revokedAt: null, expiresAt: { $gt: new Date() } }, '_id').lean();
  const r = await Session.updateMany({ _id: { $in: open.map(s => s._id) }, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: 'signed out by Admin (all other sessions)' } });
  for (const s of open) await require('../services/push').forgetSession(s._id); // their devices' push notifications stop too
  await S.audit(req, 'Access', `Signed out all other sessions (${r.modifiedCount})`, 'SESSIONS');
  ok(res, { message: `${r.modifiedCount} session${r.modifiedCount === 1 ? '' : 's'} signed out`, count: r.modifiedCount });
};

/* ───────────── permission matrix and session policy ───────────── */

async function matrix() {
  const off = (await getSecurity()).moduleOff || [];
  return MODULES.map(m => ({ key: m.key, label: m.label, section: m.section, editable: m.gate, roles: Object.fromEntries(ROLES.map(r => [r, { level: m.levels[r], off: off.includes(`${m.key}:${r}`), editable: m.gate && r !== 'ADMIN' && m.levels[r] !== '—' }])) }));
}

/** GET /api/access/permissions */
exports.getPermissions = async (req, res) => ok(res, { roles: ROLES, items: await matrix() });

/** PUT /api/access/permissions { module, role, enabled } – switch a role's access off, or back on to the approved policy */
exports.setPermission = async (req, res) => {
  const b = req.body || {}, m = MODULES.find(x => x.key === b.module);
  if (!m) return T.bad(res, [['module', 'Unknown module']]);
  if (!ROLES.includes(b.role)) return T.bad(res, [['role', 'Role must be ADMIN, HR, MANAGER or EMPLOYEE']]);
  if (typeof b.enabled !== 'boolean') return T.bad(res, [['enabled', 'enabled must be true or false']]);
  if (b.role === 'ADMIN') return T.fail(res, 403, 'Admin access is fixed so nobody can be locked out.');
  if (!m.gate) return T.fail(res, 403, `${m.label} follows the role policy and cannot be changed here.`);
  if (m.levels[b.role] === '—') return T.fail(res, 403, `${b.role} has no access to ${m.label} in the role policy; it cannot be given here.`);
  const s = await getSecurity(), key = `${m.key}:${b.role}`, isOff = s.moduleOff.includes(key);
  if (isOff === !b.enabled) return ok(res, { message: 'Nothing changed', items: await matrix() });
  s.moduleOff = b.enabled ? s.moduleOff.filter(x => x !== key) : [...s.moduleOff, key];
  await s.save(); clearCache();
  await S.audit(req, 'Access', `${m.label} for ${b.role}: ${b.enabled ? `back on (${m.levels[b.role]})` : 'switched off'}`, 'PERMISSIONS');
  ok(res, { message: `${m.label} ${b.enabled ? 'switched back on' : 'switched off'} for ${b.role}`, items: await matrix() });
};

/** GET /api/access/session-policy */
exports.getPolicy = async (req, res) => {
  const s = await getSecurity();
  ok(res, { idleMinutes: s.sessionIdleMinutes, passwordRules: ['8 to 128 characters with upper- and lower-case letters, a number and a symbol', 'Passwords are stored as bcrypt hashes and are never shown to anyone', `Reset codes expire after ${Math.round((Number(process.env.OTP_TTL_SECONDS) || 300) / 60)} minutes and allow 5 attempts`, `Sign-in is limited to ${Number(process.env.RATE_LIMIT_LOGIN) || 10} failed attempts per 15 minutes from one network`, 'Deactivated logins are signed out on every device at once', `Sessions end after ${s.sessionIdleMinutes} minutes without activity`] });
};

/** PUT /api/access/session-policy { idleMinutes } */
exports.setPolicy = async (req, res) => {
  const v = Number((req.body || {}).idleMinutes);
  if (![15, 30, 60, 120].includes(v)) return T.bad(res, [['idleMinutes', 'Choose 15, 30, 60 or 120 minutes']]);
  const s = await getSecurity();
  if (s.sessionIdleMinutes === v) return ok(res, { message: 'Nothing changed' });
  const was = s.sessionIdleMinutes; s.sessionIdleMinutes = v; await s.save();
  await S.audit(req, 'Access', `Sign out after inactivity: ${was} → ${v} minutes`, 'SESSIONS');
  ok(res, { message: `Sessions now end after ${v} minutes of inactivity` });
};

/* ───────────── limits for one person (screens, login hours, devices) ───────────── */
const mongoose = require('mongoose');
const { screensFor, SCREENS } = require('../config/screens');
const { DOW } = require('../services/loginRules');
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const restrictionsOut = u => {
  const r = u.restrictions || {};
  return {
    screensOff: r.screensOff || [], loginHours: r.loginHours && r.loginHours.days && r.loginHours.days.length ? { days: r.loginHours.days, from: r.loginHours.from, to: r.loginHours.to } : null,
    devices: { trustedOnly: !!(r.devices && r.devices.trustedOnly), known: ((r.devices && r.devices.known) || []).slice().reverse().map(d => ({ id: d.id, label: d.label, firstSeen: d.firstSeen, lastSeen: d.lastSeen, allowed: !!d.allowed, allowedBy: d.allowedBy || '' })) },
    screens: screensFor(u.role).map(id => ({ id, label: SCREENS[id].label })), updatedBy: r.updatedByName || '', updatedAt: r.updatedAt || null,
  };
};
async function loadTarget(req, res) {
  const id = String(req.params.userId || '');
  const u = mongoose.Types.ObjectId.isValid(id) ? await User.findById(id) : null;
  if (!u) { T.fail(res, 404, 'User not found'); return null; }
  return u;
}

/** GET /api/access/users/:userId/restrictions (Admin) */
exports.getRestrictions = async (req, res) => {
  const u = await loadTarget(req, res); if (!u) return;
  ok(res, { item: restrictionsOut(u) });
};

/** PUT /api/access/users/:userId/restrictions (Admin) { screensOff, loginHours: { days, from, to } | null, devices: { trustedOnly } } */
exports.setRestrictions = async (req, res) => {
  const u = await loadTarget(req, res); if (!u) return;
  if (u.role === 'ADMIN') return T.fail(res, 409, 'Admin accounts are never limited.');
  const b = req.body || {}, errs = [], set = {}, changed = [];
  // the screen sends all three settings on every save: only what really changes is saved, reported and audited
  const cur = restrictionsOut(u), same = (a, c) => JSON.stringify(a) === JSON.stringify(c);
  if (b.screensOff !== undefined) {
    const allowed = screensFor(u.role);
    if (!Array.isArray(b.screensOff) || b.screensOff.length > 30 || !b.screensOff.every(x => typeof x === 'string')) errs.push(['screensOff', 'A list of screen ids']);
    else {
      const bad = b.screensOff.filter(x => !allowed.includes(x));
      if (bad.length) errs.push(['screensOff', `Not a screen this ${u.role.toLowerCase()} can open: ${bad.join(', ')}`]);
      else if (!same([...new Set(b.screensOff)].sort(), cur.screensOff.slice().sort())) { set['restrictions.screensOff'] = [...new Set(b.screensOff)]; changed.push(`screens off: ${set['restrictions.screensOff'].map(x => SCREENS[x].label).join(', ') || 'none'}`); }
    }
  }
  if (b.loginHours !== undefined) {
    const h = b.loginHours;
    if (h === null) { if (cur.loginHours) { set['restrictions.loginHours'] = null; changed.push('login hours: any time'); } }
    else if (typeof h !== 'object' || !Array.isArray(h.days) || !h.days.length || !h.days.every(d => DOW.includes(d))) errs.push(['loginHours.days', 'Days: Mon to Sun, at least one']);
    else if (!HM.test(String(h.from)) || !HM.test(String(h.to))) errs.push(['loginHours.from', 'Times like 08:00']);
    else if (h.from >= h.to) errs.push(['loginHours.to', 'The end time must be after the start time']);
    else {
      const days = DOW.slice(1).concat('Sun').filter(d => h.days.includes(d));
      if (!same({ days, from: h.from, to: h.to }, cur.loginHours)) set['restrictions.loginHours'] = { days, from: h.from, to: h.to }, changed.push(`login hours: ${days.join(', ')} ${h.from}–${h.to}`);
    }
  }
  if (b.devices !== undefined) {
    if (!b.devices || typeof b.devices.trustedOnly !== 'boolean') errs.push(['devices.trustedOnly', 'true or false']);
    else if (b.devices.trustedOnly !== cur.devices.trustedOnly) { set['restrictions.devices.trustedOnly'] = b.devices.trustedOnly; changed.push(`approved devices only: ${b.devices.trustedOnly ? 'on' : 'off'}`); }
  }
  if (errs.length) return T.bad(res, errs);
  if (!changed.length) return ok(res, { message: 'Nothing changed', item: restrictionsOut(u) });
  set['restrictions.updatedByName'] = await S.actorName(req); set['restrictions.updatedAt'] = new Date();
  const after = await User.findByIdAndUpdate(u._id, { $set: set }, { new: true });
  await S.audit(req, 'Access', `Limits for ${u.name}: ${changed.join('; ')}`, u.email);
  ok(res, { message: `Saved. ${u.name}: ${changed.join('; ')}.`, item: restrictionsOut(after) });
};

/** POST /api/access/users/:userId/devices/:deviceId/allow (Admin) – a device refused under "approved devices only" */
exports.allowDevice = async (req, res) => {
  const u = await loadTarget(req, res); if (!u) return;
  const by = await S.actorName(req), id = String(req.params.deviceId || '');
  const done = await User.findOneAndUpdate({ _id: u._id, 'restrictions.devices.known.id': id }, { $set: { 'restrictions.devices.known.$.allowed': true, 'restrictions.devices.known.$.allowedBy': by } }, { new: true });
  if (!done) return T.fail(res, 404, 'Device not found');
  const d = done.restrictions.devices.known.find(x => x.id === id);
  await S.audit(req, 'Access', `Allowed a device for ${u.name}: ${d.label}`, u.email);
  ok(res, { message: `${d.label} can now sign in as ${u.name}`, item: restrictionsOut(done) });
};

/** DELETE /api/access/users/:userId/devices/:deviceId (Admin) – forget a device; its sessions are signed out */
exports.removeDevice = async (req, res) => {
  const u = await loadTarget(req, res); if (!u) return;
  const id = String(req.params.deviceId || ''), d = ((u.restrictions && u.restrictions.devices && u.restrictions.devices.known) || []).find(x => x.id === id);
  if (!d) return T.fail(res, 404, 'Device not found');
  const done = await User.findByIdAndUpdate(u._id, { $pull: { 'restrictions.devices.known': { id } } }, { new: true });
  const open = await Session.find({ user: u._id, deviceId: id, revokedAt: null }, '_id').lean();
  await Session.updateMany({ user: u._id, deviceId: id, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: 'device removed by Admin' } });
  // like every other sign-out: the device's push notifications stop too
  for (const s of open) await require('../services/push').forgetSession(s._id);
  await S.audit(req, 'Access', `Removed a device for ${u.name}: ${d.label}`, u.email);
  ok(res, { message: `${d.label} removed. ${done.restrictions.devices.trustedOnly ? 'It needs approval to sign in again.' : ''}`.trim(), item: restrictionsOut(done) });
};
