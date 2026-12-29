/**
 * Company policy documents and acknowledgements.
 *   Everyone   read and download, acknowledge the current version
 *   HR, ADMIN  add a policy, publish a new version (everyone acknowledges again), remind people who have not, remove,
 *              see who has acknowledged; remind someone that their own document is about to expire
 */
const PolicyDocument = require('../models/PolicyDocument');
const PolicyAck = require('../models/PolicyAck');
const { PolicyView } = PolicyAck;
const Employee = require('../models/Employee');
const EmployeeDocument = require('../models/EmployeeDocument');
const Counter = require('../models/Counter');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const inbox = require('../services/inbox');
const { isHR, selfEmployee } = require('../services/employeeAccess');
const { saveUpload, sendStored, detectType, fmtSize } = require('../services/fileStore');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const ACTIVE = { isActive: true, status: { $ne: 'Exited' } };

async function out(list, req) {
  const me = await selfEmployee(req), hr = isHR(req);
  const emps = hr ? await Employee.find(ACTIVE, 'name').lean() : [];
  const acks = await PolicyAck.find({ policy: { $in: list.map(p => p._id) } }).lean();
  const opened = new Set(me ? (await PolicyView.find({ employee: me._id, policy: { $in: list.map(p => p._id) } }, 'policy version').lean()).map(x => `${x.policy}|${x.version}`) : []);
  return list.map(p => {
    const v = p.current.version, mine = acks.filter(a => a.policy.equals(p._id) && a.version === v);
    const ackIds = new Set(mine.map(a => String(a.employee)));
    const all = acks.filter(a => a.policy.equals(p._id)); // HR-109: every version
    return {
      id: p.policyId, title: p.title, version: v, date: (p.current.uploadedAt || p.createdAt).toISOString().slice(0, 10), by: p.current.uploadedByName || '', fileName: p.current.originalName, size: fmtSize(p.current.size || 0), note: p.current.note || '',
      acknowledgedByMe: !!(me && ackIds.has(String(me._id))), openedByMe: !!(me && opened.has(`${p._id}|${v}`)),
      myVersions: me ? all.filter(a => a.employee.equals(me._id)).map(a => ({ version: a.version, at: a.at, signedName: a.signedName || '' })) : [],
      ...(hr ? { acknowledged: emps.filter(e => ackIds.has(String(e._id))).map(e => e.name), notYet: emps.filter(e => !ackIds.has(String(e._id))).map(e => e.name), versions: p.versions.map(x => ({ v: x.version, date: x.uploadedAt, by: x.uploadedByName, note: x.note || '', signed: all.filter(a => a.version === x.version).length })), signatures: mine.map(a => ({ name: (emps.find(e => e._id.equals(a.employee)) || {}).name || '', at: a.at, signedName: a.signedName || '' })).filter(x => x.name) } : {}),
    };
  });
}

/** GET /api/policies */
exports.list = async (req, res) => ok(res, { items: await out(await PolicyDocument.find({ active: true }).sort({ title: 1 }).lean(), req) });

async function load(req, res) {
  const p = await PolicyDocument.findOne({ policyId: String(req.params.policyId || '').toUpperCase(), active: true });
  if (!p) { T.fail(res, 404, 'Policy not found'); return null; }
  return p;
}

/** GET /api/policies/:policyId/download – the current version */
exports.download = async (req, res) => {
  const p = await load(req, res); if (!p) return;
  const me = await selfEmployee(req); // HR-109: opening the current version is recorded; signing needs it
  if (me) await PolicyView.updateOne({ policy: p._id, version: p.current.version, employee: me._id }, { $setOnInsert: { at: new Date() } }, { upsert: true }).catch(() => {});
  return sendStored(res, p.current, p.current.originalName || p.title);
};

/** GET /api/policies/:policyId/versions/:v/download (HR, Admin) – an earlier version: what people signed then */
exports.downloadVersion = async (req, res) => {
  const p = await load(req, res); if (!p) return;
  const f = (p.versions || []).find(x => x.version === Number(req.params.v));
  if (!f) return T.fail(res, 404, 'No such version');
  await S.audit(req, 'Documents', `Downloaded "${p.title}" v${f.version}`, p.policyId);
  return sendStored(res, f, (f.originalName || p.title).replace(/(\.[^.]+)?$/, ` (v${f.version})$1`));
};

