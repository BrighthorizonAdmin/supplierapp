/**
 * HR-048: biometric devices (vendor-neutral). HR and Admin register devices per office, link each enrolled user number to an
 * employee, and bring punches in either as a CSV export from the device software or pushed by the device (or a small bridge)
 * with the device's own key. Every punch is kept as received; matched punches become that day's attendance:
 *   - the earliest punch of the day is the check-in, the latest (when there are two or more) the check-out
 *   - lateness, early leaving and worked minutes follow the person's shift, as for punches in the app
 *   - a day set by HR or by an approved correction is never overwritten by a device; a month locked for payroll is not touched
 * Not handled yet (needs the vendor and model): the device's own protocol, and night shifts that end after midnight.
 */
const crypto = require('crypto');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricUser = require('../models/BiometricUser');
const BiometricPunch = require('../models/BiometricPunch');
const Attendance = require('../models/Attendance');
const Employee = require('../models/Employee');
const Counter = require('../models/Counter');
const AuditLog = require('../models/AuditLog');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const SC = require('../services/schedule');
const { lockReason } = require('../services/attLock');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const MAX_ROWS = 5000, USER_RX = /^[A-Za-z0-9_-]{1,30}$/;
const hash = k => crypto.createHash('sha256').update(String(k)).digest('hex');
const newKey = () => crypto.randomBytes(24).toString('base64url');
const mins = hm => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + m; };

/** "2026-12-14 09:05", "2026-12-14 09:05:33", "2026-12-14T09:05", or separate date and time → "2026-12-14 09:05" (or '') */
function normTime(v, timePart) {
  const s = (timePart ? `${String(v).trim()} ${String(timePart).trim()}` : String(v || '').trim()).replace('T', ' ');
  let m = /^(\d{4})-(\d{2})-(\d{2}) (\d{1,2}):(\d{2})(?::\d{2})?$/.exec(s);
  if (!m) { const d = /^(\d{2})[/-](\d{2})[/-](\d{4}) (\d{1,2}):(\d{2})(?::\d{2})?$/.exec(s); if (d) m = [d[0], d[3], d[2], d[1], d[4], d[5]]; } // 14/12/2026 09:05 (day first)
  if (!m) return '';
  const [, y, mo, da, h, mi] = m, out = `${y}-${mo}-${da} ${String(h).padStart(2, '0')}:${mi}`;
  return T.isoOk(`${y}-${mo}-${da}`) && +h < 24 && +mi < 60 ? out : '';
}
const nowLocal = () => { const d = new Date(); return `${d.toLocaleDateString('en-CA')} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })}`; };

const deviceOut = (d, extra = {}) => ({ id: d.deviceId, name: d.name, serial: d.serial, office: d.office, place: d.place || '', vendor: d.vendor || '', active: d.active, keyLast4: d.keyLast4 || '', keyIssuedAt: d.keyIssuedAt || null, lastSeenAt: d.lastSeenAt || null, ...extra });
async function loadDevice(req, res) {
  const d = await BiometricDevice.findOne({ deviceId: String(req.params.deviceId || '').toUpperCase() });
  if (!d) { T.fail(res, 404, 'Device not found'); return null; }
  return d;
}

/* ───────────── devices (HR, Admin) ───────────── */

/** GET /api/biometric/devices */
exports.list = async (req, res) => {
  const ds = await BiometricDevice.find().sort({ office: 1, name: 1 }).lean();
  const [users, unmatched] = await Promise.all([
    BiometricUser.aggregate([{ $group: { _id: '$device', n: { $sum: 1 } } }]),
    BiometricPunch.aggregate([{ $match: { status: 'Unmatched' } }, { $group: { _id: '$device', n: { $sum: 1 } } }]),
  ]);
  const n = (rows, id) => (rows.find(r => String(r._id) === String(id)) || { n: 0 }).n;
  ok(res, { items: ds.map(d => deviceOut(d, { linkedUsers: n(users, d._id), unmatched: n(unmatched, d._id) })), offices: (await S.getMasters()).offices });
};

