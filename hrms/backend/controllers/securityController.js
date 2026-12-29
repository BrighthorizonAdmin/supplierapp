/**
 * Data & security.
 *
 *   ADMIN  backup, restore, access review, activate/deactivate logins, two-step verification, retention, anonymisation,
 *          export history, overtime threshold
 *   HR     employee CSV import (/api/employees/import/*) and the overtime threshold only
 *   MANAGER, EMPLOYEE  no access
 *
 * Backups never contain password hashes, sessions, sign-in codes or the audit log; encrypted employee fields stay encrypted.
 * A restore never touches users, sessions or audit records, and always takes an automatic backup first.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const Employee = require('../models/Employee');
const EmployeeExit = require('../models/EmployeeExit');
const AuditLog = require('../models/AuditLog');
const AccessReview = require('../models/AccessReview');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const { getSecurity } = require('../services/security');
const { createChallenge, verifyChallenge, describe, OtpError } = require('../services/otp');
const { emailConfigured, DeliveryUnavailableError, DeliveryFailedError } = require('../services/notify');
const { revokeAllForUser } = require('../services/session');
const { maskEmail } = require('../utils/contact');
const { withTransaction, transactionsSupported, transactionsKnown } = require('../services/txn');

const { EJSON } = mongoose.mongo.BSON;
const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const STORE = path.resolve(process.env.BACKUP_STORAGE_DIR || path.join(__dirname, '..', 'storage', 'backups'));
const PENDING = path.join(STORE, 'pending');
// Optional second folder (another disk, a network share or a synced cloud folder) for an off-server copy of scheduled and pre-restore backups
const COPY = process.env.BACKUP_COPY_DIR ? path.resolve(process.env.BACKUP_COPY_DIR) : '';
fs.mkdirSync(PENDING, { recursive: true });

// What a backup holds (and what it leaves out, with the reason): config/backup.js
const { BACKUP_COLLECTIONS } = require('../config/backup');
const FORMAT = 'buvvas-hrms-backup', VERSION = 1;

async function snapshot(req) {
  const db = mongoose.connection.db, collections = {};
  for (const n of BACKUP_COLLECTIONS) collections[n] = await db.collection(n).find({}).toArray();
  const body = EJSON.stringify(collections, { relaxed: false });
  return { format: FORMAT, version: VERSION, createdAt: new Date().toISOString(), createdBy: await S.actorName(req), database: db.databaseName,
    counts: Object.fromEntries(Object.entries(collections).map(([k, v]) => [k, v.length])), checksum: crypto.createHash('sha256').update(body).digest('hex'), body };
}
const fileText = s => JSON.stringify({ format: s.format, version: s.version, createdAt: s.createdAt, createdBy: s.createdBy, database: s.database, counts: s.counts, checksum: s.checksum, collections: JSON.parse(s.body) });
/** Writes a backup to the server's backup folder (never served); returns its file name. */
async function saveServerBackup(req, label) {
  const s = await snapshot(req), name = `${label}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  const text = fileText(s);
  fs.writeFileSync(path.join(STORE, name), text, { flag: 'wx' });
  return { name, counts: s.counts, text, body: s.body };
}
/** Copies a server backup to the second backup folder (BACKUP_COPY_DIR) and checks it; keeps the newest `keep` scheduled copies there.
 *  Returns '' when copied or when no second folder is set, otherwise the reason (never the folder path). Never throws. */
function copyOffServer(name, text, keep) {
  if (!COPY) return '';
  try {
    fs.mkdirSync(COPY, { recursive: true });
    const part = path.join(COPY, name + '.part');
    fs.writeFileSync(part, text);
    if (fs.statSync(part).size !== Buffer.byteLength(text)) throw Object.assign(new Error('size'), { code: 'the copy is incomplete' });
    fs.renameSync(part, path.join(COPY, name));
    if (keep) for (const f of fs.readdirSync(COPY).filter(x => /^scheduled-.*\.json$/.test(x)).sort().reverse().slice(Math.max(1, keep))) fs.unlinkSync(path.join(COPY, f));
    return '';
  } catch (e) { console.error('[backup] second copy failed:', e.message); return e.code || 'the copy could not be written'; }
}

/* ───────────── settings ───────────── */

const settingsOut = (s, admin) => ({
  overtimeMinutes: s.overtimeMinutes, requireLocation: s.requireLocation !== false,
  ...(admin ? { retentionYears: s.retentionYears, sessionIdleMinutes: s.sessionIdleMinutes, lastBackupAt: s.lastBackupAt || null, lastBackupBy: s.lastBackupBy || '', backupCopy: Boolean(COPY), restoreAllOrNothing: transactionsKnown() === true,
    mfa: { enabled: s.mfa.enabled, roles: (s.mfa.roles && s.mfa.roles.length) ? [...s.mfa.roles] : ['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE'], emergencyOff: process.env.SECURITY_MFA_OFF === 'true', emailConfigured: emailConfigured(), testPassedAt: s.mfa.testPassedAt || null, testedBy: s.mfa.testedBy || '' } } : {}),
});

/** GET /api/security/settings (Admin: all; HR: the overtime threshold) */
exports.getSettings = async (req, res) => (await transactionsSupported(), ok(res, { item: settingsOut(await getSecurity(), req.role === 'ADMIN') }));

/** PUT /api/security/settings { overtimeMinutes? (HR, Admin), retentionYears?, mfaEnabled? (Admin) } */
exports.updateSettings = async (req, res) => {
  const s = await getSecurity(), b = req.body || {}, admin = req.role === 'ADMIN', errs = [], changed = [];
  if (b.overtimeMinutes !== undefined) { const v = Number(b.overtimeMinutes); if (!Number.isInteger(v) || v < 0 || v > 240) errs.push(['overtimeMinutes', 'Overtime threshold: 0 to 240 minutes']); else if (v !== s.overtimeMinutes) { s.overtimeMinutes = v; changed.push(`overtime after ${v} minutes`); } }
  if (b.requireLocation !== undefined) { if (typeof b.requireLocation !== 'boolean') errs.push(['requireLocation', 'true or false']); else if (b.requireLocation !== (s.requireLocation !== false)) { s.requireLocation = b.requireLocation; changed.push(`location ${b.requireLocation ? 'required' : 'optional'} at check-in and check-out`); } }
  if ((b.retentionYears !== undefined || b.mfaEnabled !== undefined || b.mfaRoles !== undefined) && !admin) return T.fail(res, 403, 'Only Admin can change retention and sign-in settings.');
  if (b.retentionYears !== undefined) { const v = Number(b.retentionYears); if (!Number.isInteger(v) || v < 3 || v > 10) errs.push(['retentionYears', 'Retention: 3 to 10 years']); else if (v !== s.retentionYears) { s.retentionYears = v; changed.push(`retention ${v} years`); } }
  if (b.mfaEnabled !== undefined) {
    if (typeof b.mfaEnabled !== 'boolean') errs.push(['mfaEnabled', 'true or false']);
    else if (b.mfaEnabled && !s.mfa.enabled) {
      // turned on only after a real email code was delivered and checked in the last 15 minutes
      if (!emailConfigured()) return T.fail(res, 409, 'The official HR mailbox is not set up on the server, so sign-in codes cannot be delivered. Two-step verification stays off.');
      if (!s.mfa.testPassedAt || Date.now() - s.mfa.testPassedAt.getTime() > 15 * 60 * 1000) return T.fail(res, 409, 'Send yourself a test code and enter it first (valid for 15 minutes). Then turn two-step verification on.');
      s.mfa.enabled = true; s.mfa.enabledAt = new Date(); s.mfa.enabledBy = await S.actorName(req); changed.push('two-step verification on');
    } else if (!b.mfaEnabled && s.mfa.enabled) { s.mfa.enabled = false; changed.push('two-step verification off'); }
  }
  if (b.mfaRoles !== undefined) {
    const ALL = ['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE'];
    if (!Array.isArray(b.mfaRoles) || b.mfaRoles.some(r => !ALL.includes(r))) errs.push(['mfaRoles', 'Roles: ADMIN, HR, MANAGER, EMPLOYEE']);
    else if (!b.mfaRoles.length) errs.push(['mfaRoles', 'Choose at least one role, or turn two-step verification off']);
    else {
      const next = ALL.filter(r => b.mfaRoles.includes(r)), stored = next.length === ALL.length ? [] : next;
      if (JSON.stringify(stored) !== JSON.stringify([...(s.mfa.roles || [])])) { s.mfa.roles = stored; changed.push(`two-step for ${stored.length ? next.join(', ') : 'every role'}`); }
    }
  }
  if (errs.length) return T.bad(res, errs);
  if (!changed.length) return ok(res, { message: 'Nothing changed', item: settingsOut(s, admin) });
  s.updatedBy = await S.actorName(req); await s.save();
  await S.audit(req, 'Data', `Security settings: ${changed.join(', ')}`, 'SECURITY');
  ok(res, { message: 'Saved', item: settingsOut(s, admin) });
};

/** POST /api/security/mfa/test (Admin) – emails a code to the Admin's own address (real email only, not the dev console) */
exports.mfaTest = async (req, res, next) => {
  if (!emailConfigured()) return T.fail(res, 409, 'The official HR mailbox is not set up on the server. Set up Microsoft 365 (MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET) or SMTP sending from MAIL_OFFICIAL_ADDRESS first.');
  try {
    const ch = await createChallenge({ purpose: 'mfa_test', user: req.user, channel: 'email', to: req.user.email, destination: maskEmail(req.user.email), ip: req.ip });
    ok(res, { message: `Test code sent to ${ch.destination}`, challenge: describe(ch) });
  } catch (err) {
    if (err instanceof DeliveryUnavailableError || err instanceof DeliveryFailedError) return T.fail(res, 502, 'The test code could not be sent from the official HR mailbox. Check its Microsoft 365 (or SMTP) set-up, then try again.');
    next(err);
  }
};

/** POST /api/security/mfa/test/verify (Admin) { challengeId, otp } */
exports.mfaTestVerify = async (req, res, next) => {
  try {
    const ch = await verifyChallenge((req.body || {}).challengeId, (req.body || {}).otp, ['mfa_test']);
    if (!ch.user.equals(req.user._id)) return T.fail(res, 403, 'That code belongs to someone else.');
    const s = await getSecurity(); s.mfa.testPassedAt = new Date(); s.mfa.testedBy = await S.actorName(req); await s.save();
    await S.audit(req, 'Data', 'Two-step verification test passed (email code delivered and checked)', 'SECURITY');
    ok(res, { message: 'Test passed. You can turn two-step verification on within 15 minutes.' });
  } catch (err) {
    if (err instanceof OtpError) return res.status(err.status).json({ success: false, code: err.code, message: err.message, ...err.extra });
    next(err);
  }
};

/* ───────────── backup and restore ───────────── */

/** GET /api/security/backup (Admin) – a JSON file of every HR collection */
exports.backup = async (req, res) => {
  const s = await snapshot(req), sec = await getSecurity();
  sec.lastBackupAt = new Date(); sec.lastBackupBy = s.createdBy; await sec.save();
  const total = Object.values(s.counts).reduce((a, n) => a + n, 0);
  await S.audit(req, 'Export', `Downloaded a full backup (${total} records in ${BACKUP_COLLECTIONS.length} collections)`, 'BACKUP');
  res.set({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="buvvas-hrms-backup-${T.today()}.json"`, 'X-Content-Type-Options': 'nosniff' });
  res.send(fileText(s));
};

