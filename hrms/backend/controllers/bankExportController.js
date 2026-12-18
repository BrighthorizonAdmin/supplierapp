/**
 * HR-077: salary files for any bank.
 *   HR, Admin  choose the bank format, check the preview, make the file, download it again, see the history
 *   Admin      the company's bank details, adding a format from the bank's document, recording that the bank accepted a test, cancelling a file
 *
 * Nobody can be paid twice by accident: a person's salary for a month is in one live file at most (unique index), whatever the
 * bank. Full account numbers are only inside the file itself (stored encrypted); screens, history and the audit log show four digits.
 */
const crypto = require('crypto');
const PayrollRun = require('../models/PayrollRun');
const PayrollEntry = require('../models/PayrollEntry');
const Employee = require('../models/Employee');
const Counter = require('../models/Counter');
const BankFormat = require('../models/BankFormat');
const { SalaryExport, SalaryExportLine } = require('../models/SalaryExport');
const T = require('../services/teamScope');
const S = require('../services/employeeService');
const F = require('../services/bankFormats');
const { encrypt, decrypt } = require('../utils/fieldCrypto');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const MONTH_RX = /^\d{4}-(0[1-9]|1[0-2])$/;
const inr = n => '₹' + Math.round(Number(n)).toLocaleString('en-IN');
const last4 = a => (a ? '••••' + String(a).slice(-4) : '');

/* ───────────── formats ───────────── */

/** The layout and company details of one format, or null. */
async function loadFormat(key) {
  const k = String(key || ''), built = F.BUILT_IN.find(b => b.key === k), doc = await BankFormat.findById(k).lean();
  if (!built && !(doc && doc.custom && doc.active)) return null;
  const tpl = built || { key: k, ...doc.template, setup: F.setupFor(doc.template), plainText: true, source: { title: doc.template.specTitle, url: '', dated: '' }, notes: [] }, version = (doc && doc.version) || 1;
  const setup = doc ? { debitAccount: decrypt(doc.debitAccount), debitIfsc: doc.debitIfsc, corporateId: doc.corporateId, contactEmail: doc.contactEmail, contactMobile: doc.contactMobile } : {};
  const validated = !!(doc && doc.validated && doc.validated.at && doc.validated.version === version);
  return { key: k, tpl, setup, version, validated, doc, custom: !built };
}
const statusOf = x => (x.tpl.generic ? 'list' : x.validated ? 'validated' : x.custom ? 'entered' : 'published');
const formatOut = x => ({
  key: x.key, bank: x.tpl.bank, name: x.tpl.name, status: statusOf(x), custom: x.custom, version: x.version, source: x.tpl.source, notes: x.tpl.notes || [], ext: x.tpl.ext,
  columns: x.tpl.other.map(c => (c.field ? { field: c.field, label: F.FIELDS[c.field][1], max: c.max || null, required: c.required } : { text: c.text })),
  setupFields: Object.entries(x.tpl.setup || {}).map(([k, r]) => ({ key: k, label: F.FIELDS[k][1], hint: r.hint || '' })),
  setup: { debitAccount: last4(x.setup.debitAccount), debitIfsc: x.setup.debitIfsc || '', corporateId: x.setup.corporateId || '', contactEmail: x.setup.contactEmail || '', contactMobile: x.setup.contactMobile || '' },
  missing: F.checkSetup(x.tpl, x.setup).map(e => e[1]), validated: x.validated ? { at: x.doc.validated.at, by: x.doc.validated.by, note: x.doc.validated.note } : null,
});

/** GET /api/payroll/bank-formats (HR, Admin) */
exports.formats = async (req, res) => {
  const custom = await BankFormat.find({ custom: true, active: true }, '_id').sort({ createdAt: 1 }).lean(), items = [];
  for (const k of [...F.BUILT_IN.map(b => b.key), ...custom.map(c => c._id)]) items.push(formatOut(await loadFormat(k)));
  ok(res, { items, needsSpec: F.NEEDS_SPEC.filter(n => !items.some(i => i.custom && i.bank.toLowerCase() === n.bank.toLowerCase())), fields: Object.entries(F.FIELDS).map(([key, [who, label]]) => ({ key, who, label })) });
};