/** POST /api/biometric/devices { name, serial, office, place?, vendor? } – the device key is shown once in the answer */
exports.create = async (req, res) => {
  const b = req.body || {}, errs = [], masters = await S.getMasters();
  const name = T.clean(b.name, 80), serial = T.clean(b.serial, 60), office = T.clean(b.office, 80);
  if (name.length < 2) errs.push(['name', 'Give the device a name, e.g. "Hyderabad reception"']);
  if (!/^[A-Za-z0-9_-]{3,60}$/.test(serial)) errs.push(['serial', 'Serial number: 3 to 60 letters, digits, - or _']);
  if (!masters.offices.includes(office)) errs.push(['office', 'Choose an office']);
  if (errs.length) return T.bad(res, errs);
  if (await BiometricDevice.exists({ serialKey: serial.toUpperCase() })) return T.fail(res, 409, 'A device with this serial number is already registered.');
  const key = newKey(), by = await S.actorName(req), deviceId = 'BD' + (await Counter.next('biodevice', 100));
  await BiometricDevice.create({ deviceId, name, serial, serialKey: serial.toUpperCase(), office, place: T.clean(b.place, 120), vendor: T.clean(b.vendor, 60), keyHash: hash(key), keyLast4: key.slice(-4), keyIssuedAt: new Date(), createdBy: req.user._id, createdByName: by });
  await S.audit(req, 'Attendance', `Registered biometric device ${name} (${serial}) at ${office}`, deviceId);
  ok(res, { message: `${name} registered. Copy the device key now: it is shown only once.`, id: deviceId, key }, 201);
};

/** PUT /api/biometric/devices/:deviceId { name?, office?, place?, vendor?, active? } */
exports.update = async (req, res) => {
  const d = await loadDevice(req, res); if (!d) return;
  const b = req.body || {}, errs = [], changed = [];
  if (b.name !== undefined) { const v = T.clean(b.name, 80); if (v.length < 2) errs.push(['name', 'Give the device a name']); else if (v !== d.name) { d.name = v; changed.push('name'); } }
  if (b.office !== undefined) { const v = T.clean(b.office, 80); if (!(await S.getMasters()).offices.includes(v)) errs.push(['office', 'Choose an office']); else if (v !== d.office) { d.office = v; changed.push('office'); } }
  for (const [k, n] of [['place', 120], ['vendor', 60]]) if (b[k] !== undefined) { const v = T.clean(b[k], n); if (v !== d[k]) { d[k] = v; changed.push(k); } }
  if (b.active !== undefined) { if (typeof b.active !== 'boolean') errs.push(['active', 'active must be true or false']); else if (b.active !== d.active) { d.active = b.active; changed.push(b.active ? 'switched on' : 'switched off'); } }
  if (errs.length) return T.bad(res, errs);
  if (!changed.length) return ok(res, { message: 'Nothing changed' });
  await d.save();
  await S.audit(req, 'Attendance', `Biometric device ${d.name}: ${changed.join(', ')}`, d.deviceId, changed);
  ok(res, { message: `${d.name} updated`, item: deviceOut(d) });
};

/** POST /api/biometric/devices/:deviceId/key – a new device key (the old one stops working); shown once */
exports.rotateKey = async (req, res) => {
  const d = await loadDevice(req, res); if (!d) return;
  const key = newKey(); d.keyHash = hash(key); d.keyLast4 = key.slice(-4); d.keyIssuedAt = new Date(); await d.save();
  await S.audit(req, 'Attendance', `New key for biometric device ${d.name} (the old key no longer works)`, d.deviceId);
  ok(res, { message: 'New device key issued. Copy it now: it is shown only once. The old key no longer works.', key });
};

/* ───────────── who is who on a device ───────────── */

/** GET /api/biometric/devices/:deviceId/users */
exports.users = async (req, res) => {
  const d = await loadDevice(req, res); if (!d) return;
  const rows = await BiometricUser.find({ device: d._id }).sort({ deviceUserId: 1 }).lean(), dir = await T.directory(rows.map(r => r.employee));
  ok(res, { device: deviceOut(d), items: rows.map(r => ({ deviceUserId: r.deviceUserId, ...T.person(dir.get(String(r.employee))) })) });
};

