const Employee = require('../models/Employee');
const EmploymentHistory = require('../models/EmploymentHistory');
const EmployeeExit = require('../models/EmployeeExit');
const CorrectionRequest = require('../models/CorrectionRequest');
const EmployeeDocument = require('../models/EmployeeDocument');
const SalaryRevision = require('../models/SalaryRevision');
const HrMaster = require('../models/HrMaster');
const Counter = require('../models/Counter');
const User = require('../models/User');
const { scopeIds, selfEmployee, isHR, accessLevel } = require('../services/employeeAccess');
const F = require('../services/employeeFields');
const S = require('../services/employeeService');
const { revokeAllForUser } = require('../services/session');
const { fmtSize } = require('../services/fileStore');
const { decrypt } = require('../utils/fieldCrypto');

const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
const escRx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ok = (res, body, status = 200) => res.status(status).json({ success: true, ...body });
const forbid = (res, m = 'You do not have permission to do this.') => res.status(403).json({ success: false, message: m });

async function nextEmployeeId() {
  const ids = await Employee.find({}, 'employeeId').lean();
  const max = ids.reduce((a, e) => Math.max(a, Number(String(e.employeeId).slice(3)) || 0), 1000);
  return 'BV-' + String(await Counter.next('employeeId', max)).padStart(4, '0');
}
const addMonthsMY = (my, n) => { const [m, y] = String(my).split(' '); const d = new Date(Date.UTC(+y, F.MON.indexOf(m) + n, 1)); return `${F.MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const probEnd = e => e.probationEnd || addMonthsMY(F.monYear(F.isoDate(e.dateOfJoining)), e.probationMonths ?? 6);
const linkedAdmin = async emp => emp.user && (await User.exists({ _id: emp.user, role: 'ADMIN' }));
const nameTaken = (name, notId) => Employee.exists({ name: new RegExp(`^${escRx(name)}$`, 'i'), status: { $ne: 'Exited' }, ...(notId ? { _id: { $ne: notId } } : {}) });

/* ───────────── list, profile, sync ───────────── */

/** GET /api/employees  ?q=&dep=&loc=&st=&type=&sort=name|doj|dep|id&page=1&limit=25&includeInactive=1 */
exports.list = async (req, res) => {
  const scope = await scopeIds(req);
  const q = req.query, filter = {};
  if (scope) filter._id = { $in: scope };
  if (!(isHR(req) && q.includeInactive === '1')) filter.isActive = true;
  for (const [k, path] of [['dep', 'department'], ['loc', 'office'], ['st', 'status'], ['type', 'employmentType']]) {
    if (typeof q[k] === 'string' && q[k] && q[k] !== 'All') filter[path] = F.clean(q[k], 80);
  }
  const term = typeof q.q === 'string' ? F.clean(q.q, 80) : '';
  if (term) { const rx = new RegExp(escRx(term), 'i'); filter.$or = [{ name: rx }, { employeeId: rx }, { designation: rx }, { workEmail: rx }, { phone: rx }]; }
  const sort = { name: { name: 1 }, doj: { dateOfJoining: -1, name: 1 }, dep: { department: 1, name: 1 }, id: { employeeId: 1 } }[q.sort] || { name: 1 };
  const limit = Math.min(100, Math.max(1, parseInt(q.limit, 10) || 25));
  const total = await Employee.countDocuments(filter);
  const pages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(pages, Math.max(1, parseInt(q.page, 10) || 1));
  const items = await Employee.find(filter).sort(sort).skip((page - 1) * limit).limit(limit);
  const names = await S.managerNames(items.map(e => e.reportingManager).filter(Boolean));
  const me = await selfEmployee(req);
  const employees = items.map(e => { const own = me && me._id.equals(e._id); return F.toClient(e, isHR(req) ? 'hr' : own ? 'self' : 'team', { managerName: names.get(String(e.reportingManager)), maskIds: !own }); });
  return ok(res, { total, page, limit, pages, employees });
};

/** GET /api/employees/:id */
exports.getOne = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id, { withNotes: isHR(req) });
  if (!emp) return;
  const level = await accessLevel(req, emp);
  if (level === 'public') return forbid(res, req.role === 'EMPLOYEE' ? 'You can only view your own profile.' : 'This employee is not in your team.');
  const employee = await S.serialize(req, emp, level);
  // HR or Admin opening someone else's full record sees their bank and statutory identifiers: that view is logged
  const me = level === 'hr' && await selfEmployee(req);
  if (level === 'hr' && !(me && me._id.equals(emp._id)) && Object.keys(F.ENC).some(k => employee[k])) {
    await S.audit(req, 'People', `Viewed the bank and statutory details of ${emp.name}`, emp.employeeId, Object.keys(F.ENC).filter(k => employee[k]).map(k => F.LABEL[k]));
  }
  return ok(res, { access: level, employee });
};

/** GET /api/employees/me */
exports.me = async (req, res) => {
  let me = await selfEmployee(req);
  if (!me) return res.status(404).json({ success: false, message: 'Your login is not linked to an employee record yet. Ask HR.' });
  if (isHR(req)) me = await Employee.findById(me._id).select('+hrNotes');
  return ok(res, { employee: await S.serialize(req, me, isHR(req) ? 'hr' : 'self') });
};

const historyRow = (h, empId, redact) => ({ id: String(h._id), emp: empId, date: h.effectiveDate, type: h.type, detail: redact ? S.redactPay(h.detail) : h.detail, by: h.byName || '', at: h.createdAt });
const exitRow = (x, e) => ({ id: x.exitId, name: e.name, des: e.designation, dep: e.department, type: x.type, applied: x.resignationDate, lwd: x.lastWorkingDay, reason: x.reason, rehire: x.rehire, status: x.status, checklist: x.checklist, fnf: x.fnf, hist: x.hist, loginDisabled: !!x.loginDisabled });
const corrRow = (r, e) => ({ id: r.requestId, name: e.name, field: r.field, label: r.label, old: decrypt(r.oldValue), val: decrypt(r.newValue), reason: r.reason, file: r.proof && r.proof.originalName ? r.proof.originalName : '', status: r.status, date: F.isoDate(r.createdAt), rejReason: r.rejectReason || undefined, by: r.decidedByName || undefined });
const docRow = (d, e) => ({
  id: d.docId, emp: e.name, empId: e.employeeId, cat: d.category, title: d.title, date: F.isoDate(d.current.uploadedAt), by: d.current.uploadedByName || '', size: fmtSize(d.current.size || 0),
  restricted: d.restricted, expiry: d.expiryDate || undefined, lastNote: d.current.note || undefined, fileName: d.current.originalName,
  vers: d.versions.map(v => ({ v: v.version, date: F.isoDate(v.uploadedAt), by: v.uploadedByName || '', size: fmtSize(v.size || 0), name: v.originalName, note: v.note || '' })), server: true,
});
exports.historyRow = historyRow; exports.exitRow = exitRow; exports.corrRow = corrRow; exports.docRow = docRow;

/**
 * GET /api/employees/sync: everything the Employees screens need in one call, already limited to what this user may see.
 * Everyone gets the public directory (name, designation, department, manager, office, status) of all employees.
 */
exports.sync = async (req, res) => {
  const hr = isHR(req), scope = await scopeIds(req), me = await selfEmployee(req);
  const inScope = id => hr || (scope || []).some(s => s.equals(id));
  const all = await (hr ? Employee.find({}).select('+hrNotes') : Employee.find({})).sort({ employeeId: 1 });
  const byId = new Map(all.map(e => [String(e._id), e]));
  const name = id => (byId.get(String(id)) || {}).name || '—';
  const level = e => (hr ? 'hr' : me && me._id.equals(e._id) ? 'self' : inScope(e._id) ? 'team' : 'public');
  // identifiers are masked for everyone except their owner; the full value comes from GET /api/employees/:id (logged)
  const employees = all.map(e => F.toClient(e, level(e), { managerName: e.reportingManager ? name(e.reportingManager) : '—', maskIds: !(me && me._id.equals(e._id)) }));

  const scopeFilter = hr ? {} : { employee: { $in: scope || [] } };
  const [hist, exits, corr, docs, revs] = await Promise.all([
    EmploymentHistory.find(scopeFilter).sort({ effectiveDate: -1, createdAt: -1 }).lean(),
    EmployeeExit.find(scopeFilter).lean(),
    CorrectionRequest.find(hr ? {} : { employee: me ? me._id : null }).sort({ createdAt: -1 }).lean(),
    EmployeeDocument.find({ ...scopeFilter, isDeleted: false }).sort({ updatedAt: -1 }).lean(),
    SalaryRevision.find(hr ? {} : { employee: me ? me._id : null }).lean(),
  ]);
  const emp = id => byId.get(String(id));
  return ok(res, {
    role: req.role,
    self: me ? { id: me.employeeId, name: me.name, des: me.designation, loc: me.office } : null,
    employees,
    history: hist.filter(h => emp(h.employee)).map(h => historyRow(h, emp(h.employee).employeeId, !hr && !(me && me._id.equals(h.employee)))),
    exits: exits.filter(x => emp(x.employee)).map(x => exitRow(x, emp(x.employee))),
    corrReqs: corr.filter(r => emp(r.employee)).map(r => corrRow(r, emp(r.employee))),
    docs: docs.filter(d => emp(d.employee) && (hr || (me && me._id.equals(d.employee)) || !d.restricted)).map(d => docRow(d, emp(d.employee))),
    salRev: revs.filter(r => emp(r.employee)).map(r => ({ id: r.revisionId, emp: emp(r.employee).name, from: r.effectiveMonth, gross: r.monthlyGross, note: r.note || '' })),
    masters: await S.getMasters(),
  });
};

/* ───────────── create, edit ───────────── */

async function checkAll(req, body, { current, isCreate }) {
  const masters = await S.getMasters();
  const v = F.validateEmployee(body, { current, masters, isCreate });
  let mgr;
  if (Object.prototype.hasOwnProperty.call(body, 'mgr')) {
    mgr = await S.resolveManager(body.mgr, current);
    if (mgr.error) v.errors.push(['mgr', mgr.error]);
  }
  if (v.values.name && (isCreate || v.values.name.toLowerCase() !== current.name.toLowerCase()) && (await nameTaken(v.values.name, current && current._id))) {
    v.errors.push(['name', 'An active employee already has this name. Add an initial or surname so people can tell them apart.']);
  }
  v.dupErrors = await S.duplicateErrors(v.values, current && current._id);
  return { ...v, mgr };
}

/** POST /api/employees (HR, Admin) */
exports.create = async (req, res) => {
  const body = req.body || {};
  if (body.ctc !== undefined && !isHR(req)) delete body.ctc;
  const { errors, dupErrors, set, values, mgr } = await checkAll(req, body, { isCreate: true });
  if (errors.length) return S.sendErrors(res, [...errors, ...dupErrors]);
  if (dupErrors.length) return S.sendErrors(res, dupErrors, 409);

  const employeeId = await nextEmployeeId();
  const emp = new Employee({ employeeId, status: 'Probation', createdBy: req.user._id, updatedBy: req.user._id });
  emp.set(set);
  emp.reportingManager = mgr ? mgr.id : null;
  if (!emp.shift) emp.shift = undefined;
  // a login with the same email gets linked to this record
  if (emp.workEmail) {
    const u = await User.findOne({ email: emp.workEmail }, '_id');
    if (u && !(await Employee.exists({ user: u._id }))) emp.user = u._id;
  }
  try { await emp.save(); } catch (err) {
    const d = S.duplicateKeyError(err); if (d) return S.sendErrors(res, [d], 409);
    throw err;
  }
  await S.addHistory(req, emp, 'Joined', `${emp.designation} · ${emp.department} · ${emp.office}${body.source ? ` (${F.clean(body.source, 40)})` : ''}`, F.isoDate(emp.dateOfJoining));
  await S.audit(req, 'People', `Added employee ${emp.name}`, employeeId, Object.keys(values).map(k => F.LABEL[k] || k));
  return ok(res, { message: `${emp.name} added as ${employeeId}`, employee: await S.serialize(req, emp, 'hr') }, 201);
};

/** PUT /api/employees/:id (HR, Admin): edit any tab of the record */
exports.update = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id);
  if (!emp) return;
  const body = F.stripMasked(req.body || {});
  const before = F.toClient(emp, 'hr', { managerName: (await S.managerNames([emp.reportingManager])).get(String(emp.reportingManager)) || '—' });
  const { errors, dupErrors, set, values, mgr } = await checkAll(req, body, { current: emp });
  if (errors.length) return S.sendErrors(res, [...errors, ...dupErrors]);
  if (dupErrors.length) return S.sendErrors(res, dupErrors, 409);

  const oldShift = emp.shift;
  emp.set(set);
  if (mgr) emp.reportingManager = mgr.id;
  emp.updatedBy = req.user._id;
  const after = F.toClient(emp, 'hr', { managerName: mgr ? (mgr.name || '—') : before.mgr });
  const changed = Object.keys(F.LABEL).filter(k => JSON.stringify(before[k] ?? '') !== JSON.stringify(after[k] ?? ''));
  if (!changed.length) return ok(res, { message: 'Nothing has changed', employee: await S.serialize(req, emp, 'hr') });
  try { await emp.save(); } catch (err) {
    const d = S.duplicateKeyError(err); if (d) return S.sendErrors(res, [d], 409);
    throw err;
  }
  if (changed.includes('shift')) await require('../services/schedule').noteShiftChange(req, emp, oldShift, await S.actorName(req));
  const job = changed.filter(k => F.JOB_FIELDS[k]);
  if (job.length) {
    await S.addHistory(req, emp, 'Record update', job.map(k => `${F.JOB_FIELDS[k]} ${before[k] || '—'} → ${after[k] || '—'}`).join('; '), S.localToday(),
      { changes: job.map(k => ({ field: k, from: String(before[k] ?? ''), to: String(after[k] ?? '') })) });
  }
  await S.audit(req, 'People', `Updated employee record of ${emp.name}`, emp.employeeId, changed.map(k => F.LABEL[k] || k));
  return ok(res, { message: `${emp.name} updated`, changed: changed.map(k => F.LABEL[k] || k), employee: await S.serialize(req, emp, 'hr') });
};

/** PATCH /api/employees/:id/self: the employee edits their own contact and emergency details */
exports.selfUpdate = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id);
  if (!emp) return;
  if ((await accessLevel(req, emp)) !== 'self') return forbid(res, 'You can only edit your own details.');
  const allowed = ['phone', 'pemail', 'addr', 'ec', 'ecPhone'];
  const extra = Object.keys(req.body || {}).filter(k => !allowed.includes(k));
  if (extra.length) return forbid(res, `These fields are changed by HR: ${extra.map(k => F.LABEL[k] || k).join(', ')}. Send a correction request instead.`);
  const body = Object.fromEntries(allowed.filter(k => req.body[k] !== undefined).map(k => [k, req.body[k]]));
  const masters = await S.getMasters();
  const v = F.validateEmployee(body, { current: emp, masters });
  const dup = await S.duplicateErrors({ phone: v.values.phone }, emp._id);
  if (v.errors.length || dup.length) return S.sendErrors(res, [...v.errors, ...dup], dup.length && !v.errors.length ? 409 : 400);
  emp.set(v.set); emp.updatedBy = req.user._id;
  await emp.save();
  await S.audit(req, 'People', 'Updated own contact and emergency details', emp.employeeId, Object.keys(body).map(k => F.LABEL[k] || k));
  return ok(res, { message: 'Your details are saved', employee: await S.serialize(req, emp, 'self') });
};

/** PUT /api/employees/:id/photo  { photo: "data:image/jpeg;base64,…" } (the person or HR) */
exports.setPhoto = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id);
  if (!emp) return;
  const lv = await accessLevel(req, emp);
  if (!['self', 'hr'].includes(lv)) return forbid(res);
  const p = String((req.body || {}).photo || '');
  const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(p);
  if (!m || p.length > 120000) return S.sendErrors(res, [['photo', 'Send a JPG or PNG image under 80 KB']]);
  const b = Buffer.from(m[2], 'base64');
  const isJpg = b[0] === 0xff && b[1] === 0xd8, isPng = b[0] === 0x89 && b[1] === 0x50;
  if (!(m[1] === 'jpeg' ? isJpg : isPng)) return S.sendErrors(res, [['photo', 'The image could not be read']]);
  emp.photo = p; emp.updatedBy = req.user._id;
  await emp.save();
  await S.audit(req, 'People', lv === 'self' ? 'Updated own profile photo' : `Updated the profile photo of ${emp.name}`, emp.employeeId);
  return ok(res, { message: 'Profile photo updated' });
};

/** POST /api/employees/:id/deactivate  { reason } (HR, Admin): soft deactivation, the record is kept */
exports.deactivate = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id);
  if (!emp) return;
  const me = await selfEmployee(req);
  if (me && me._id.equals(emp._id)) return forbid(res, 'You cannot deactivate your own record.');
  if (req.role === 'HR' && (await linkedAdmin(emp))) return forbid(res, 'Only an Admin can deactivate an administrator.');
  if (!emp.isActive) return res.status(409).json({ success: false, message: `${emp.name} is already deactivated` });
  const reason = F.clean((req.body || {}).reason, 300);
  if (!reason) return S.sendErrors(res, [['reason', 'Give a reason for deactivating']]);
  Object.assign(emp, { isActive: false, deactivatedAt: new Date(), deactivatedBy: req.user._id, deactivationReason: reason, updatedBy: req.user._id });
  await emp.save();
  if (emp.user) { await User.updateOne({ _id: emp.user }, { $set: { isActive: false } }); await revokeAllForUser(emp.user, 'employee deactivated'); }
  await S.addHistory(req, emp, 'Deactivated', reason, S.localToday());
  await S.audit(req, 'People', `Deactivated the record of ${emp.name}`, emp.employeeId);
  return ok(res, { message: `${emp.name} deactivated. The record and its history are kept.` });
};

/** POST /api/employees/:id/reactivate (HR, Admin) */
exports.reactivate = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id);
  if (!emp) return;
  if (emp.isActive) return res.status(409).json({ success: false, message: `${emp.name} is already active` });
  if (req.role === 'HR' && (await linkedAdmin(emp))) return forbid(res, 'Only an Admin can reactivate an administrator.');
  Object.assign(emp, { isActive: true, deactivatedAt: undefined, deactivatedBy: undefined, deactivationReason: undefined, updatedBy: req.user._id });
  await emp.save();
  if (emp.user && emp.status !== 'Exited') await User.updateOne({ _id: emp.user }, { $set: { isActive: true } });
  await S.addHistory(req, emp, 'Reactivated', 'Record reactivated', S.localToday());
  await S.audit(req, 'People', `Reactivated the record of ${emp.name}`, emp.employeeId);
  return ok(res, { message: `${emp.name} reactivated` });
};

/* ───────────── history, notes ───────────── */

/** GET /api/employees/:id/history */
exports.history = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id);
  if (!emp) return;
  const lv = await accessLevel(req, emp);
  if (lv === 'public') return forbid(res);
  const list = await EmploymentHistory.find({ employee: emp._id }).sort({ effectiveDate: -1, createdAt: -1 }).lean();
  return ok(res, { history: list.map(h => historyRow(h, emp.employeeId, lv === 'team')) });
};

/** POST /api/employees/:id/notes  { text } (HR, Admin; private to them) */
exports.addNote = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id, { withNotes: true });
  if (!emp) return;
  const text = F.clean((req.body || {}).text, 2000, true);
  if (!text) return S.sendErrors(res, [['text', 'Write a note first']]);
  emp.hrNotes.push({ text, by: req.user._id, byName: await S.actorName(req), date: new Date() });
  await emp.save();
  await S.audit(req, 'People', `Added an HR note on ${emp.name}`, emp.employeeId);
  return ok(res, { message: 'Note added', notes: F.toClient(emp, 'hr').notes }, 201);
};

/** DELETE /api/employees/:id/notes/:noteId (HR, Admin) */
exports.deleteNote = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id, { withNotes: true });
  if (!emp) return;
  const n = S.isObjectId(req.params.noteId) && emp.hrNotes.id(req.params.noteId);
  if (!n) return res.status(404).json({ success: false, message: 'Note not found' });
  n.deleteOne();
  await emp.save();
  await S.audit(req, 'People', `Deleted an HR note on ${emp.name}`, emp.employeeId);
  return ok(res, { message: 'Note deleted' });
};

/* ───────────── promotion, transfer, salary, probation, leave quota ───────────── */

async function saveRevision(req, emp, month, gross, prev, note) {
  const n = await Counter.next('salaryRevision', 1);
  return SalaryRevision.findOneAndUpdate({ employee: emp._id, effectiveMonth: month },
    { $set: { monthlyGross: gross, previousGross: prev || undefined, note, createdBy: req.user._id }, $setOnInsert: { revisionId: 'SR' + n } }, { upsert: true, new: true });
}

/** POST /api/employees/:id/changes  { kind, eff, des, grade, dep, loc, mgr, type, gross, prevGross, note } (HR, Admin) */
exports.changeEmployment = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id);
  if (!emp) return;
  const b = req.body || {};
  const KINDS = ['Promotion', 'Transfer', 'Reporting change', 'Salary revision', 'Employment type'];
  const errors = [];
  if (!KINDS.includes(b.kind)) errors.push(['kind', 'Choose the type of change']);
  if (!F.validDate(String(b.eff || ''))) errors.push(['eff', 'Effective date must be a date']);
  if (emp.status === 'Exited') errors.push(['kind', `${emp.name} has exited`]);
  const pick = Object.fromEntries(['des', 'grade', 'dep', 'loc', 'type'].filter(k => b[k] !== undefined && b[k] !== '').map(k => [k, b[k]]));
  const v = F.validateEmployee(pick, { current: emp, masters: await S.getMasters() });
  errors.push(...v.errors);
  let mgr;
  if (b.mgr !== undefined && b.mgr !== '') { mgr = await S.resolveManager(b.mgr, emp); if (mgr.error) errors.push(['mgr', mgr.error]); }
  const gross = b.gross === undefined || b.gross === '' ? null : Number(b.gross), prev = Number(b.prevGross) || 0;
  if (gross !== null && !(gross > 0 && gross < 1e8)) errors.push(['gross', 'Monthly gross must be a positive amount']);
  if (errors.length) return S.sendErrors(res, errors);

  const before = F.toClient(emp, 'hr', { managerName: (await S.managerNames([emp.reportingManager])).get(String(emp.reportingManager)) || '—' });
  emp.set(v.set);
  if (mgr) emp.reportingManager = mgr.id;
  const after = F.toClient(emp, 'hr', { managerName: mgr ? mgr.name || '—' : before.mgr });
  const L = { des: 'Designation', grade: 'Grade', dep: 'Department', loc: 'Location', mgr: 'Reports to', type: 'Employment type' };
  const keys = Object.keys(L).filter(k => before[k] !== after[k]);
  const ch = keys.map(k => `${L[k]} ${before[k]} → ${after[k]}`);
  const month = String(b.eff).slice(0, 7);
  const payChange = gross !== null && Math.round(gross) !== Math.round(prev);
  if (payChange) ch.push(`Monthly gross ${inr(prev)} → ${inr(gross)} from ${F.monYear(month + '-01')}`);
  if (!ch.length) return S.sendErrors(res, [['kind', 'Nothing has changed']]);
  const note = F.clean(b.note, 200);
  emp.updatedBy = req.user._id;
  await emp.save();
  if (payChange) await saveRevision(req, emp, month, Math.round(gross), prev, note);
  await S.addHistory(req, emp, b.kind, ch.join('; ') + (note ? ` (${note})` : ''), b.eff, { changes: keys.map(k => ({ field: k, from: before[k], to: after[k] })), payRelated: payChange });
  await S.audit(req, 'People', `${b.kind} for ${emp.name}: ${keys.map(k => L[k]).concat(payChange ? ['Monthly gross'] : []).join(', ')} changed`, emp.employeeId);
  return ok(res, { message: `${b.kind} recorded for ${emp.name}`, employee: await S.serialize(req, emp, 'hr') });
};

/** POST /api/employees/:id/salary-revisions  { from: "2026-12", gross, prevGross, note } (HR, Admin) */
exports.salaryRevision = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id);
  if (!emp) return;
  const b = req.body || {}, gross = Math.round(Number(b.gross)), prev = Math.round(Number(b.prevGross) || 0), note = F.clean(b.note, 200);
  const errors = [];
  if (!/^\d{4}-\d{2}$/.test(String(b.from || ''))) errors.push(['from', 'Effective month must look like 2026-12']);
  if (!(gross > 0 && gross < 1e8)) errors.push(['gross', 'Enter the new monthly gross']);
  if (gross === prev) errors.push(['gross', 'Enter a new amount']);
  if (emp.status === 'Exited') errors.push(['gross', `${emp.name} has exited`]);
  if (errors.length) return S.sendErrors(res, errors);
  await saveRevision(req, emp, b.from, gross, prev, note);
  const pct = prev ? ((gross - prev) / prev * 100).toFixed(1) : null;
  await S.addHistory(req, emp, 'Salary revision', `Monthly gross ${inr(prev)} → ${inr(gross)}${pct !== null ? ` (${pct > 0 ? '+' : ''}${pct}%)` : ''} from ${F.monYear(b.from + '-01')}${note ? '. ' + note : ''}`, b.from + '-01', { payRelated: true });
  await S.audit(req, 'Payroll', `Salary revision for ${emp.name} from ${F.monYear(b.from + '-01')}`, emp.employeeId);
  return ok(res, { message: `Revision saved from ${F.monYear(b.from + '-01')}` }, 201);
};

/** PUT /api/employees/:id/salary-structure  { basicPct, hraPct, conv, allow: [[name, amount]] } (HR, Admin) */
exports.salaryStructure = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id);
  if (!emp) return;
  const b = req.body || {}, n = k => Number(b[k]);
  const errors = [];
  if (!(n('basicPct') >= 10 && n('basicPct') <= 100)) errors.push(['basicPct', 'Basic must be 10–100% of gross']);
  if (!(n('hraPct') >= 0 && n('hraPct') <= 100)) errors.push(['hraPct', 'HRA must be 0–100% of basic']);
  if (!(n('conv') >= 0 && n('conv') < 1e6)) errors.push(['conv', 'Conveyance must be a positive amount']);
  const allow = Array.isArray(b.allow) ? b.allow.slice(0, 10).map(a => [F.clean(a && a[0], 60), Number(a && a[1])]).filter(a => a[0] && a[1] > 0 && a[1] < 1e6) : [];
  if (errors.length) return S.sendErrors(res, errors);
  emp.salaryStructure = { basicPct: n('basicPct'), hraPct: n('hraPct'), conv: n('conv'), allow };
  emp.updatedBy = req.user._id;
  await emp.save();
  await S.audit(req, 'Payroll', `Changed the salary structure of ${emp.name}`, emp.employeeId);
  return ok(res, { message: 'Salary structure saved' });
};

/** PUT /api/employees/:id/leave-policy  { overrides: { "Casual leave": 15 }, note } (HR, Admin) */
exports.leavePolicy = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id);
  if (!emp) return;
  const o = (req.body || {}).overrides, note = F.clean((req.body || {}).note, 200);
  if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).length > 20) return S.sendErrors(res, [['overrides', 'Send the custom quotas as { "Leave type": days }']]);
  const clean = {};
  for (const [k, v] of Object.entries(o)) {
    const key = F.clean(k, 40).replace(/[.$]/g, ''), n = Number(v);
    if (!key || !(n >= 0 && n <= 365) || Math.round(n * 2) !== n * 2) return S.sendErrors(res, [['overrides', `“${key || k}” must be 0–365 days in steps of 0.5`]]);
    clean[key] = n;
  }
  emp.leaveOverrides = Object.keys(clean).length ? clean : undefined;
  emp.updatedBy = req.user._id;
  await emp.save();
  const n = Object.keys(clean).length;
  await S.addHistory(req, emp, 'Leave policy', n ? 'Custom quota: ' + Object.entries(clean).map(([k, v]) => `${k} ${v}`).join(', ') + (note ? `. ${note}` : '') : 'Back to the company policy', S.localToday());
  await S.audit(req, 'Leave', `${n ? 'Set a custom leave policy' : 'Removed the custom leave policy'} for ${emp.name}`, emp.employeeId);
  return ok(res, { message: n ? `Custom leave policy saved for ${emp.name}` : `${emp.name} follows the company policy again` });
};

/** POST /api/employees/:id/probation  { dec, note }: HR, Admin, or the person's manager */
exports.probation = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id);
  if (!emp) return;
  const lv = await accessLevel(req, emp);
  if (!(lv === 'hr' || (lv === 'team' && req.role === 'MANAGER'))) return forbid(res, 'Only HR or the reporting manager can review probation.');
  if (emp.status !== 'Probation') return res.status(409).json({ success: false, message: `${emp.name} is not on probation` });
  const dec = String((req.body || {}).dec || ''), note = F.clean((req.body || {}).note, 1000, true);
  const DEC = ['Confirm employment', 'Extend by 3 months', 'Do not confirm'];
  if (!DEC.includes(dec)) return S.sendErrors(res, [['dec', 'Choose a decision']]);
  if (!note) return S.sendErrors(res, [['note', 'Write the assessment']]);
  if (dec === DEC[0]) { emp.status = 'Active'; emp.probationEnd = undefined; await S.addHistory(req, emp, 'Confirmation', 'Employment confirmed after probation. ' + note, S.localToday()); }
  else if (dec === DEC[1]) { emp.probationEnd = addMonthsMY(probEnd(emp), 3); await S.addHistory(req, emp, 'Probation extended', `Extended to ${emp.probationEnd}. ${note}`, S.localToday()); }
  else await S.addHistory(req, emp, 'Probation', 'Not confirmed. HR to start the separation. ' + note, S.localToday());
  emp.updatedBy = req.user._id;
  await emp.save();
  await S.audit(req, 'People', `Probation review for ${emp.name}: ${dec}`, emp.employeeId);
  return ok(res, { message: dec === DEC[2] ? 'Recorded. Start the separation with the Exit form.' : `${emp.name}: ${dec.toLowerCase()}` });
};

/* ───────────── bulk update ───────────── */

/** POST /api/employees/bulk  { field: loc|dep|mgr|shift|type|grade, value, effective, ids: ["BV-1021", …] } (HR, Admin) */
exports.bulkUpdate = async (req, res) => {
  const b = req.body || {};
  const L = { loc: 'Location', dep: 'Department', mgr: 'Reports to', shift: 'Shift', type: 'Employment type', grade: 'Grade' };
  if (!L[b.field]) return S.sendErrors(res, [['field', 'Choose a field: ' + Object.values(L).join(', ')]]);
  if (!Array.isArray(b.ids) || !b.ids.length) return S.sendErrors(res, [['ids', 'Select at least one person']]);
  if (b.ids.length > 500) return S.sendErrors(res, [['ids', 'At most 500 people at a time']]);
  const eff = F.validDate(String(b.effective || '')) ? b.effective : S.localToday();
  const masters = await S.getMasters();
  const value = F.clean(b.value, 80);
  // check the value once
  let mgr = null, label = value;
  if (b.field === 'mgr') { mgr = await S.resolveManager(value, null); if (mgr.error) return S.sendErrors(res, [['value', mgr.error]]); }
  else {
    const v = F.validateEmployee({ [b.field]: value }, { masters });
    if (v.errors.length || !value) return S.sendErrors(res, v.errors.length ? v.errors.map(([, m]) => ['value', m]) : [['value', 'Choose a value']]);
    if (b.field === 'shift') label = (masters.shifts.find(s => s.id === value) || {}).name || value;
  }
  const PATH = { loc: 'office', dep: 'department', shift: 'shift', type: 'employmentType', grade: 'grade' };
  const results = [];
  const names = await S.managerNames();
  for (const raw of [...new Set(b.ids.map(String))]) {
    const id = raw.toUpperCase();
    const r = { id, name: '', ok: false, message: '' };
    results.push(r);
    if (!S.EMP_ID_RX.test(id)) { r.message = 'Not a valid employee ID'; continue; }
    const emp = await Employee.findOne({ employeeId: id });
    if (!emp) { r.message = 'Employee not found'; continue; }
    r.name = emp.name;
    if (emp.status === 'Exited' || !emp.isActive) { r.message = 'Has exited or is deactivated'; continue; }
    let old;
    if (b.field === 'mgr') {
      const chk = await S.resolveManager(value, emp);
      if (chk.error) { r.message = chk.error; continue; }
      old = names.get(String(emp.reportingManager)) || '—';
      if (old === (chk.name || '—')) { r.message = `Already ${label}`; continue; }
      emp.reportingManager = chk.id;
    } else {
      old = emp[PATH[b.field]] || '';
      if (old === value) { r.message = `Already ${label}`; continue; }
      emp[PATH[b.field]] = value;
    }
    const oldLabel = b.field === 'shift' ? ((masters.shifts.find(s => s.id === old) || {}).name || old || 'default') : old || '—';
    emp.updatedBy = req.user._id;
    try { await emp.save(); } catch (err) { r.message = err.message; continue; }
    if (b.field === 'shift') await require('../services/schedule').noteShiftChange(req, emp, old, await S.actorName(req));
    await S.addHistory(req, emp, 'Bulk update', `${L[b.field]} ${oldLabel} → ${label}`, eff, { changes: [{ field: b.field, from: String(oldLabel), to: label }] });
    await S.audit(req, 'People', `Bulk update: ${L[b.field]} of ${emp.name} ${oldLabel} → ${label}`, emp.employeeId);
    Object.assign(r, { ok: true, message: `${oldLabel} → ${label}` });
  }
  const n = results.filter(r => r.ok).length;
  await S.audit(req, 'People', `Bulk update: ${L[b.field]} → ${label} for ${n} of ${results.length} people`);
  return ok(res, { message: `${L[b.field]} updated for ${n} of ${results.length} ${results.length === 1 ? 'person' : 'people'}`, updated: n, failed: results.length - n, results });
};

/* ───────────── lists (departments, designations, offices, shifts) ───────────── */

exports.meta = async (req, res) => ok(res, { masters: await S.getMasters() });

/** PUT /api/employees/meta  { designations?, offices?, shifts? } (HR, Admin): keeps the server's lists in step with the page's settings */
exports.updateMeta = async (req, res) => {
  const b = req.body || {}, set = {};
  const list = (v, max) => (Array.isArray(v) && v.length <= 300 ? [...new Set(v.map(x => F.clean(x, max)).filter(Boolean))] : null);
  for (const k of ['designations', 'offices', 'departments']) {
    if (b[k] === undefined) continue;
    if (k === 'departments' && req.role !== 'ADMIN') return forbid(res, 'Only Admin can change departments.');
    const l = list(b[k], 80); if (!l) return S.sendErrors(res, [[k, `${k} must be a list of names`]]); set[k] = l;
  }
  if (b.shifts !== undefined) {
    if (!Array.isArray(b.shifts) || b.shifts.length > 100) return S.sendErrors(res, [['shifts', 'shifts must be a list']]);
    set.shifts = b.shifts.map(s => ({ id: F.clean(s && s.id, 10), name: F.clean(s && s.name, 60) })).filter(s => /^S\d{1,4}$/.test(s.id) && s.name);
  }
  if (!Object.keys(set).length) return S.sendErrors(res, [['', 'Nothing to update']]);
  const current = await S.getMasters();
  if (set.departments) {
    // a department that people still belong to cannot be removed or renamed
    const removed = current.departments.filter(d => !set.departments.includes(d));
    const used = removed.length ? await Employee.distinct('department', { department: { $in: removed }, isActive: true, status: { $ne: 'Exited' } }) : [];
    if (used.length) return res.status(409).json({ success: false, message: `People still belong to ${used.join(', ')}. Move them first.` });
  }
  await HrMaster.updateOne({ _id: 'employees' }, { $set: set });
  await S.audit(req, 'People', `Updated employee lists: ${Object.keys(set).join(', ')}`);
  return ok(res, { message: 'Lists updated', masters: await S.getMasters() });
};

/** GET /api/audit-logs?area=&q=&from=YYYY-MM-DD&to=YYYY-MM-DD&limit=500 (Admin). Newest first; read-only. */
exports.auditLogs = async (req, res) => {
  const AuditLog = require('../models/AuditLog');
  const str = (v, n) => (typeof v === 'string' ? F.clean(v, n) : '');
  const filter = {}, area = str(req.query.area, 40), target = str(req.query.target, 40), q = str(req.query.q, 80);
  const day = v => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '');
  const from = day(req.query.from), to = day(req.query.to);
  if (area) filter.area = area;
  if (target) filter.target = target;
  if (from || to) filter.createdAt = { ...(from ? { $gte: new Date(from + 'T00:00:00') } : {}), ...(to ? { $lte: new Date(to + 'T23:59:59.999') } : {}) };
  if (q) { const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); filter.$or = [{ actorName: rx }, { action: rx }, { target: rx }, { area: rx }]; }
  const limit = Math.min(1000, Math.max(1, parseInt(req.query.limit, 10) || 500));
  const [logs, areas] = await Promise.all([AuditLog.find(filter).sort({ createdAt: -1 }).limit(limit).lean(), AuditLog.distinct('area')]);
  return ok(res, { areas: areas.sort(), logs: logs.map(l => ({ at: l.createdAt, who: l.actorName || '', role: l.actorRole || '', area: l.area, action: l.action, target: l.target || '', fields: l.fields || [] })) });
};