/** PUT /api/payroll/bank-formats/:key/setup (Admin) – the company account and IDs the file needs. An empty account number keeps the saved one. */
exports.saveSetup = async (req, res) => {
  const x = await loadFormat(req.params.key); if (!x) return T.fail(res, 404, 'Unknown bank format');
  const b = req.body || {}, keys = Object.keys(x.tpl.setup || {}); if (!keys.length) return T.fail(res, 409, 'This format needs no company details.');
  const next = { ...x.setup }; for (const k of keys) if (typeof b[k] === 'string' && (k !== 'debitAccount' || b[k].trim())) next[k] = T.clean(b[k], 80).replace(/\s/g, '')[k === 'debitIfsc' ? 'toUpperCase' : 'toString']();
  const errs = F.checkSetup(x.tpl, next); if (errs.length) return T.bad(res, errs);
  const set = Object.fromEntries(keys.map(k => [k, k === 'debitAccount' ? encrypt(next[k]) : next[k]]));
  await BankFormat.updateOne({ _id: x.key }, { $set: { ...set, updatedBy: await S.actorName(req) } }, { upsert: true });
  await S.audit(req, 'Payroll', `Changed the company details for the ${x.tpl.bank} salary file (account ${last4(next.debitAccount)})`, 'BANK-' + x.key, keys.filter(k => next[k] !== x.setup[k]));
  ok(res, { message: `${x.tpl.bank} details saved`, item: formatOut(await loadFormat(x.key)) });
};

/** POST /api/payroll/bank-formats, PUT /api/payroll/bank-formats/:key (Admin) – a format entered from the bank's own document */
exports.saveCustom = async (req, res) => {
  const { value, errors } = F.readCustom(req.body || {}); if (errors.length) return T.bad(res, errors);
  const by = await S.actorName(req); let key = req.params.key;
  if (key) { const done = await BankFormat.findOneAndUpdate({ _id: String(key), custom: true, active: true }, { $set: { template: value, updatedBy: by }, $inc: { version: 1 }, $unset: { validated: 1 } }); if (!done) return T.fail(res, 404, 'Only formats added here can be changed.'); }
  else { key = 'custom-' + (await Counter.next('bankFormat', 100)); await BankFormat.create({ _id: key, custom: true, template: value, updatedBy: by }); }
  await S.audit(req, 'Payroll', `${req.params.key ? 'Changed' : 'Added'} the salary file format ${value.bank}: ${value.name} (from "${value.specTitle}")`, 'BANK-' + key);
  ok(res, { message: `${value.bank} format saved. It is not validated until the bank accepts a test upload.`, item: formatOut(await loadFormat(key)) }, req.params.key ? 200 : 201);
};

/** POST /api/payroll/bank-formats/:key/remove (Admin) – hides a format added here; past files are kept */
exports.removeCustom = async (req, res) => {
  const d = await BankFormat.findOneAndUpdate({ _id: String(req.params.key), custom: true, active: true }, { $set: { active: false } }); if (!d) return T.fail(res, 404, 'Only formats added here can be removed.');
  await S.audit(req, 'Payroll', `Removed the salary file format ${d.template.bank}: ${d.template.name}`, 'BANK-' + d._id); ok(res, { message: 'Format removed' });
};

/** POST /api/payroll/bank-formats/:key/validation (Admin) { accepted: true, note } or { accepted: false } */
exports.setValidation = async (req, res) => {
  const x = await loadFormat(req.params.key), b = req.body || {}, note = T.clean(b.note, 300); if (!x || x.tpl.generic) return T.fail(res, 404, 'Unknown bank format');
  if (typeof b.accepted !== 'boolean') return T.bad(res, [['accepted', 'true or false']]);
  if (b.accepted && note.length < 10) return T.bad(res, [['note', 'Say how the bank confirmed it: who, when, and the upload reference']]);
  if (b.accepted && !(await SalaryExport.exists({ format: x.key, formatVersion: x.version, status: { $ne: 'Preparing' } }))) return T.fail(res, 409, 'Make a file in this format and upload it to the bank first.');
  const by = await S.actorName(req);
  await BankFormat.updateOne({ _id: x.key }, b.accepted ? { $set: { validated: { at: new Date(), by, note, version: x.version } } } : { $unset: { validated: 1 } }, { upsert: true });
  await S.audit(req, 'Payroll', b.accepted ? `Recorded that ${x.tpl.bank} accepted the salary file format "${x.tpl.name}" v${x.version}: ${note}` : `Withdrew the validation of the ${x.tpl.bank} salary file format`, 'BANK-' + x.key);
  ok(res, { message: b.accepted ? 'Recorded as validated with the bank' : 'Marked as not validated', item: formatOut(await loadFormat(x.key)) });
};

/* ───────────── who is paid ───────────── */

async function loadRun(req, res) {
  const r = MONTH_RX.test(String(req.params.month || '')) ? await PayrollRun.findOne({ month: req.params.month }).lean() : null;
  if (!r) { T.fail(res, 404, 'No payroll for that month'); return null; }
  if (r.step < 4) { T.fail(res, 409, 'The salary file is available after Finance approval.'); return null; }
  return r;
}