/** PUT /api/biometric/devices/:deviceId/users { employeeId, deviceUserId } – link (or, with an empty deviceUserId, unlink) */
exports.setUser = async (req, res) => {
  const d = await loadDevice(req, res); if (!d) return;
  const b = req.body || {}, uid = T.clean(b.deviceUserId, 30);
  const emp = await S.findEmployee(req, res, b.employeeId); if (!emp) return;
  if (uid && !USER_RX.test(uid)) return T.bad(res, [['deviceUserId', 'User number on the device: letters, digits, - or _ (up to 30)']]);
  if (uid && (emp.status === 'Exited' || emp.isActive === false)) return T.fail(res, 409, `${emp.name} is not an active employee.`);
  const by = await S.actorName(req);
  if (!uid) {
    const r = await BiometricUser.findOneAndDelete({ device: d._id, employee: emp._id });
    if (!r) return ok(res, { message: 'Nothing to unlink' });
    await S.audit(req, 'Attendance', `Unlinked ${emp.name} (user ${r.deviceUserId}) from biometric device ${d.name}`, d.deviceId);
    return ok(res, { message: `${emp.name} unlinked from ${d.name}` });
  }
  const taken = await BiometricUser.findOne({ device: d._id, deviceUserId: uid }).lean();
  if (taken && !taken.employee.equals(emp._id)) { const o = await Employee.findById(taken.employee, 'name').lean(); return T.fail(res, 409, `User ${uid} on ${d.name} is already ${o ? o.name : 'someone else'}. Unlink them first.`); }
  await BiometricUser.findOneAndUpdate({ device: d._id, employee: emp._id }, { $set: { deviceUserId: uid, by } }, { upsert: true });
  await S.audit(req, 'Attendance', `Linked ${emp.name} to user ${uid} on biometric device ${d.name}`, d.deviceId);
  // punches that arrived before the link are applied now
  const waiting = await BiometricPunch.find({ device: d._id, deviceUserId: uid, status: 'Unmatched' });
  const sum = waiting.length ? await applyPunches(d, waiting) : null;
  ok(res, { message: `${emp.name} is user ${uid} on ${d.name}${sum && sum.applied ? `; ${sum.applied} waiting punch(es) applied` : ''}`, waiting: sum });
};

/* ───────────── applying punches ───────────── */