/** Checks an uploaded backup: format, version, collections, record IDs and the checksum. Returns { collections } or { error }. */
function validateBackup(text) {
  let b;
  try { b = JSON.parse(text); } catch (e) { return { error: 'That file is not JSON.' }; }
  if (!b || b.format !== FORMAT) return { error: 'That file is not a Buvvas HRMS backup.' };
  if (b.version !== VERSION) return { error: `Backup version ${b.version} cannot be restored by this version of the app.` };
  if (!b.collections || typeof b.collections !== 'object') return { error: 'The backup has no data.' };
  const unknown = Object.keys(b.collections).filter(k => !BACKUP_COLLECTIONS.includes(k));
  if (unknown.length) return { error: `The backup contains collections that are never restored: ${unknown.join(', ')}.` };
  const body = JSON.stringify(b.collections);
  // the checksum was taken over the canonical EJSON text; re-create it the same way
  let parsed;
  try { parsed = EJSON.parse(body, { relaxed: false }); } catch (e) { return { error: 'The backup data cannot be read.' }; }
  if (crypto.createHash('sha256').update(EJSON.stringify(parsed, { relaxed: false })).digest('hex') !== b.checksum) return { error: 'The checksum does not match: the file was changed or is damaged.' };
  for (const [k, docs] of Object.entries(parsed)) {
    if (!Array.isArray(docs)) return { error: `${k} is not a list.` };
    if (docs.some(d => !d || d._id === undefined)) return { error: `${k} has records without an ID.` };
    const ids = new Set(docs.map(d => EJSON.stringify(d._id))); if (ids.size !== docs.length) return { error: `${k} has the same record ID more than once.` };
  }
  if (!(parsed.employees || []).every(e => e.employeeId && e.name)) return { error: 'Some employee records have no ID or name.' };
  return { meta: { createdAt: b.createdAt, createdBy: b.createdBy, database: b.database }, collections: parsed };
}

