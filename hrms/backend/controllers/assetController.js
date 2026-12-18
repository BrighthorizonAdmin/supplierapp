/**
 * Assets (company equipment).
 *
 *   ADMIN      full inventory: add, edit, assign, return, condition, repaired, retire, history
 *   Everyone   their own assigned assets (GET /mine) and asking for an asset (a helpdesk request to the Admin team)
 *   HR, MANAGER no asset administration
 *
 * Every change adds an AssetHistory row; history is never rewritten.
 */
const Asset = require('../models/Asset');
const AssetHistory = require('../models/AssetHistory');
const Employee = require('../models/Employee');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const { selfEmployee } = require('../services/employeeAccess');
const { withTransaction } = require('../services/txn');
const helpdesk = require('./helpdeskController');
const { TYPES, CONDITIONS } = Asset;

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const REPAIR = ['Needs repair', 'Damaged'];

const out = (a, dir) => {
  const h = a.holder && dir ? dir.get(String(a.holder)) : null;
  return { tag: a.tag, type: a.type, model: a.model, serial: a.serial, condition: a.condition, status: a.status, holder: h ? h.name : '', holderId: h ? h.employeeId : '', since: a.since || '', value: a.value || 0, warrantyUntil: a.warrantyUntil || '' };
};

async function load(req, res) {
  const a = await Asset.findOne({ tag: String(req.params.tag || '').toUpperCase() });
  if (!a) { T.fail(res, 404, 'Asset not found'); return null; }
  return a;
}
const event = async (req, a, action, extra = {}, session = null) => AssetHistory.create([{ asset: a._id, tag: a.tag, action, date: T.today(), by: req.user._id, byName: await S.actorName(req), ...extra }], session ? { session } : {});