/** Everyone in the frozen payroll: to pay now, or why not. Amounts come only from the frozen entries. */
async function people(run, tpl) {
  const entries = await PayrollEntry.find({ run: run._id }, 'employee employeeId name net').sort({ name: 1, employeeId: 1 }).lean();
  const [emps, lines, used] = await Promise.all([Employee.find({ _id: { $in: entries.map(e => e.employee) } }, 'bank').lean(), SalaryExportLine.find({ run: run._id, active: true }, 'employee exportId').lean(), SalaryExport.exists({ run: run._id })]);
  const bank = new Map(emps.map(e => [String(e._id), e.bank || {}])), sent = new Map(lines.map(l => [String(l.employee), l.exportId]));
  const held = new Set((run.holds || []).filter(h => !h.releasedAt).map(h => String(h.employee))), late = new Set((run.holds || []).filter(h => h.releasedAfterPayment).map(h => String(h.employee)));
  const rows = entries.map(e => {
    const k = String(e.employee), b = bank.get(k) || {}, name = String(b.accountHolder || '').trim();
    const p = { employee: e.employee, employeeId: e.employeeId, name: name || e.name, holderGiven: !!name, account: decrypt(b.accountNumber).replace(/\s/g, ''), ifsc: String(b.ifsc || '').toUpperCase(), bankName: b.bankName || '', amount: e.net };
    if (sent.has(k)) return { p, skip: `Already in ${sent.get(k)}`, done: true };
    if (held.has(k)) return { p, skip: 'Salary on hold' };
    // a month marked paid before any file was made here was paid another way: only salaries released afterwards are still due
    if (run.step >= 5 && !used && !late.has(k)) return { p, skip: 'Month already marked paid', done: true };
    if (e.net === 0) return { p, skip: 'Net pay is zero', done: true };
    return { p, ...F.checkPerson(tpl, p) };
  });
  // two people with one account is sometimes right (a joint account) but is also how a wrong number shows up
  const by = new Map(); rows.filter(r => !r.skip && r.p.account).forEach(r => by.set(r.p.account, [...(by.get(r.p.account) || []), r]));
  for (const g of by.values()) if (g.length > 1) g.forEach(r => r.warnings.push(`Same account number as ${g.filter(x => x !== r).map(x => x.p.name).join(', ')}`));
  return rows;
}
const summary = rows => { const good = rows.filter(r => !r.skip && !r.errors.length); return { good, bad: rows.filter(r => !r.skip && r.errors.length), count: good.length, total: good.reduce((a, r) => a + r.p.amount, 0) }; };

/** GET /api/payroll/runs/:month/salary-file?format= (HR, Admin) – the preview; nothing is saved */
exports.preview = async (req, res) => {
  const r = await loadRun(req, res); if (!r) return;
  const x = await loadFormat(req.query.format); if (!x) return T.bad(res, [['format', 'Choose a bank format']]);
  const rows = await people(r, x.tpl), s = summary(rows);
  ok(res, { month: r.month, paid: r.step >= 5, format: formatOut(x), count: s.count, total: s.total, problems: s.bad.length, today: T.today(),
    items: rows.map(w => ({ employeeId: w.p.employeeId, name: w.p.name, bankName: w.p.bankName, ifsc: w.p.ifsc, account: last4(w.p.account), amount: w.p.amount, mode: w.skip || w.errors.length ? '' : F.isOwn(x.tpl, w.p) ? x.tpl.codes.own : x.tpl.codes.other, status: w.skip ? 'left out' : w.errors.length ? 'problem' : 'ready', done: !!w.done, reason: w.skip || '', errors: w.errors || [], warnings: w.warnings || [] })) });
};

/**
 * POST /api/payroll/runs/:month/salary-file (HR, Admin) { format, count, total, date?, leaveOutProblems?, acceptUnvalidated? }
 * count and total are what the preview showed: if anything changed since, nothing is made.
 */