/** GET /api/policies/:policyId/acknowledgements?format=csv (HR, Admin) – who signed which version, when, with what */
exports.acknowledgements = async (req, res) => {
  const p = await load(req, res); if (!p) return;
  const rows = await PolicyAck.find({ policy: p._id }).sort({ version: -1, at: 1 }).lean(), dir = await T.directory(rows.map(r => r.employee));
  const items = rows.map(r => { const e = dir.get(String(r.employee)) || {}; return { version: r.version, employeeId: e.employeeId || '', name: e.name || '', department: e.department || '', at: r.at, signedName: r.signedName || '', how: r.signedName ? 'Signed (typed name)' : 'Acknowledged (one click, before 17 Dec 2026)', openedAt: r.openedAt || null, ip: r.ip || '' }; });
  if (req.query.format === 'csv') {
    const q = v => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
    const csv = [['Policy', 'Version', 'Employee ID', 'Name', 'Department', 'Signed at', 'Signed as', 'How', 'Opened at', 'IP'].map(q).join(','),
      ...items.map(i => [p.title, i.version, i.employeeId, i.name, i.department, new Date(i.at).toISOString(), i.signedName, i.how, i.openedAt ? new Date(i.openedAt).toISOString() : '', i.ip].map(q).join(','))].join('\r\n');
    await S.audit(req, 'Export', `Downloaded the acknowledgements of "${p.title}"`, p.policyId);
    return res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${p.policyId}-acknowledgements.csv"` }).send('\ufeff' + csv);
  }
  ok(res, { policy: p.policyId, title: p.title, current: p.current.version, versions: p.versions.map(x => ({ v: x.version, date: x.uploadedAt, by: x.uploadedByName, note: x.note || '' })), items });
};

/** POST /api/policies (HR, Admin; multipart) { title } + file */
exports.create = async (req, res) => {
  const title = T.clean((req.body || {}).title, 150);
  if (title.length < 3) return T.bad(res, [['title', 'Give the policy a name']]);
  if (!req.file) return T.bad(res, [['file', 'Attach the policy file']]);
  if (!detectType(req.file)) return T.bad(res, [['file', 'The file must be a PDF, JPG or PNG']]);
  if (await PolicyDocument.exists({ active: true, title: new RegExp('^' + T.esc(title) + '$', 'i') })) return T.fail(res, 409, 'A policy with this name exists. Publish a new version of it instead.');
  const by = await S.actorName(req), f = { ...saveUpload(req.file), version: 1, uploadedAt: new Date(), uploadedBy: req.user._id, uploadedByName: by, note: T.clean((req.body || {}).note, 200) };
  const policyId = 'POL' + (await Counter.next('policy', 100));
  await PolicyDocument.create({ policyId, title, current: f, versions: [f] });
  await S.audit(req, 'Documents', `Published policy "${title}" v1`, policyId);
  await inbox.toEmployees((await Employee.find(ACTIVE, '_id').lean()).map(e => e._id), { email: 'policy_new', icon: 'book-open', text: `New company policy: ${title}. Please read and acknowledge it.`, link: 'hr-policies' }, { except: req.user._id });
  ok(res, { message: `${title} published to everyone`, id: policyId }, 201);
};

/** POST /api/policies/:policyId/versions (HR, Admin; multipart) { note } + file – everyone acknowledges again */
exports.newVersion = async (req, res) => {
  const p = await load(req, res); if (!p) return;
  if (!req.file) return T.bad(res, [['file', 'Attach the new version']]);
  if (!detectType(req.file)) return T.bad(res, [['file', 'The file must be a PDF, JPG or PNG']]);
  const by = await S.actorName(req), v = p.current.version + 1, f = { ...saveUpload(req.file), version: v, uploadedAt: new Date(), uploadedBy: req.user._id, uploadedByName: by, note: T.clean((req.body || {}).note, 200) };
  p.current = f; p.versions.push(f); await p.save();
  await S.audit(req, 'Documents', `Published v${v} of "${p.title}"${f.note ? ': ' + f.note : ''}`, p.policyId);
  await inbox.toEmployees((await Employee.find(ACTIVE, '_id').lean()).map(e => e._id), { email: 'policy_version', icon: 'book-open', text: `New version of ${p.title}. Please read and acknowledge it.`, link: 'hr-policies' }, { except: req.user._id });
  ok(res, { message: `Version ${v} published` });
};