/** POST /api/security/restore/preview (Admin; multipart file) – checks the file and shows what would be restored. Nothing changes yet. */
exports.restorePreview = async (req, res) => {
  if (!req.file) return T.bad(res, [['file', 'Choose the backup file']]);
  const v = validateBackup(req.file.buffer.toString('utf8'));
  if (v.error) return T.bad(res, [['file', v.error]]);
  const id = crypto.randomBytes(12).toString('hex');
  fs.writeFileSync(path.join(PENDING, `${id}.json`), req.file.buffer, { flag: 'wx' });
  const db = mongoose.connection.db, rows = [];
  for (const k of BACKUP_COLLECTIONS) rows.push({ collection: k, inBackup: (v.collections[k] || []).length, now: await db.collection(k).countDocuments(), restored: k in v.collections });
  await S.audit(req, 'Data', `Checked a backup for restore (made ${v.meta.createdAt} by ${v.meta.createdBy})`, 'RESTORE');
  ok(res, { restoreId: id, backup: v.meta, collections: rows, allOrNothing: await transactionsSupported(), message: 'The backup is valid. Type RESTORE to replace the current HR data with it. Users, sessions and the audit log are not touched.' });
};

/** POST /api/security/restore/:restoreId/commit (Admin) { confirm: "RESTORE" } – automatic backup first, then the restore */
exports.restoreCommit = async (req, res) => {
  if ((req.body || {}).confirm !== 'RESTORE') return T.bad(res, [['confirm', 'Type RESTORE to confirm']]);
  const id = String(req.params.restoreId || '');
  const file = /^[a-f0-9]{24}$/.test(id) ? path.join(PENDING, `${id}.json`) : null;
  if (!file || !fs.existsSync(file)) return T.fail(res, 404, 'This restore has expired. Choose the backup file again.');
  if (Date.now() - fs.statSync(file).mtimeMs > 30 * 60 * 1000) { fs.unlinkSync(file); return T.fail(res, 410, 'This restore has expired (30 minutes). Choose the backup file again.'); }
  const v = validateBackup(fs.readFileSync(file, 'utf8'));
  if (v.error) return T.bad(res, [['file', v.error]]);
  // 1. automatic backup of what is there now
  const auto = await saveServerBackup(req, 'before-restore'), copyErr = copyOffServer(auto.name, auto.text);
  // 2. replace each collection in the backup (all together when MongoDB supports transactions)
  const db = mongoose.connection.db, restored = {}, allOrNothing = await transactionsSupported();
  try {
  await withTransaction(async session => {
    const opt = session ? { session } : {};
    for (const [k, docs] of Object.entries(v.collections)) {
      await db.collection(k).deleteMany({}, opt);
      if (docs.length) await db.collection(k).insertMany(docs, { ...opt, ordered: true });
      restored[k] = docs.length;
    }
  });
  } catch (e) {
    // Replica set: the transaction was rolled back, nothing changed. Single server: put back the data from before, which is in memory.
    console.error('[restore] failed:', e.message);
    const reason = e.code === 11000 ? 'two records clash on a value that must be unique' : 'a database error';
    let back = 'nothing was changed';
    if (!allOrNothing) {
      try {
        const before = EJSON.parse(auto.body, { relaxed: false });
        for (const k of Object.keys(v.collections)) { await db.collection(k).deleteMany({}); if (before[k].length) await db.collection(k).insertMany(before[k], { ordered: true }); }
        back = 'the data from before was put back automatically';
      } catch (e2) { console.error('[restore] putting back failed:', e2.message); back = `putting the data back also failed: restore ${auto.name} from the server's backup folder`; }
    }
    fs.unlinkSync(file);
    await S.audit(req, 'Data', `Restore FAILED (${reason}); ${back}. Backup made just before: ${auto.name}`, 'RESTORE');
    return T.fail(res, 500, `The restore failed (${reason}); ${back}. Backup made just before: ${auto.name}.`);
  }
  fs.unlinkSync(file);
  const total = Object.values(restored).reduce((a, n) => a + n, 0);
  await S.audit(req, 'Data', `Restored a backup made ${v.meta.createdAt} by ${v.meta.createdBy}: ${total} records in ${Object.keys(restored).length} collections. Automatic backup first: ${auto.name}${COPY ? (copyErr ? ` (second copy FAILED: ${copyErr})` : ' (also copied to the second backup folder)') : ''}`, 'RESTORE');
  ok(res, { message: `Backup restored (${total} records). The data from before is saved on the server as ${auto.name}.`, autoBackup: auto.name, restored });
};