/** GET /api/assets?status=&type=&q=&page=&limit= (Admin) */
exports.list = async (req, res) => {
  const q = req.query, f = {};
  if (q.status) f.status = T.clean(q.status, 20);
  if (q.type && TYPES.includes(q.type)) f.type = q.type;
  if (q.q) {
    const rx = new RegExp(T.esc(T.clean(q.q, 60)), 'i');
    const people = await Employee.find({ $or: [{ name: rx }, { employeeId: rx }] }, '_id').lean();
    f.$or = [{ tag: rx }, { model: rx }, { serial: rx }, { type: rx }, { holder: { $in: people.map(p => p._id) } }];
  }
  const pg = T.page(q);
  const [total, rows, counts] = await Promise.all([
    Asset.countDocuments(f), Asset.find(f).sort({ status: 1, tag: 1 }).skip(pg.skip).limit(pg.limit).lean(),
    Asset.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const dir = await T.directory(rows.map(r => r.holder).filter(Boolean));
  const needRepair = await Asset.countDocuments({ status: 'Assigned', condition: { $in: REPAIR } });
  ok(res, { items: rows.map(a => out(a, dir)), counts: Object.fromEntries(counts.map(c => [c._id, c.n])), assignedNeedingRepair: needRepair, pagination: T.pageMeta(pg, total) });
};

/** GET /api/assets/mine – assets assigned to the signed-in employee (every role) */
exports.mine = async (req, res) => {
  const me = await selfEmployee(req);
  if (!me) return ok(res, { items: [] });
  const rows = await Asset.find({ holder: me._id, status: 'Assigned' }).sort({ since: -1 }).lean();
  ok(res, { items: rows.map(a => ({ ...out(a), holder: me.name, holderId: me.employeeId })) });
};

/** GET /api/assets/assigned (Admin, HR) – read-only list of who holds what, for exit clearance and the employee profile.
 *  HR gets no serials, no stock and no actions: only what it needs to collect equipment from people who leave. */
exports.assigned = async (req, res) => {
  const rows = await Asset.find({ status: 'Assigned' }).sort({ tag: 1 }).lean();
  const dir = await T.directory(rows.map(r => r.holder));
  ok(res, { items: rows.map(a => { const h = dir.get(String(a.holder)) || {}; return { tag: a.tag, type: a.type, model: a.model, status: a.status, holder: h.name || '', holderId: h.employeeId || '', since: a.since || '' }; }) });
};

/** GET /api/assets/:tag – Admin, or the person holding it */
exports.getOne = async (req, res) => {
  const a = await load(req, res); if (!a) return;
  if (req.role !== 'ADMIN') { const me = await selfEmployee(req); if (!me || !a.holder || !a.holder.equals(me._id)) return T.fail(res, 404, 'Asset not found'); }
  ok(res, { item: out(a, await T.directory(a.holder ? [a.holder] : [])) });
};

/** GET /api/assets/:tag/history (Admin) */
exports.history = async (req, res) => {
  const a = await load(req, res); if (!a) return;
  const rows = await AssetHistory.find({ asset: a._id }).sort({ createdAt: -1 }).lean();
  ok(res, { item: out(a, await T.directory(a.holder ? [a.holder] : [])), history: rows.map(h => ({ action: h.action, date: h.date, employee: h.employeeName || '', condition: h.condition || '', note: h.note || '', by: h.byName || '', at: h.createdAt })) });
};

function readAsset(b, partial) {
  const errs = [], v = {};
  if (!partial || b.type !== undefined) { v.type = b.type; if (!TYPES.includes(v.type)) errs.push(['type', 'Choose a type']); }
  if (!partial) { v.tag = T.clean(b.tag, 30).toUpperCase(); if (!/^[A-Z0-9][A-Z0-9-]{1,29}$/.test(v.tag)) errs.push(['tag', 'Asset tag: letters, numbers and dashes, e.g. BV-LT-060']); }
  if (!partial || b.model !== undefined) { v.model = T.clean(b.model, 120); if (v.model.length < 2) errs.push(['model', 'Give the make and model']); }
  if (!partial || b.serial !== undefined) { v.serial = T.clean(b.serial, 60); if (v.serial.length < 2) errs.push(['serial', 'Give the serial number']); }
  if (!partial || b.condition !== undefined) { v.condition = b.condition || 'Good'; if (!CONDITIONS.includes(v.condition)) errs.push(['condition', `Condition must be one of: ${CONDITIONS.join(', ')}`]); }
  if (b.value !== undefined && b.value !== '') { v.value = Math.round(Number(b.value)); if (!(v.value >= 0 && v.value <= 10000000)) errs.push(['value', 'Replacement value in rupees']); }
  if (b.warrantyUntil !== undefined) { v.warrantyUntil = b.warrantyUntil || undefined; if (v.warrantyUntil && !T.isoOk(v.warrantyUntil)) errs.push(['warrantyUntil', 'Warranty date must look like 2027-06-30']); }
  return { v, errs };
}
const dupError = e => (e && e.code === 11000 ? (Object.keys(e.keyPattern || {})[0] === 'tag' ? ['tag', 'That asset tag is already used'] : ['serial', 'An asset with this serial number already exists']) : null);

/** POST /api/assets (Admin) { type, tag, model, serial, condition } */
exports.create = async (req, res) => {
  const { v, errs } = readAsset(req.body || {}, false);
  if (errs.length) return T.bad(res, errs);
  let a;
  try { a = await Asset.create({ ...v, status: REPAIR.includes(v.condition) ? 'Under repair' : 'In stock', createdBy: req.user._id, updatedBy: req.user._id }); }
  catch (e) { const d = dupError(e); if (d) return T.bad(res, [d]); throw e; }
  await event(req, a, 'Added', { condition: a.condition, note: `${a.type} added to stock` });
  await S.audit(req, 'Assets', `Added ${a.tag} (${a.model})`, a.tag);
  ok(res, { message: `${a.tag} added to stock`, item: out(a) }, 201);
};

/** PUT /api/assets/:tag (Admin) { type?, model?, serial? } */
exports.update = async (req, res) => {
  const a = await load(req, res); if (!a) return;
  const { v, errs } = readAsset(req.body || {}, true);
  delete v.condition; // condition has its own endpoint (it can send the asset for repair)
  if (errs.length) return T.bad(res, errs);
  const changed = Object.keys(v).filter(k => a[k] !== v[k]);
  if (!changed.length) return ok(res, { message: 'Nothing changed', item: out(a) });
  Object.assign(a, v, { updatedBy: req.user._id });
  try { await a.save(); } catch (e) { const d = dupError(e); if (d) return T.bad(res, [d]); throw e; }
  await event(req, a, 'Edited', { note: `Changed ${changed.join(', ')}` });
  await S.audit(req, 'Assets', `Edited ${a.tag}`, a.tag, changed);
  ok(res, { message: `${a.tag} updated`, item: out(a) });
};

/** POST /api/assets/:tag/assign (Admin) { employeeId, since?, condition? } – only an asset in stock */
exports.assign = async (req, res) => {
  const a = await load(req, res); if (!a) return;
  if (a.status !== 'In stock') return T.fail(res, 409, a.status === 'Assigned' ? `${a.tag} is already assigned. Record its return first.` : `${a.tag} is ${a.status.toLowerCase()} and cannot be assigned.`);
  const b = req.body || {}, since = b.since || T.today(), cond = b.condition || a.condition, errs = [];
  if (!T.isoOk(since) || since > T.today()) errs.push(['since', 'Handover date must be today or earlier']);
  if (!CONDITIONS.includes(cond)) errs.push(['condition', 'Choose a condition']);
  else if (REPAIR.includes(cond)) errs.push(['condition', 'An asset that needs repair cannot be handed over']);
  if (errs.length) return T.bad(res, errs);
  const emp = await S.findEmployee(req, res, b.employeeId); if (!emp) return;
  if (!emp.isActive || emp.status === 'Exited') return T.fail(res, 409, `${emp.name} is no longer active.`);
  const doj = emp.dateOfJoining ? new Date(emp.dateOfJoining).toISOString().slice(0, 10) : ''; // HR-113: not before they joined
  if (doj && since < doj) return T.bad(res, [['since', `${emp.name} joined on ${doj}; the handover date cannot be earlier`]]);
  const done = await withTransaction(async session => {
    const x = await Asset.findOneAndUpdate({ _id: a._id, status: 'In stock' }, { $set: { status: 'Assigned', holder: emp._id, since, condition: cond, updatedBy: req.user._id } }, { new: true, session });
    if (!x) return null;
    await event(req, x, 'Assigned', { employee: emp._id, employeeName: emp.name, condition: cond, date: since }, session);
    return x;
  });
  if (!done) return T.fail(res, 409, a.status === 'Assigned' ? `${a.tag} is already assigned. Record its return first.` : `${a.tag} is ${a.status.toLowerCase()} and cannot be assigned.`);
  await S.audit(req, 'Assets', `Assigned ${a.tag} to ${emp.name}`, a.tag);
  const ex = await require('../services/assetExit').sync(emp._id, `${a.tag} handed over`); // HR-113: reopens the exit item if they are leaving
  ok(res, { message: `${a.tag} assigned to ${emp.name}${ex ? `. ${emp.name} is leaving: "Company assets returned" on exit ${ex.exitId} is open again.` : ''}` });
};

/** POST /api/assets/:tag/return (Admin) { condition, note? } – back to stock, or to repair if it needs it */
exports.returnAsset = async (req, res) => {
  const a = await load(req, res); if (!a) return;
  const b = req.body || {}, cond = b.condition || a.condition, note = T.clean(b.note, 300);
  if (!CONDITIONS.includes(cond)) return T.bad(res, [['condition', 'Choose the condition on return']]);
  const holder = a.holder ? await Employee.findById(a.holder, 'name').lean() : null;
  const status = REPAIR.includes(cond) ? 'Under repair' : 'In stock';
  const done = await withTransaction(async session => {
    const x = await Asset.findOneAndUpdate({ _id: a._id, status: 'Assigned' }, { $set: { status, holder: null, since: null, condition: cond, updatedBy: req.user._id } }, { new: true, session });
    if (!x) return null;
    await event(req, x, 'Returned', { employee: a.holder, employeeName: holder ? holder.name : '', condition: cond, note }, session);
    return x;
  });
  if (!done) return T.fail(res, 409, `${a.tag} is not assigned to anyone.`);
  await S.audit(req, 'Assets', `${a.tag} returned by ${holder ? holder.name : '—'} (${cond.toLowerCase()})`, a.tag);
  const ex = await require('../services/assetExit').sync(a.holder, `${a.tag} returned`); // HR-113: the last return clears the exit item
  ok(res, { message: `${a.tag} returned${status === 'Under repair' ? ' and sent for repair' : ' to stock'}${ex && ex.done ? `. All assets are back: "Company assets returned" is ticked on exit ${ex.exitId}.` : ''}` });
};

/** POST /api/assets/:tag/condition (Admin) { condition, note? } – an unassigned asset that needs repair goes to repair */
exports.condition = async (req, res) => {
  const a = await load(req, res); if (!a) return;
  const b = req.body || {}, cond = b.condition, note = T.clean(b.note, 300);
  if (!CONDITIONS.includes(cond)) return T.bad(res, [['condition', 'Choose a condition']]);
  if (a.status === 'Retired') return T.fail(res, 409, `${a.tag} is retired.`);
  if (cond === a.condition) return ok(res, { message: 'Nothing changed' });
  const set = { condition: cond, updatedBy: req.user._id };
  if (a.status === 'In stock' && REPAIR.includes(cond)) set.status = 'Under repair';
  await Asset.updateOne({ _id: a._id }, { $set: set });
  await event(req, a, 'Condition', { condition: cond, note: note || `Condition ${a.condition} → ${cond}` });
  await S.audit(req, 'Assets', `${a.tag} condition ${a.condition} → ${cond}`, a.tag);
  ok(res, { message: `${a.tag}: condition ${cond.toLowerCase()}${set.status ? '; sent for repair' : ''}` });
};

/** POST /api/assets/:tag/repaired (Admin) – back in stock in good condition */
exports.repaired = async (req, res) => {
  const a = await load(req, res); if (!a) return;
  const note = T.clean((req.body || {}).note, 300);
  const x = await Asset.findOneAndUpdate({ _id: a._id, status: 'Under repair' }, { $set: { status: 'In stock', condition: 'Good', updatedBy: req.user._id } }, { new: true });
  if (!x) return T.fail(res, 409, `${a.tag} is not under repair.`);
  await event(req, x, 'Repaired', { condition: 'Good', note: note || 'Repaired and back in stock' });
  await S.audit(req, 'Assets', `${a.tag} repaired`, a.tag);
  ok(res, { message: `${a.tag} back in stock` });
};

/** POST /api/assets/:tag/retire (Admin) { note? } – not while someone holds it */
exports.retire = async (req, res) => {
  const a = await load(req, res); if (!a) return;
  const note = T.clean((req.body || {}).note, 300);
  const x = await Asset.findOneAndUpdate({ _id: a._id, status: { $in: ['In stock', 'Under repair'] } }, { $set: { status: 'Retired', updatedBy: req.user._id } }, { new: true });
  if (!x) return T.fail(res, 409, a.status === 'Assigned' ? `${a.tag} is assigned. Record its return first.` : `${a.tag} is already retired.`);
  await event(req, x, 'Retired', { note: note || 'Retired' });
  await S.audit(req, 'Assets', `Retired ${a.tag}`, a.tag);
  ok(res, { message: `${a.tag} retired` });
};

/** POST /api/assets/requests { subject, details, priority? } – anyone asks for an asset: a helpdesk request to the Admin team */
exports.request = (req, res) => {
  const b = req.body || {};
  req.body = { category: 'Asset request', priority: b.priority || 'Medium', subject: b.subject, details: b.details };
  return helpdesk.create(req, res);
};
