const EmployeeDocument = require('../models/EmployeeDocument');
const Employee = require('../models/Employee');
const Counter = require('../models/Counter');
const { accessLevel } = require('../services/employeeAccess');
const S = require('../services/employeeService');
const F = require('../services/employeeFields');
const { saveUpload, sendStored, storedExists } = require('../services/fileStore');
const { docRow } = require('./employeeController');

const CATEGORIES = ['Offer & appointment', 'Identity & address', 'Agreements & certificates', 'Payslips & tax'];
const RESTRICTED = ['Identity & address', 'Payslips & tax'];
const forbid = (res, m = 'You do not have permission to do this.') => res.status(403).json({ success: false, message: m });

/**
 * Who may do what with a person's documents:
 *   HR, Admin       everything
 *   the person      see, download, upload and replace their own (including restricted ones)
 *   their manager   see and download the non-restricted ones
 */
async function docAccess(req, emp, doc) {
  const lv = await accessLevel(req, emp);
  const priv = lv === 'hr' || lv === 'self';
  return { lv, canView: priv || (lv === 'team' && !(doc && doc.restricted)), canWrite: priv };
}

async function loadDoc(req, res) {
  if (!/^D\d{1,9}$/.test(String(req.params.docId || ''))) { res.status(400).json({ success: false, message: 'Document ID must look like D101' }); return {}; }
  const doc = await EmployeeDocument.findOne({ docId: req.params.docId, isDeleted: false });
  if (!doc) { res.status(404).json({ success: false, message: 'Document not found' }); return {}; }
  const emp = await Employee.findById(doc.employee);
  if (!emp) { res.status(404).json({ success: false, message: 'Document not found' }); return {}; }
  return { doc, emp };
}

/** GET /api/employees/:id/documents */
exports.list = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id);
  if (!emp) return;
  const { lv } = await docAccess(req, emp);
  if (lv === 'public') return forbid(res);
  const docs = await EmployeeDocument.find({ employee: emp._id, isDeleted: false }).sort({ updatedAt: -1 });
  return res.json({ success: true, documents: docs.filter(d => lv !== 'team' || !d.restricted).map(d => docRow(d, emp)) });
};

/** POST /api/employees/:id/documents  multipart: file, cat, title?, expiry? */
exports.upload = async (req, res) => {
  const emp = await S.findEmployee(req, res, req.params.id);
  if (!emp) return;
  if (!(await docAccess(req, emp)).canWrite) return forbid(res, 'Only HR, Admin or the employee can add documents.');
  if (!req.file) return S.sendErrors(res, [['file', 'Choose a file']]);
  // HR-032: uploading against a document request takes the request's category and title
  let dr = null;
  if (req.body.requestId) { const x = await require('./docRequestController').openFor(String(req.body.requestId), emp); if (x.error) return S.sendErrors(res, [['requestId', x.error]]); dr = x.r; req.body.cat = dr.category; if (!F.clean(req.body.title, 160)) req.body.title = dr.title; }
  const cat = String(req.body.cat || '');
  if (!CATEGORIES.includes(cat)) return S.sendErrors(res, [['cat', 'Choose a category: ' + CATEGORIES.join(', ')]]);
  const expiry = String(req.body.expiry || '');
  if (expiry && !F.validDate(expiry)) return S.sendErrors(res, [['expiry', 'Expiry must be a date']]);
  const stored = saveUpload(req.file);
  const docId = 'D' + (await Counter.next('document', 100));
  const by = await S.actorName(req);
  const doc = await EmployeeDocument.create({
    docId, employee: emp._id, category: cat, title: F.clean(req.body.title, 160) || stored.originalName, restricted: RESTRICTED.includes(cat), expiryDate: expiry || undefined,
    current: { ...stored, uploadedBy: req.user._id, uploadedByName: by, version: 1 },
  });
  await S.audit(req, 'Documents', `Uploaded "${doc.title}" for ${emp.name}`, docId);
  if (dr) await require('./docRequestController').fulfil(req, dr, emp, docId);
  return res.status(201).json({ success: true, message: `${doc.title} uploaded${dr ? ' and sent to HR' : ''}`, document: docRow(doc, emp), ...(dr ? { requestId: dr.requestId } : {}) });
};

/** PUT /api/documents/:docId/file  multipart: file, note?, expiry?  (replace; the old file moves to the history) */
exports.replace = async (req, res) => {
  const { doc, emp } = await loadDoc(req, res);
  if (!doc) return;
  if (!(await docAccess(req, emp, doc)).canWrite) return forbid(res, 'Only HR, Admin or the employee can replace this file.');
  if (!req.file) return S.sendErrors(res, [['file', 'Choose a file']]);
  const expiry = String(req.body.expiry || '');
  if (expiry && !F.validDate(expiry)) return S.sendErrors(res, [['expiry', 'Expiry must be a date']]);
  const stored = saveUpload(req.file);
  const prev = doc.current.toObject();
  doc.versions.push({ ...prev, version: prev.version || doc.versions.length + 1 });
  doc.current = { ...stored, uploadedBy: req.user._id, uploadedByName: await S.actorName(req), note: F.clean(req.body.note, 300), version: doc.versions.length + 1 };
  if (expiry) doc.expiryDate = expiry;
  await doc.save();
  await S.audit(req, 'Documents', `Replaced "${doc.title}" (${emp.name}) with version ${doc.current.version}`, doc.docId);
  return res.json({ success: true, message: `${doc.title} replaced`, document: docRow(doc, emp) });
};

/** GET /api/documents/:docId/download  (and /versions/:v/download for an earlier version) */
exports.download = async (req, res) => {
  const { doc, emp } = await loadDoc(req, res);
  if (!doc) return;
  const a = await docAccess(req, emp, doc);
  if (!a.canView) return forbid(res, doc.restricted ? 'This document is restricted to HR, Admin and the employee.' : 'You cannot open this document.');
  let file = doc.current;
  if (req.params.v !== undefined) {
    file = doc.versions.find(x => String(x.version) === String(req.params.v));
    if (!file) return res.status(404).json({ success: false, message: 'Version not found' });
  }
  if (doc.restricted && a.lv !== 'self' && storedExists(file)) await S.audit(req, 'Documents', `Opened restricted document: ${doc.title} (${emp.name})${req.params.v !== undefined ? `, older version ${file.version}` : ''}`, doc.docId); // HR-031: the version is named
  return sendStored(res, file, file.originalName || doc.title);
};

/** DELETE /api/documents/:docId (HR, Admin): hidden from the profile, file and history kept */
exports.remove = async (req, res) => {
  const { doc, emp } = await loadDoc(req, res);
  if (!doc) return;
  Object.assign(doc, { isDeleted: true, deletedAt: new Date(), deletedBy: req.user._id });
  await doc.save();
  await S.audit(req, 'Documents', `Deleted "${doc.title}" (${emp.name})`, doc.docId);
  return res.json({ success: true, message: `${doc.title} deleted` });
};

exports.CATEGORIES = CATEGORIES;