/* ───────────── access review and logins ───────────── */

/** GET /api/security/access-review (Admin) – every login, its role and status, and when its access was last confirmed */
exports.accessReview = async (req, res) => {
  const users = await User.find({}, 'name email role allowedRoles isActive createdAt').sort({ name: 1 }).lean();
  const emps = new Map((await Employee.find({ user: { $in: users.map(u => u._id) } }, 'user employeeId name').lean()).map(e => [String(e.user), e]));
  const last = await AccessReview.aggregate([{ $sort: { createdAt: -1 } }, { $group: { _id: '$user', at: { $first: '$createdAt' }, by: { $first: '$reviewedByName' } } }]);
  const lr = new Map(last.map(l => [String(l._id), l]));
  const due = d => !d || Date.now() - new Date(d).getTime() > 90 * 86400000;
  ok(res, { items: users.map(u => { const r = lr.get(String(u._id)), e = emps.get(String(u._id)); return { id: String(u._id), name: u.name, email: u.email, role: u.role, roles: [u.role, ...(u.allowedRoles || [])].filter((x, i, a) => a.indexOf(x) === i), isActive: u.isActive, employeeId: e ? e.employeeId : '', lastReviewedAt: r ? r.at : null, lastReviewedBy: r ? r.by : '', due: due(r && r.at), me: u._id.equals(req.user._id) }; }) });
};