exports.generate = async (req, res) => {
  const r = await loadRun(req, res); if (!r) return;
  const b = req.body || {}, x = await loadFormat(b.format), today = T.today(), date = b.date || today; if (!x) return T.bad(res, [['format', 'Choose a bank format']]);
  const miss = F.checkSetup(x.tpl, x.setup); if (miss.length) return T.fail(res, 409, `Company bank details are missing for ${x.tpl.bank}. Admin adds them in Settings › Bank formats. ${miss.map(m => m[1]).join('; ')}`);
  if (!T.isoOk(date) || date < today || date > T.addDays(today, 30)) return T.bad(res, [['date', 'Payment date: today up to 30 days ahead']]);
  if (!x.tpl.generic && !x.validated && b.acceptUnvalidated !== true) return T.fail(res, 409, `${x.tpl.bank} has not confirmed this format yet. Tick the box to make the file as a test upload.`);
  // a server restart in the middle of making a file frees its people after ten minutes
  for (const old of await SalaryExport.find({ run: r._id, status: 'Preparing', createdAt: { $lt: new Date(Date.now() - 600000) } }, 'exportId').lean()) { await SalaryExportLine.updateMany({ exportId: old.exportId }, { $set: { active: false } }); await SalaryExport.updateOne({ _id: old._id }, { $set: { status: 'Cancelled', cancelled: { at: new Date(), by: 'System', reason: 'Not finished' } } }); }
  const rows = await people(r, x.tpl), s = summary(rows);
  if (s.bad.length && b.leaveOutProblems !== true) return T.fail(res, 409, `${s.bad.length} employee(s) have missing or wrong bank details: ${s.bad.slice(0, 5).map(w => w.p.name).join(', ')}${s.bad.length > 5 ? '…' : ''}. Fix them, or choose to leave them out.`);
  if (!s.count) return T.fail(res, 409, 'Nobody is left to pay in a new file for this month.');
  if (Number(b.count) !== s.count || Number(b.total) !== s.total) return T.fail(res, 409, `The payments changed since the preview (now ${s.count}, ${inr(s.total)}). Check the preview again.`);
  if (x.tpl.maxRows && s.count > x.tpl.maxRows) return T.fail(res, 409, `${x.tpl.bank} accepts at most ${x.tpl.maxRows} payments in a file.`);
  const n = await Counter.next('salaryExport', 100), exportId = 'BX' + n, ref = `SAL${r.month.slice(2, 4)}${r.month.slice(5, 7)}B${n}`;
  const pay = s.good.map((w, i) => ({ ...w.p, reference: `${ref}E${String(i + 1).padStart(4, '0')}` })), seq = (await Counter.next('salaryExport-' + x.key)) % 1000000 || 1;
  let text; try { text = F.render(x.tpl, { count: s.count, total: s.total, ref, seq, date, month: r.month, setup: x.setup }, pay); } catch (e) { return T.fail(res, 409, `The file could not be made: ${e.message}.`); }
  const by = await S.actorName(req), fileName = `salary-${r.month}-${x.key}-${exportId}.${x.tpl.ext}`;
  const doc = await SalaryExport.create({ exportId, run: r._id, month: r.month, format: x.key, bank: x.tpl.bank, formatName: x.tpl.name, formatVersion: x.version, formatValidated: x.validated, reference: ref, seq, paymentDate: date, debitLast4: String(x.setup.debitAccount || '').slice(-4), count: s.count, total: s.total,
    leftOut: rows.filter(w => !w.done && (w.skip || w.errors.length)).map(w => ({ employeeId: w.p.employeeId, name: w.p.name, amount: w.p.amount, reason: w.skip || w.errors.join('; ') })), fileName, sha256: crypto.createHash('sha256').update(text).digest('hex'), content: encrypt(text), by: req.user._id, byName: by });
  const undo = async () => { await SalaryExportLine.updateMany({ exportId }, { $set: { active: false } }); await SalaryExport.updateOne({ _id: doc._id }, { $set: { status: 'Cancelled', cancelled: { at: new Date(), by: 'System', reason: 'Not finished' } } }); };
  try {
    // the unique index decides when two people press the button together
    await SalaryExportLine.insertMany(pay.map(p => ({ exportId, run: r._id, employee: p.employee, employeeId: p.employeeId, name: p.name, bankName: p.bankName, ifsc: p.ifsc, accountLast4: p.account.slice(-4), amount: p.amount, mode: F.isOwn(x.tpl, p) ? x.tpl.codes.own : x.tpl.codes.other, reference: p.reference })));
    // a salary put on hold while the file was being made must not go out
    const now = await PayrollRun.findById(r._id, 'holds').lean(), held = new Set((now.holds || []).filter(h => !h.releasedAt).map(h => String(h.employee)));
    if (pay.some(p => held.has(String(p.employee)))) { await undo(); return T.fail(res, 409, 'A salary was put on hold just now. Check the preview again.'); }
  } catch (e) { await undo(); if (e.code === 11000) return T.fail(res, 409, 'Someone else has just made a file with these salaries. Look at the history below.'); throw e; }
  await SalaryExport.updateOne({ _id: doc._id }, { $set: { status: 'Ready' } });
  await S.audit(req, 'Payroll', `${r.month}: made salary file ${exportId} for ${x.tpl.bank} (${s.count} payments, ${inr(s.total)}${doc.leftOut.length ? `, ${doc.leftOut.length} left out` : ''}${x.validated || x.tpl.generic ? '' : ', format not validated'})`, 'PAY-' + r.month);
  ok(res, { message: `${exportId} made: ${s.count} payments, ${inr(s.total)}`, exportId }, 201);
};