/** POST /api/policies/:policyId/acknowledge – the current version, for yourself */
exports.acknowledge = async (req, res) => {
  const p = await load(req, res); if (!p) return;
  const me = await selfEmployee(req);
  if (!me) return T.fail(res, 403, 'Only an employee can sign a policy.');
  // HR-109 (decided 17 Dec 2026): the version on screen, opened first, signed with the full name
  const b = req.body || {}, v = p.current.version, norm = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (b.version !== undefined && Number(b.version) !== v) return T.fail(res, 409, `A newer version (v${v}) of ${p.title} was published. Open it and sign that one.`);
  const view = await PolicyView.findOne({ policy: p._id, version: v, employee: me._id }).lean();
  if (!view) return T.fail(res, 409, `Open ${p.title} (v${v}) before you sign it.`);
  const errs = [];
  if (norm(b.name) !== norm(me.name)) errs.push(['name', `Type your full name as it is on your record (${me.name})`]);
  if (b.agree !== true) errs.push(['agree', `Tick that you have read and agree to version ${v}`]);
  if (errs.length) return T.bad(res, errs);
  try { await PolicyAck.create({ policy: p._id, version: v, employee: me._id, user: req.user._id, signedName: String(b.name).trim().replace(/\s+/g, ' ').slice(0, 100), ip: req.ip, openedAt: view.at }); }
  catch (e) { if (e.code === 11000) return ok(res, { message: 'Already signed' }); throw e; }
  await S.audit(req, 'Documents', `Signed "${p.title}" v${v} as "${String(b.name).trim()}"`, p.policyId);
  ok(res, { message: `Signed. Your signature on ${p.title} v${v} is recorded.` });
};

/** POST /api/policies/:policyId/remind (HR, Admin) – everyone who has not acknowledged the current version */
exports.remind = async (req, res) => {
  const p = await load(req, res); if (!p) return;
  const acked = new Set((await PolicyAck.find({ policy: p._id, version: p.current.version }, 'employee').lean()).map(a => String(a.employee)));
  const todo = (await Employee.find(ACTIVE, '_id').lean()).map(e => e._id).filter(id => !acked.has(String(id)));
  const n = await inbox.toEmployees(todo, { email: 'policy_reminder', icon: 'book-open', text: `Reminder: please read and acknowledge ${p.title}`, link: 'hr-policies' });
  await S.audit(req, 'Documents', `Reminded ${todo.length} people to acknowledge "${p.title}"`, p.policyId);
  ok(res, { message: todo.length ? `Reminder sent to ${todo.length} people (${n} with a login)` : 'Everyone has acknowledged it' });
};

/** DELETE /api/policies/:policyId (HR, Admin) – hidden; files and acknowledgements are kept */
exports.remove = async (req, res) => {
  const p = await load(req, res); if (!p) return;
  await PolicyDocument.updateOne({ _id: p._id }, { $set: { active: false, removedAt: new Date(), removedBy: req.user._id } });
  await S.audit(req, 'Documents', `Removed policy "${p.title}"`, p.policyId);
  ok(res, { message: `${p.title} removed` });
};

/** POST /api/documents/:docId/remind (HR, Admin) – remind the employee that their document expires */
exports.remindExpiry = async (req, res) => {
  const d = await EmployeeDocument.findOne({ docId: String(req.params.docId || '').toUpperCase(), isDeleted: false });
  if (!d) return T.fail(res, 404, 'Document not found');
  const emp = await Employee.findById(d.employee, 'name').lean();
  const n = await inbox.toEmployees([d.employee], { email: 'document_expiry', icon: 'file-clock', text: `${d.title} ${d.expiryDate ? `expires on ${d.expiryDate}` : 'needs renewing'}. Please upload the new one.`, link: 'hr-docs' });
  await S.audit(req, 'Documents', `Sent an expiry reminder for ${d.title} (${emp ? emp.name : ''})`, d.docId);
  ok(res, { message: n ? `Reminder sent to ${emp.name}` : `${emp ? emp.name : 'They'} have no login, so no reminder could be sent` });
};