/** POST /api/security/access-review/:userId/confirm (Admin) { note? } */
exports.confirmAccess = async (req, res) => {
  const id = String(req.params.userId || '');
  const u = S.isObjectId(id) ? await User.findById(id) : null;
  if (!u) return T.fail(res, 404, 'User not found');
  const by = await S.actorName(req);
  await AccessReview.create({ user: u._id, role: u.role, roles: u.availableRoles(), isActive: u.isActive, reviewedBy: req.user._id, reviewedByName: by, note: T.clean((req.body || {}).note, 300) });
  await S.audit(req, 'Access', `Confirmed access for ${u.name} (${u.availableRoles().join(', ')}${u.isActive ? '' : ', deactivated'})`, u.email);
  ok(res, { message: `Access confirmed for ${u.name}` });
};

/** POST /api/security/users/:userId/deactivate | activate (Admin) – a deactivated login is signed out everywhere at once */
exports.setActive = active => async (req, res) => {
  const id = String(req.params.userId || '');
  const u = S.isObjectId(id) ? await User.findById(id) : null;
  if (!u) return T.fail(res, 404, 'User not found');
  if (u._id.equals(req.user._id)) return T.fail(res, 409, 'You cannot deactivate your own login.');
  if (!active && u.role === 'ADMIN' && u.isActive && (await User.countDocuments({ role: 'ADMIN', isActive: true })) <= 1) return T.fail(res, 409, 'This is the last active Admin login.');
  if (u.isActive === active) return ok(res, { message: `${u.name} is already ${active ? 'active' : 'deactivated'}` });
  if (active) { const why = await require('../services/userInvite').loginStaysOff(u._id); if (why) return T.fail(res, 409, why); } // HRM-002
  u.isActive = active; await u.save();
  if (!active) await revokeAllForUser(u._id, 'account deactivated');
  await S.audit(req, 'Access', `${active ? 'Activated' : 'Deactivated'} the login of ${u.name}${active ? '' : ' (signed out everywhere)'}`, u.email);
  ok(res, { message: `${u.name} ${active ? 'activated' : 'deactivated and signed out everywhere'}` });
};

