const CorrectionRequest = require('../models/CorrectionRequest');
const Employee = require('../models/Employee');
const Counter = require('../models/Counter');
const { selfEmployee, isHR } = require('../services/employeeAccess');
const S = require('../services/employeeService');
const F = require('../services/employeeFields');
const { encrypt, decrypt } = require('../utils/fieldCrypto');
const { saveUpload, sendStored } = require('../services/fileStore');
const { corrRow } = require('./employeeController');

// Fields an employee may ask HR to correct (same list as the page). Bank account and PAN need proof.
const FIELDS = { bank: 'Bank account', ifsc: 'IFSC', pan: 'PAN', uan: 'UAN (PF)', dob: 'Date of birth' };
const NEEDS_PROOF = ['bank', 'pan'];

/** POST /api/employees/:id/corrections  multipart: field, val, reason, proof (file) — the employee, for their own record */
exports.create = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id);
  if (!emp) return;
  const me = await selfEmployee(req);
  if (!me || !me._id.equals(emp._id)) return res.status(403).json({ success: false, message: 'You can only request corrections to your own record.' });
  const field = String(req.body.field || ''), reason = F.clean(req.body.reason, 1000, true);
  if (!FIELDS[field]) return S.sendErrors(res, [['field', 'Choose what needs to change: ' + Object.values(FIELDS).join(', ')]]);
  if (!reason) return S.sendErrors(res, [['reason', 'Give a reason']]);
  if (NEEDS_PROOF.includes(field) && !req.file) return S.sendErrors(res, [['proof', 'Attach proof for this change, e.g. a cancelled cheque or the PAN card']]);
  // the new value must pass the same checks as the employee form
  const v = F.validateEmployee({ [field]: req.body.val, ...(field === 'bank' ? { accHolder: 'x' } : {}) }, { current: emp, masters: await S.getMasters() });
  const val = field === 'bank' ? v.values.bank : field === 'pan' ? v.values.pan : field === 'dob' ? v.values.dob : F.squash(req.body.val);
  if (v.errors.length) return S.sendErrors(res, v.errors.map(([, m]) => ['val', m]));
  if (!val) return S.sendErrors(res, [['val', 'Enter the correct value']]);
  if (field === 'pan') { const d = await S.duplicateErrors({ pan: val }, emp._id); if (d.length) return S.sendErrors(res, d.map(([, m]) => ['val', m]), 409); }
  if (await CorrectionRequest.exists({ employee: emp._id, field, status: 'Pending' })) return res.status(409).json({ success: false, message: `You already have a pending request for ${FIELDS[field]}` });
  const old = F.toClient(emp, 'self')[field] || '';
  if (old && F.squash(old) === F.squash(val)) return S.sendErrors(res, [['val', 'That is already the value on your record']]);
  const proof = req.file ? saveUpload(req.file) : undefined;
  const requestId = 'PC' + (await Counter.next('correction', 2));
  const by = await S.actorName(req);
  const r = await CorrectionRequest.create({
    requestId, employee: emp._id, field, label: FIELDS[field], oldValue: encrypt(old), newValue: encrypt(val), reason, proof,
    requestedBy: req.user._id, history: [{ by, action: 'Requested' }],
  });
  await S.audit(req, 'People', `Requested a correction to ${FIELDS[field]}`, requestId);
  return res.status(201).json({ success: true, message: 'Correction request sent to HR', request: corrRow(r, emp) });
};

/** GET /api/corrections?status=Pending — HR/Admin see all; everyone else sees their own */
exports.list = async (req, res) => {
  const filter = {};
  if (!isHR(req)) { const me = await selfEmployee(req); filter.employee = me ? me._id : null; }
  if (['Pending', 'Approved', 'Rejected'].includes(req.query.status)) filter.status = req.query.status;
  const list = await CorrectionRequest.find(filter).sort({ createdAt: -1 }).limit(500);
  const emps = new Map((await Employee.find({ _id: { $in: list.map(r => r.employee) } }, 'name employeeId')).map(e => [String(e._id), e]));
  return res.json({ success: true, requests: list.filter(r => emps.get(String(r.employee))).map(r => ({ ...corrRow(r, emps.get(String(r.employee))), empId: emps.get(String(r.employee)).employeeId })) });
};

async function loadPending(req, res) {
  if (!/^PC\d{1,9}$/.test(String(req.params.reqId || ''))) { res.status(400).json({ success: false, message: 'Request ID must look like PC3' }); return {}; }
  const r = await CorrectionRequest.findOne({ requestId: req.params.reqId });
  if (!r) { res.status(404).json({ success: false, message: 'Request not found' }); return {}; }
  const emp = await Employee.findById(r.employee);
  if (!emp) { res.status(404).json({ success: false, message: 'Employee not found' }); return {}; }
  if (r.status !== 'Pending') { res.status(409).json({ success: false, message: `This request is already ${r.status.toLowerCase()}` }); return {}; }
  const me = await selfEmployee(req);
  if (me && me._id.equals(emp._id)) { res.status(403).json({ success: false, message: 'Someone else in HR must decide on your own request.' }); return {}; }
  return { r, emp };
}