/* ───────────── history ───────────── */

/** GET /api/payroll/runs/:month/salary-files (HR, Admin) */
exports.history = async (req, res) => {
  if (!MONTH_RX.test(String(req.params.month || ''))) return T.bad(res, [['month', 'Month must look like 2026-11']]);
  const rows = await SalaryExport.find({ month: req.params.month }).sort({ createdAt: -1 }).lean(), lines = await SalaryExportLine.find({ exportId: { $in: rows.map(r => r.exportId) } }).sort({ reference: 1 }).lean();
  ok(res, { items: rows.filter(r => !(r.status === 'Cancelled' && r.cancelled.by === 'System')).map(r => ({ id: r.exportId, bank: r.bank, formatName: r.formatName, format: r.format, validated: !!r.formatValidated, reference: r.reference, paymentDate: r.paymentDate, debit: r.debitLast4 ? '••••' + r.debitLast4 : '', count: r.count, total: r.total, leftOut: r.leftOut || [], fileName: r.fileName, sha256: r.sha256, status: r.status, at: r.createdAt, by: r.byName, downloads: r.downloads || [], cancelled: r.status === 'Cancelled' ? r.cancelled : null,
    lines: lines.filter(l => l.exportId === r.exportId).map(l => ({ employeeId: l.employeeId, name: l.name, bankName: l.bankName, ifsc: l.ifsc, account: '••••' + l.accountLast4, amount: l.amount, mode: l.mode, reference: l.reference })) })) });
};

/** GET /api/payroll/salary-files/:id/file (HR, Admin) – always the same file; every download is logged */
exports.download = async (req, res) => {
  const x = await SalaryExport.findOne({ exportId: String(req.params.id || '') }).select('+content').lean();
  if (!x || x.status === 'Preparing') return T.fail(res, 404, 'Salary file not found');
  if (x.status === 'Cancelled') return T.fail(res, 409, `${x.exportId} was cancelled and must not be uploaded.`);
  const text = decrypt(x.content);
  if (!text || crypto.createHash('sha256').update(text).digest('hex') !== x.sha256) return T.fail(res, 500, 'The stored file failed its integrity check. Do not pay from it; ask your Admin.');
  const by = await S.actorName(req), n = (x.downloads || []).length;
  await SalaryExport.updateOne({ _id: x._id }, { $push: { downloads: { at: new Date(), by } } });
  await S.audit(req, 'Export', `Downloaded salary file ${x.exportId} (${x.bank}, ${x.month}, ${x.count} payments${n ? `, download ${n + 1}` : ''})`, 'PAY-' + x.month);
  res.set({ 'Content-Type': `text/${x.fileName.endsWith('.csv') ? 'csv' : 'plain'}; charset=utf-8`, 'Content-Disposition': `attachment; filename="${x.fileName}"`, 'X-Content-Type-Options': 'nosniff' }).send(text);
};

/** POST /api/payroll/salary-files/:id/cancel (Admin) { reason, notUploaded: true } – its people can then go into a new file */
exports.cancel = async (req, res) => {
  const b = req.body || {}, reason = T.clean(b.reason, 300);
  if (reason.length < 5) return T.bad(res, [['reason', 'Give a reason']]);
  if (b.notUploaded !== true) return T.bad(res, [['notUploaded', 'Confirm that the bank has not paid this file']]);
  const by = await S.actorName(req), x = await SalaryExport.findOneAndUpdate({ exportId: String(req.params.id || ''), status: 'Ready' }, { $set: { status: 'Cancelled', cancelled: { at: new Date(), by, reason } } });
  if (!x) return T.fail(res, 409, 'Only a live salary file can be cancelled.');
  await SalaryExportLine.updateMany({ exportId: x.exportId }, { $set: { active: false } });
  await S.audit(req, 'Payroll', `${x.month}: cancelled salary file ${x.exportId} (${x.bank}, ${x.count} payments, ${inr(x.total)}): ${reason}`, 'PAY-' + x.month);
  ok(res, { message: `${x.exportId} cancelled. Its ${x.count} salaries can go into a new file.` });
};