/* ───────────── retention and anonymisation ───────────── */

async function retentionRows() {
  const s = await getSecurity();
  const exited = await Employee.find({ status: 'Exited' }, 'employeeId name exitedAt anonymisedAt').lean();
  // the exit that actually happened: the latest Completed one (withdrawn or rejected resignations never count)
  const exits = new Map();
  for (const x of await EmployeeExit.find({ employee: { $in: exited.map(e => e._id) }, status: 'Completed' }).sort({ lastWorkingDay: 1 }).lean()) exits.set(String(x.employee), x);
  return exited.map(e => {
    const x = exits.get(String(e._id)), lwd = (x && (x.lastWorkingDay || x.lwd)) || (e.exitedAt ? new Date(e.exitedAt).toISOString().slice(0, 10) : '');
    const keepUntil = lwd ? `${+String(lwd).slice(0, 4) + s.retentionYears}${String(lwd).slice(4, 10)}` : '';
    return { employeeId: e.employeeId, name: e.name, lastWorkingDay: lwd, keepUntil, anonymised: !!e.anonymisedAt, eligible: !e.anonymisedAt && !!keepUntil && keepUntil <= T.today() };
  });
}

/** GET /api/security/retention (Admin) */
exports.retention = async (req, res) => ok(res, { retentionYears: (await getSecurity()).retentionYears, items: await retentionRows() });