/** Matches stored punches to employees and writes the attendance of each person-day they touch. Returns counts. */
async function applyPunches(device, punches) {
  const map = new Map((await BiometricUser.find({ device: device._id, deviceUserId: { $in: [...new Set(punches.map(p => p.deviceUserId))] } }).lean()).map(u => [u.deviceUserId, u.employee]));
  const emps = new Map((await Employee.find({ _id: { $in: [...map.values()] } }).lean()).map(e => [String(e._id), e]));
  const sum = { applied: 0, unmatched: 0, locked: 0, kept: 0 }, groups = new Map(), today = T.today();
  for (const p of punches) {
    const empId = map.get(p.deviceUserId), e = empId && emps.get(String(empId));
    if (!e || e.status === 'Exited' || e.isActive === false) {
      await BiometricPunch.updateOne({ _id: p._id }, { $set: { status: 'Unmatched', employee: null, note: e ? `${e.name} is not an active employee` : 'User number not linked to anyone' } }); sum.unmatched++; continue;
    }
    const k = `${e._id}|${p.at.slice(0, 10)}`; if (!groups.has(k)) groups.set(k, { e, date: p.at.slice(0, 10), list: [] }); groups.get(k).list.push(p);
  }
  for (const { e, date, list } of groups.values()) {
    const ids = list.map(p => p._id), set = (status, note) => BiometricPunch.updateMany({ _id: { $in: ids } }, { $set: { status, note, employee: e._id } });
    const locked = await lockReason(date, today);
    if (locked) { await set('Locked', locked); sum.locked += list.length; continue; }
    const rec = await Attendance.findOne({ employee: e._id, date });
    if (rec && ['HR entry', 'Correction'].includes(rec.source)) { await set('Kept', `The day was set by ${rec.source === 'HR entry' ? 'HR' : 'a correction'}; the device punch is kept on record only`); sum.kept += list.length; continue; }
    // every time known for the day: earlier device punches already applied, these, and what the app recorded
    const prev = await BiometricPunch.find({ employee: e._id, status: 'Applied', at: { $regex: `^${date} ` } }, 'at').lean();
    const times = [...new Set([...prev, ...list].map(p => p.at.slice(11)).concat(rec && rec.checkIn ? [rec.checkIn] : [], rec && rec.checkOut ? [rec.checkOut] : []))].sort();
    const checkIn = times[0], checkOut = times.length > 1 ? times[times.length - 1] : null;
    const shift = await SC.shiftFor(e, date), late = SC.lateFor(shift, checkIn), brk = rec ? rec.breakMinutes || 0 : 0;
    const set2 = { checkIn, status: late ? 'Late' : 'Present', source: rec && rec.source === 'Punch' ? 'Punch' : 'Biometric' };
    if (checkOut) Object.assign(set2, { checkOut, workedMinutes: Math.max(0, mins(checkOut) - mins(checkIn) - brk), earlyMinutes: shift && mins(shift.end) > mins(shift.start) ? Math.max(0, mins(shift.end) - mins(checkOut)) : 0, overBreakMinutes: SC.overBreak(shift, brk) });
    await Attendance.findOneAndUpdate({ employee: e._id, date }, { $set: set2, $setOnInsert: { breaks: [], breakMinutes: 0 } }, { upsert: true });
    await set('Applied', ''); sum.applied += list.length;
  }
  return sum;
}

/** Stores rows [{ userId, time }] for a device (each punch once) and applies the new ones. */
async function ingest(device, rows, via, importId) {
  const out = { received: rows.length, stored: 0, duplicates: 0, applied: 0, unmatched: 0, locked: 0, kept: 0, errors: [] };
  const latest = nowLocal(), fresh = [];
  rows.forEach((r, i) => {
    const uid = String(r.userId ?? '').trim(), at = normTime(r.time, r.timeOfDay);
    if (!USER_RX.test(uid)) return out.errors.length < 50 && out.errors.push({ row: i + 1, message: 'User number missing or not valid' });
    if (!at) return out.errors.length < 50 && out.errors.push({ row: i + 1, message: 'Time not understood (use 2026-12-14 09:05)' });
    if (at > latest) return out.errors.length < 50 && out.errors.push({ row: i + 1, message: `Time ${at} is in the future` });
    fresh.push({ deviceUserId: uid, at });
  });
  out.errorCount = rows.length - fresh.length;
  const stored = [];
  for (const p of fresh) {
    try { stored.push(await BiometricPunch.create({ device: device._id, ...p, via, importId })); out.stored++; }
    catch (e) { if (e.code === 11000) out.duplicates++; else throw e; }
  }
  if (stored.length) Object.assign(out, Object.fromEntries(Object.entries(await applyPunches(device, stored)).map(([k, v]) => [k, v])));
  return out;
}

/* ───────────── bringing punches in ───────────── */

/**
 * POST /api/biometric/devices/:deviceId/import (HR, Admin) multipart "file": a CSV export of the device log.
 * Columns: user number and date-time ("2026-12-14 09:05"), or user number, date and time. A header row is skipped.
 */
exports.importFile = async (req, res) => {
  const d = await loadDevice(req, res); if (!d) return;
  if (!req.file) return T.bad(res, [['file', 'Choose the CSV file exported from the device']]);
  let rows = require('./importController').parseCSV(req.file.buffer.toString('utf8'));
  if (rows.length && !normTime(rows[0][1], rows[0].length > 2 ? rows[0][2] : undefined)) rows = rows.slice(1); // a header row
  if (rows.length > MAX_ROWS) return T.bad(res, [['file', `At most ${MAX_ROWS} punches per file`]]);
  if (!rows.length) return T.bad(res, [['file', 'The file has no punches']]);
  const importId = 'BI' + Date.now().toString(36).toUpperCase();
  const r = await ingest(d, rows.map(c => ({ userId: c[0], time: c[1], timeOfDay: c.length > 2 ? c[2] : undefined })), 'File', importId);
  await S.audit(req, 'Attendance', `Imported ${r.stored} punch(es) for biometric device ${d.name} (${req.file.originalname}): ${r.applied} applied, ${r.unmatched} not linked, ${r.locked} in locked months, ${r.kept} kept, ${r.duplicates} already there, ${r.errorCount} not understood`, d.deviceId);
  ok(res, { message: `${r.stored} new punch(es) stored, ${r.applied} applied to attendance`, importId, ...r });
};

