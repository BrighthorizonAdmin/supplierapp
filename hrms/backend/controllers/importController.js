const Employee = require('../models/Employee');
const ImportBatch = require('../models/ImportBatch');
const User = require('../models/User');
const Counter = require('../models/Counter');
const S = require('../services/employeeService');
const F = require('../services/employeeFields');

// Same columns as the page's template
const COLS = ['Name', 'Designation', 'Department', 'Reports to', 'Location', 'Joined', 'Email', 'Phone', 'Employment type', 'Grade'];
const REQUIRED = ['Name', 'Designation', 'Department', 'Location', 'Joined'];
const MAX_ROWS = 1000;

// HR-131 (decided 29 Dec): the same terms per employment type as onboarding (no probation for interns)
const TERMS = { Intern: { probMonths: 0, notice: 7 }, 'Part-time': { probMonths: 6, notice: 15 } };
const pad = n => String(n).padStart(2, '0');
/** iso + n months, kept on the last day of a shorter month (31 Aug + 6 = 28/29 Feb) */
function addMonths(iso, n) { const [y, m, d] = iso.split('-').map(Number), t = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(Math.min(d, last))}`; }
/** HR-131 (decided 29 Dec): Probation while within the probation period from the joining date, Active after it; interns are never on probation. */
function statusFor(doj, type, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(doj || '')) return '';
  const months = (TERMS[type] || {}).probMonths ?? 6;
  return months === 0 || addMonths(doj, months) <= today ? 'Active' : 'Probation';
}

function parseCSV(text) {
  const rows = []; let row = [], cur = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim()));
}

/** Checks every row against the lists, MongoDB and the rest of the file. Returns [{ row, data, problems }]. */
async function checkRows(rows, idx) {
  const masters = await S.getMasters();
  const existing = await Employee.find({}, 'name workEmail phoneKey status isActive').lean();
  const activeNames = new Set(existing.filter(e => e.status !== 'Exited' && e.isActive).map(e => e.name.toLowerCase()));
  const allNames = new Set(existing.filter(e => e.status !== 'Exited').map(e => e.name.toLowerCase()));
  const emails = new Set(existing.map(e => e.workEmail).filter(Boolean));
  const phones = new Set(existing.map(e => e.phoneKey).filter(Boolean));
  const fileNames = rows.map(r => (r[idx('Name')] || '').trim().toLowerCase());
  const seenName = new Set(), seenEmail = new Set(), seenPhone = new Set(), today = S.localToday();
  return rows.map((r, i) => {
    const g = c => (idx(c) >= 0 ? F.clean(r[idx(c)], 120) : '');
    const data = { name: g('Name'), des: g('Designation'), dep: g('Department'), mgr: g('Reports to') || '—', loc: g('Location'), doj: g('Joined'), email: g('Email').toLowerCase(), phone: g('Phone'), type: g('Employment type') || 'Full-time', grade: g('Grade') || 'E2' };
    data.st = statusFor(data.doj, data.type, today); // shown in the preview
    const p = [];
    const v = F.validateEmployee(data, { masters, isCreate: true });
    for (const [, m] of v.errors) p.push(m.replace(/ is required$/, ' is empty'));
    const ln = data.name.toLowerCase(), pk = F.digits(data.phone).slice(-10);
    if (data.mgr !== '—' && !activeNames.has(data.mgr.toLowerCase()) && !fileNames.includes(data.mgr.toLowerCase())) p.push(`manager “${data.mgr}” not found`);
    if (data.mgr !== '—' && data.mgr.toLowerCase() === ln) p.push('cannot report to themselves');
    if (ln && (allNames.has(ln) || seenName.has(ln))) p.push('duplicate name');
    if (data.email && (emails.has(data.email) || seenEmail.has(data.email))) p.push('email already used');
    if (pk.length === 10 && (phones.has(pk) || seenPhone.has(pk))) p.push('mobile already used');
    seenName.add(ln); if (data.email) seenEmail.add(data.email); if (pk.length === 10) seenPhone.add(pk);
    return { row: i + 2, data, problems: [...new Set(p)] };
  });
}

const view = rows => rows.map(x => ({ row: x.row, d: x.data, err: x.problems }));

/** POST /api/employees/import/preview  multipart: file (.csv, up to 1 MB) — nothing is saved to employees yet */
exports.preview = async (req, res) => {
  if (!req.file) return S.sendErrors(res, [['file', 'Choose a CSV file']]);
  if (!/\.csv$/i.test(req.file.originalname || '')) return S.sendErrors(res, [['file', 'The file must be a .csv']]);
  const buf = req.file.buffer;
  if (buf.includes(0)) return S.sendErrors(res, [['file', 'That is not a text CSV file']]);
  const rows = parseCSV(buf.toString('utf8'));
  if (!rows.length) return res.status(400).json({ success: false, message: 'The file is empty.', error: 'The file is empty.' });
  const hdr = rows[0].map(h => h.trim().toLowerCase()), idx = c => hdr.indexOf(c.toLowerCase());
  const miss = REQUIRED.filter(c => idx(c) < 0);
  if (miss.length) return res.status(400).json({ success: false, message: 'Missing columns: ' + miss.join(', '), error: 'Missing columns: ' + miss.join(', ') });
  if (rows.length - 1 > MAX_ROWS) return res.status(400).json({ success: false, message: `At most ${MAX_ROWS} rows per file` });
  if (rows.length === 1) return res.status(400).json({ success: false, message: 'The file has a header but no rows.', error: 'The file has a header but no rows.' });
  const checked = await checkRows(rows.slice(1), idx);
  const batch = await ImportBatch.create({ createdBy: req.user._id, fileName: F.clean(req.file.originalname, 120), rows: checked });
  const ready = checked.filter(x => !x.problems.length).length;
  return res.json({ success: true, importId: String(batch._id), fileName: batch.fileName, ready, withProblems: checked.length - ready, rows: view(checked) });
};

/** POST /api/employees/import/:importId/commit — creates the rows that are still valid; each preview can be committed once */
exports.commit = async (req, res) => {
  if (!S.isObjectId(req.params.importId)) return res.status(400).json({ success: false, message: 'Unknown import' });
  const batch = await ImportBatch.findOneAndUpdate({ _id: req.params.importId, createdBy: req.user._id, status: 'Previewed' }, { $set: { status: 'Committed' } }, { new: true });
  if (!batch) return res.status(409).json({ success: false, message: 'This import was already used or has expired. Choose the file again.' });

  // check again: someone may have added the same people since the preview
  const fileRows = batch.rows.map(x => COLS.map(c => ({ Name: x.data.name, Designation: x.data.des, Department: x.data.dep, 'Reports to': x.data.mgr === '—' ? '' : x.data.mgr, Location: x.data.loc, Joined: x.data.doj, Email: x.data.email, Phone: x.data.phone, 'Employment type': x.data.type, Grade: x.data.grade }[c])));
  const recheck = (await checkRows(fileRows, c => COLS.indexOf(c))).map((x, i) => ({ ...x, row: batch.rows[i].row }));
  // people whose manager is in the same file are created after that manager
  const order = [], pending = recheck.filter(x => !x.problems.length);
  const inFile = new Set(pending.map(x => x.data.name.toLowerCase()));
  for (let pass = 0; pass < 20 && pending.length; pass++) {
    const ready = pending.filter(x => { const m = x.data.mgr.toLowerCase(); return m === '—' || !inFile.has(m) || order.some(o => o.data.name.toLowerCase() === m); });
    if (!ready.length) break;
    ready.forEach(x => { order.push(x); pending.splice(pending.indexOf(x), 1); });
  }
  const created = [], failed = recheck.filter(x => x.problems.length).map(x => ({ row: x.row, name: x.data.name, errors: x.problems }));
  pending.forEach(x => failed.push({ row: x.row, name: x.data.name, errors: ['manager loop inside the file'] }));
  const today = S.localToday();
  for (const x of order) {
    const d = x.data;
    try {
      const mgr = await S.resolveManager(d.mgr, null);
      if (mgr.error) { failed.push({ row: x.row, name: d.name, errors: [mgr.error] }); continue; }
      const ids = await Employee.find({}, 'employeeId').lean();
      const max = ids.reduce((a, e) => Math.max(a, Number(String(e.employeeId).slice(3)) || 0), 1000);
      const employeeId = 'BV-' + String(await Counter.next('employeeId', max)).padStart(4, '0');
      const t = TERMS[d.type] || {};
      const v = F.validateEmployee({ ...d, ...(t.probMonths !== undefined ? { probMonths: t.probMonths, notice: t.notice } : {}) }, { masters: await S.getMasters(), isCreate: true });
      const emp = new Employee({ employeeId, status: statusFor(d.doj, d.type, today) || 'Probation', createdBy: req.user._id, updatedBy: req.user._id });
      emp.set(v.set);
      // no made-up address: without an Email column value the work email stays empty, as in Add employee
      emp.reportingManager = mgr.id;
      // an existing login with the same work email is linked, as in Add employee; import never creates logins (decided 29 Dec)
      const u = emp.workEmail ? await User.findOne({ email: emp.workEmail }, '_id') : null;
      if (u && !(await Employee.exists({ user: u._id }))) emp.user = u._id;
      await emp.save();
      await S.addHistory(req, emp, 'Joined', `${emp.designation} · ${emp.department} · ${emp.office} (imported)`, d.doj);
      created.push({ row: x.row, id: employeeId, name: emp.name, status: emp.status, login: !!emp.user });
    } catch (err) {
      const dk = S.duplicateKeyError(err);
      failed.push({ row: x.row, name: d.name, errors: [dk ? dk[1] : err.message] });
    }
  }
  failed.sort((a, b) => a.row - b.row);
  batch.result = { created: created.length, failed: failed.length };
  await batch.save();
  await S.audit(req, 'Data', `Imported ${created.length} employees from ${batch.fileName}${failed.length ? ` (${failed.length} rows skipped)` : ''}`, String(batch._id));
  const noLogin = created.filter(x => !x.login).length;
  return res.json({ success: true, message: `${created.length} employee${created.length === 1 ? '' : 's'} imported${failed.length ? `, ${failed.length} skipped` : ''}${noLogin ? `. No logins were created: an Admin can invite them from Users & access` : ''}`, created, failed });
};

exports.COLS = COLS;

exports.parseCSV = parseCSV; // HR-048: also reads biometric device exports