/** POST /api/corrections/:reqId/approve (HR, Admin): the record changes only now */
exports.approve = async (req, res) => {
  const { r, emp } = await loadPending(req, res);
  if (!r) return;
  const val = decrypt(r.newValue);
  const v = F.validateEmployee({ [r.field]: val, ...(r.field === 'bank' ? { accHolder: emp.bank && emp.bank.accountHolder ? emp.bank.accountHolder : emp.name } : {}) }, { current: emp, masters: await S.getMasters() });
  if (v.errors.length) return S.sendErrors(res, v.errors);
  if (r.field === 'bank' && !(emp.bank && emp.bank.accountHolder)) v.set['bank.accountHolder'] = emp.name;
  if (r.field === 'pan') { const d = await S.duplicateErrors({ pan: val }, emp._id); if (d.length) return S.sendErrors(res, d, 409); }
  emp.set(v.set); emp.updatedBy = req.user._id;
  await emp.save();
  const by = await S.actorName(req);
  Object.assign(r, { status: 'Approved', decidedBy: req.user._id, decidedByName: by, decidedAt: new Date() });
  r.history.push({ by, action: 'Approved' });
  await r.save();
  await S.addHistory(req, emp, 'Profile correction', `${r.label} updated after checking ${(r.proof && r.proof.originalName) || 'the request'}`, S.localToday());
  await S.audit(req, 'People', `Approved ${emp.name}'s correction to ${r.label}`, r.requestId, [r.label]);
  return res.json({ success: true, message: `${emp.name}'s ${/^[A-Z]{2,}/.test(r.label) ? r.label : r.label.toLowerCase()} updated` }); // "IFSC", "PAN", "UAN (PF)" keep their capitals
};

/** POST /api/corrections/:reqId/reject  { reason } (HR, Admin) */
exports.reject = async (req, res) => {
  const { r, emp } = await loadPending(req, res);
  if (!r) return;
  const reason = F.clean((req.body || {}).reason, 1000, true);
  if (!reason) return S.sendErrors(res, [['reason', 'Give a reason for rejecting']]);
  const by = await S.actorName(req);
  Object.assign(r, { status: 'Rejected', rejectReason: reason, decidedBy: req.user._id, decidedByName: by, decidedAt: new Date() });
  r.history.push({ by, action: 'Rejected: ' + reason });
  await r.save();
  await S.audit(req, 'People', `Rejected ${emp.name}'s correction to ${r.label}`, r.requestId);
  return res.json({ success: true, message: 'Correction rejected' });
};

/** GET /api/corrections/:reqId/proof — HR/Admin, or the person who asked */
exports.full = async (req, res) => {
  // HR-022 (decided 14 Dec 2026): GET /api/corrections/:reqId/full (HR, Admin only, enforced by the route) – the full current
  // and requested values of one request. Every view is logged: who (user and role), which request, which field, when.
  // The values themselves never go into the log or an error message.
  if (!/^PC\d{1,9}$/.test(String(req.params.reqId || ''))) return res.status(400).json({ success: false, message: 'Request ID must look like PC3' });
  const r = await CorrectionRequest.findOne({ requestId: req.params.reqId });
  if (!r) return res.status(404).json({ success: false, message: 'Request not found' });
  const emp = await Employee.findById(r.employee, 'name employeeId').lean();
  await S.audit(req, 'People', `Viewed the full values of correction ${r.requestId} (${r.label}) for ${emp ? `${emp.name} (${emp.employeeId})` : 'an employee'}`, r.requestId, [r.label]);
  return res.json({ success: true, id: r.requestId, field: r.field, label: r.label, old: decrypt(r.oldValue), val: decrypt(r.newValue) });
};

exports.proof = async (req, res) => {
  if (!/^PC\d{1,9}$/.test(String(req.params.reqId || ''))) return res.status(400).json({ success: false, message: 'Request ID must look like PC3' });
  const r = await CorrectionRequest.findOne({ requestId: req.params.reqId });
  if (!r || !r.proof || !r.proof.storageName) return res.status(404).json({ success: false, message: 'No proof attached' });
  const me = await selfEmployee(req);
  if (!isHR(req) && !(me && me._id.equals(r.employee))) return res.status(403).json({ success: false, message: 'You do not have permission to do this.' });
  if (isHR(req)) await S.audit(req, 'People', `Opened the proof for correction ${r.requestId}`, r.requestId);
  return sendStored(res, r.proof, r.proof.originalName);
};
