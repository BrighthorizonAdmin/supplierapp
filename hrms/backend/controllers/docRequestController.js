/**
 * HR-032: document requests.
 *   HR, Admin   ask an employee for a document (category, title, due date, note), see every request, cancel an open one
 *   the person  see their own requests and upload against an open one (POST /api/employees/:id/documents with requestId)
 */
const DocumentRequest = require('../models/DocumentRequest');
const Employee = require('../models/Employee');
const Counter = require('../models/Counter');
const S = require('../services/employeeService');
const F = require('../services/employeeFields');
const inbox = require('../services/inbox');
const { CATEGORIES } = require('./documentController');

const isHR = req => req.role === 'ADMIN' || req.role === 'HR';
const today = () => new Date().toLocaleDateString('en-CA');
const out = (r, emp) => ({ id: r.requestId, employeeId: emp ? emp.employeeId : '', name: emp ? emp.name : '', cat: r.category, title: r.title, note: r.note || '', due: r.due || '',
  status: r.status, overdue: r.status === 'Open' && !!r.due && r.due < today(), by: r.requestedByName || '', at: r.createdAt, docId: r.docId || '', submittedAt: r.submittedAt || null, cancelReason: r.cancelReason || '' });

/** POST /api/employees/:id/document-requests (HR, Admin) { cat, title, due?, note? } */
exports.create = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id); if (!emp) return;
  if (emp.status === 'Exited' || emp.isActive === false) return res.status(409).json({ success: false, message: `${emp.name} is not an active employee.` });
  const b = req.body || {}, errs = [];
  const cat = String(b.cat || ''), title = F.clean(b.title, 160), due = String(b.due || ''), note = F.clean(b.note, 500);
  if (!CATEGORIES.includes(cat)) errs.push(['cat', 'Choose a category: ' + CATEGORIES.join(', ')]);
  if (!title) errs.push(['title', 'Say which document is needed']);
  if (due && (!F.validDate(due) || due < today())) errs.push(['due', 'Due date must be today or later']);
  if (errs.length) return S.sendErrors(res, errs);
  if (await DocumentRequest.exists({ employee: emp._id, status: 'Open', title: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') })) return res.status(409).json({ success: false, message: `${emp.name} already has an open request for "${title}".` });
  const r = await DocumentRequest.create({ requestId: 'DR' + (await Counter.next('docrequest', 100)), employee: emp._id, category: cat, title, note, due, requestedBy: req.user._id, requestedByName: await S.actorName(req) });
  const sent = await inbox.toEmployees([emp._id], { icon: 'file-up', text: `HR asked you for: ${title}${due ? ` (by ${due})` : ''}. Upload it in Documents.`, link: 'hr-docs' });
  await S.audit(req, 'Documents', `Requested "${title}" from ${emp.name}${due ? ` by ${due}` : ''}`, r.requestId);
  res.status(201).json({ success: true, message: `Request sent to ${emp.name}${sent ? '' : ' (they have no login yet, so no notification)'}`, item: out(r, emp) });
};

/** GET /api/document-requests?status=Open|Submitted|Cancelled  – HR, Admin: everyone's; others: their own */
exports.list = async (req, res) => {
  const filter = {};
  if (['Open', 'Submitted', 'Cancelled'].includes(req.query.status)) filter.status = req.query.status;
  if (!isHR(req)) { const me = await Employee.findOne({ user: req.user._id }, '_id').lean(); if (!me) return res.json({ success: true, items: [] }); filter.employee = me._id; }
  const rows = await DocumentRequest.find(filter).sort({ status: 1, createdAt: -1 }).limit(500).lean();
  const emps = new Map((await Employee.find({ _id: { $in: rows.map(r => r.employee) } }, 'employeeId name').lean()).map(e => [String(e._id), e]));
  res.json({ success: true, items: rows.map(r => out(r, emps.get(String(r.employee)))) });
};

/** POST /api/document-requests/:requestId/cancel (HR, Admin) { reason? } */
exports.cancel = async (req, res) => {
  const id = String(req.params.requestId || '');
  if (!/^DR\d{1,9}$/.test(id)) return res.status(400).json({ success: false, message: 'Request ID must look like DR101' });
  const by = await S.actorName(req), reason = F.clean((req.body || {}).reason, 300);
  const r = await DocumentRequest.findOneAndUpdate({ requestId: id, status: 'Open' }, { $set: { status: 'Cancelled', cancelledBy: by, cancelReason: reason } }, { new: true });
  if (!r) return res.status(409).json({ success: false, message: 'This request is not open any more.' });
  const emp = await Employee.findById(r.employee, 'employeeId name').lean();
  await inbox.toEmployees([r.employee], { icon: 'file-x', text: `HR no longer needs: ${r.title}${reason ? ` (${reason})` : ''}`, link: 'hr-docs' });
  await S.audit(req, 'Documents', `Cancelled the request for "${r.title}" from ${emp ? emp.name : ''}`, r.requestId);
  res.json({ success: true, message: 'Request cancelled', item: out(r, emp) });
};

/** Used by the document upload: checks an open request of this employee; returns it or an error text. */
exports.openFor = async (requestId, emp) => {
  if (!/^DR\d{1,9}$/.test(String(requestId || ''))) return { error: 'Request ID must look like DR101' };
  const r = await DocumentRequest.findOne({ requestId, employee: emp._id });
  if (!r) return { error: 'Request not found for this employee' };
  if (r.status !== 'Open') return { error: `This request is ${r.status.toLowerCase()}.` };
  return { r };
};

/** After the upload: mark the request submitted (only if still open) and tell whoever asked. */
exports.fulfil = async (req, r, emp, docId) => {
  const done = await DocumentRequest.findOneAndUpdate({ _id: r._id, status: 'Open' }, { $set: { status: 'Submitted', docId, submittedAt: new Date() } }, { new: true });
  if (!done) return false;
  const msg = { icon: 'file-check', text: `${emp.name} uploaded the requested ${r.title}`, link: 'hr-employees?tab=documents' }; // HR-032: opens the Documents tab
  if (r.requestedBy) await inbox.toUsers([r.requestedBy], msg); else await inbox.toRoles(['HR'], msg);
  await S.audit(req, 'Documents', `${emp.name} submitted "${r.title}" (${docId}) for request ${r.requestId}`, r.requestId);
  return true;
};

exports.out = out;