/** Backs up one exited employee's record on the server, then removes the personal details (name, ID and history stay). */
async function anonymiseRecord(req, emp, how = 'after the retention period') {
  const name = `anonymise-${emp.employeeId}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  fs.writeFileSync(path.join(STORE, name), EJSON.stringify({ employee: await Employee.findById(emp._id).select('+hrNotes').lean() }, { relaxed: false }), { flag: 'wx' });
  await Employee.updateOne({ _id: emp._id }, { $set: { personal: {}, bank: {}, family: [], emergencyContacts: [], education: [], experience: [], anonymisedAt: new Date() }, $unset: { phone: 1, photo: 1, phoneKey: 1, panHash: 1, aadhaarHash: 1, workEmail: 1 } });
  await S.audit(req, 'Data', `Anonymised personal details of ${emp.name} ${how} (copy kept on the server: ${name})`, emp.employeeId);
  return name;
}

/** HR-130: scheduled retention. Anonymises every exited record whose retention period has ended; each is backed up first. */
exports.runRetention = async req => {
  const due = (await retentionRows()).filter(r => r.eligible);
  let n = 0;
  for (const r of due) {
    const emp = await Employee.findOne({ employeeId: r.employeeId, status: 'Exited', anonymisedAt: null }, '_id employeeId name').lean();
    if (!emp) continue;
    await anonymiseRecord(req, emp, `automatically after the retention period (kept until ${r.keepUntil})`); n++;
  }
  return n ? `Anonymised ${n} exited record(s) past the ${(await getSecurity()).retentionYears}-year retention period` : 'No exited records past the retention period';
};

/** HR-128: scheduled backup to the server's backup folder; keeps the newest `keep` scheduled backups (manual and pre-restore copies are never deleted). */
exports.runScheduledBackup = async (req, keep = 14) => {
  const b = await saveServerBackup(req, 'scheduled'), total = Object.values(b.counts).reduce((a, n) => a + n, 0);
  const sec = await getSecurity(); sec.lastBackupAt = new Date(); sec.lastBackupBy = 'Scheduler (automatic)'; await sec.save();
  const old = fs.readdirSync(STORE).filter(f => /^scheduled-.*\.json$/.test(f)).sort().reverse().slice(Math.max(1, keep));
  for (const f of old) fs.unlinkSync(path.join(STORE, f));
  const copyErr = copyOffServer(b.name, b.text, keep), copied = COPY ? (copyErr ? `; second copy FAILED (${copyErr})` : '; copied to the second backup folder') : '';
  await S.audit(req, 'Data', `Scheduled backup ${b.name} (${total} records)${old.length ? `; removed ${old.length} older scheduled backup(s)` : ''}${copied}`, 'BACKUP');
  // a failed second copy fails the job, so it is retried and shows as Failed on the screen
  if (copyErr) throw new Error(`Backup ${b.name} is saved on the server, but the copy to the second backup folder failed (${copyErr})`);
  return `Backup ${b.name}: ${total} records${old.length ? `, ${old.length} older removed` : ''}${COPY ? ', copied to the second backup folder' : ''}`;
};

/** POST /api/security/anonymise/:employeeId (Admin) { confirm: "ANONYMISE" } – only after the retention period; the record is backed up first */
exports.anonymise = async (req, res) => {
  if ((req.body || {}).confirm !== 'ANONYMISE') return T.bad(res, [['confirm', 'Type ANONYMISE to confirm']]);
  const emp = await S.findEmployee(req, res, req.params.employeeId); if (!emp) return;
  const row = (await retentionRows()).find(r => r.employeeId === emp.employeeId);
  if (!row) return T.fail(res, 409, `${emp.name} has not left the company.`);
  if (row.anonymised) return T.fail(res, 409, `${emp.name} is already anonymised.`);
  if (!row.eligible) return T.fail(res, 409, `${emp.name}'s records must be kept until ${row.keepUntil || 'the exit date is recorded'}.`);
  await anonymiseRecord(req, emp);
  ok(res, { message: `Personal details of ${emp.name} removed. Name, employee ID and employment history are kept.` });
};

/* ───────────── export history ───────────── */

/** GET /api/security/exports (Admin) – backups, bank files, registers and other downloads, newest first */
exports.exports = async (req, res) => {
  const rows = await AuditLog.find({ $or: [{ area: 'Export' }, { action: /download|backup|restore/i }] }).sort({ createdAt: -1 }).limit(50).lean();
  ok(res, { items: rows.map(a => ({ when: a.createdAt, who: a.actorName, role: a.actorRole, action: a.action, area: a.area })) });
};