/**
 * POST /api/biometric/push – sent by the device itself (or a bridge), no sign-in. Headers X-Device-Serial and X-Device-Key;
 * body { punches: [{ userId, time }] } (at most 1000). A switched-off device or a wrong key is refused.
 */
exports.push = async (req, res) => {
  const serial = String(req.get('x-device-serial') || '').trim().toUpperCase(), key = String(req.get('x-device-key') || '');
  const d = serial && key ? await BiometricDevice.findOne({ serialKey: serial }).select('+keyHash') : null;
  const good = d && d.keyHash && crypto.timingSafeEqual(Buffer.from(d.keyHash, 'hex'), Buffer.from(hash(key), 'hex'));
  if (!good) return res.status(401).json({ success: false, message: 'Unknown device or wrong device key.' });
  if (!d.active) return res.status(403).json({ success: false, message: 'This device is switched off in the HRMS.' });
  const list = (req.body || {}).punches;
  if (!Array.isArray(list) || !list.length) return T.bad(res, [['punches', 'Send punches: [{ userId, time }]']]);
  if (list.length > 1000) return T.bad(res, [['punches', 'At most 1000 punches per request']]);
  d.lastSeenAt = new Date(); await d.save();
  const r = await ingest(d, list.map(p => ({ userId: p && p.userId, time: p && p.time })), 'Push');
  if (r.stored || r.errorCount) await AuditLog.create({ actorName: `Device ${d.name} (${d.serial})`, actorRole: 'DEVICE', area: 'Attendance', action: `Device sent ${r.received} punch(es): ${r.stored} new, ${r.applied} applied, ${r.unmatched} not linked, ${r.locked} in locked months, ${r.kept} kept, ${r.errorCount} not understood`, target: d.deviceId, ip: req.ip }).catch(() => {});
  ok(res, { stored: r.stored, duplicates: r.duplicates, applied: r.applied, unmatched: r.unmatched, locked: r.locked, kept: r.kept, errors: r.errors });
};

/** GET /api/biometric/punches?status=&deviceId=&page=&limit= (HR, Admin) – the received punches, newest first */
exports.punches = async (req, res) => {
  const q = req.query, f = {};
  if (['Applied', 'Unmatched', 'Locked', 'Kept'].includes(q.status)) f.status = q.status;
  if (q.deviceId) { const d = await BiometricDevice.findOne({ deviceId: String(q.deviceId).toUpperCase() }, '_id').lean(); f.device = d ? d._id : null; }
  const pg = T.page(q);
  const [total, rows] = await Promise.all([BiometricPunch.countDocuments(f), BiometricPunch.find(f).sort({ at: -1 }).skip(pg.skip).limit(pg.limit).lean()]);
  const devs = new Map((await BiometricDevice.find({ _id: { $in: rows.map(r => r.device) } }, 'deviceId name').lean()).map(d => [String(d._id), d])), dir = await T.directory(rows.map(r => r.employee).filter(Boolean));
  ok(res, { items: rows.map(r => ({ device: (devs.get(String(r.device)) || {}).deviceId || '', deviceName: (devs.get(String(r.device)) || {}).name || '', deviceUserId: r.deviceUserId, at: r.at, status: r.status, note: r.note || '', via: r.via, ...(r.employee ? T.person(dir.get(String(r.employee))) : {}) })), pagination: T.pageMeta(pg, total) });
};

exports._test = { normTime, applyPunches };
