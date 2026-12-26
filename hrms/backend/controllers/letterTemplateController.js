/**
 * /api/letter-templates (HR, Admin) – the wording of the exit documents (Employees › Documents › Templates):
 * experience letter, relieving letter and full and final settlement statement. HR and Admin read, change, preview and reset
 * them; the documents are then made from the saved wording (exitController.letter / fnfStatement). Every change is audited.
 */
const LetterTemplate = require('../models/LetterTemplate');
const LT = require('../services/letterTemplate');
const XD = require('../services/exitDocs');
const S = require('../services/employeeService');
const P = require('../services/payrollCalc');

const ok = (res, data = {}) => res.json({ success: true, ...data });
const bad = (res, errors) => res.status(400).json({ success: false, message: errors.length === 1 ? errors[0][1] : 'Some fields are not valid', errors: errors.map(([field, message]) => ({ field, message })) });

const out = t => {
  const d = LT.defaultsOf(t._id);
  return { kind: t._id, title: t.title || d.title, ...Object.fromEntries(LT.FIELDS.map(f => [f, t[f] || ''])), version: t.version || 1,
    isDefault: LT.FIELDS.every(f => (t[f] || '') === (d[f] || '')), updatedBy: t.updatedByName || '', updatedAt: t.updatedBy ? t.updatedAt : null };
};
const kindOf = (req, res) => { const k = String(req.params.kind || ''); if (!LT.KINDS.includes(k)) { res.status(404).json({ success: false, message: 'No such template' }); return null; } return k; };

/** Check and clean the fields sent; returns [values, errors]. */
function clean(kind, b) {
  const v = {}, errs = [];
  for (const f of LT.FIELDS) {
    if (b[f] === undefined) continue;
    let s = String(b[f] === null ? '' : b[f]).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
    s = ['body', 'acknowledgement'].includes(f) ? s.replace(/[ \t]+$/gm, '').trim() : s.replace(/\s+/g, ' ').trim();
    if (s.length > LT.LIMIT[f]) errs.push([f, `${f === 'body' ? 'The letter text' : f} is too long (at most ${LT.LIMIT[f]} characters)`]);
    for (const e of LT.check(s)) errs.push([f, e]);
    v[f] = s;
  }
  if (v.heading !== undefined && v.heading.length < 3) errs.push(['heading', 'Give the document a heading']);
  if (v.body !== undefined && v.body.length < 20) errs.push(['body', 'The letter text is empty']);
  if (kind !== 'fnf' && v.acknowledgement) errs.push(['acknowledgement', 'Only the settlement statement has an acknowledgement']);
  return [v, errs];
}

/** GET /api/letter-templates – the three templates and the placeholders they may use */
exports.list = async (req, res) => {
  const items = [];
  for (const k of LT.KINDS) items.push(out(await LT.getTemplate(k)));
  ok(res, { items, placeholders: LT.PLACEHOLDERS.map(([key, label]) => ({ key, label })) });
};

/** PUT /api/letter-templates/:kind { heading, body, acknowledgement, closing, signatoryName, signatoryDesignation } */
exports.update = async (req, res) => {
  const kind = kindOf(req, res); if (!kind) return;
  const cur = await LT.getTemplate(kind), [v, errs] = clean(kind, req.body || {});
  if (errs.length) return bad(res, errs);
  const changed = LT.FIELDS.filter(f => v[f] !== undefined && v[f] !== (cur[f] || ''));
  if (!changed.length) return ok(res, { message: 'Nothing changed', item: out(cur) });
  if (req.body.version !== undefined && Number(req.body.version) !== (cur.version || 1)) return res.status(409).json({ success: false, message: 'Someone else saved this template a moment ago. Reload it and make your change again.' });
  const by = await S.actorName(req);
  const t = await LetterTemplate.findOneAndUpdate({ _id: kind, version: cur.version || 1 }, { $set: { ...Object.fromEntries(changed.map(f => [f, v[f]])), updatedBy: req.user._id, updatedByName: by }, $inc: { version: 1 } }, { new: true }).lean();
  if (!t) return res.status(409).json({ success: false, message: 'Someone else saved this template a moment ago. Reload it and make your change again.' });
  await S.audit(req, 'Documents', `Updated the ${out(t).title.toLowerCase()} template (${changed.join(', ')})`, kind);
  ok(res, { message: `${out(t).title} template saved. New documents use it.`, item: out(t) });
};

/** POST /api/letter-templates/:kind/reset – back to the default wording */
exports.reset = async (req, res) => {
  const kind = kindOf(req, res); if (!kind) return;
  const cur = await LT.getTemplate(kind), d = LT.defaultsOf(kind);
  if (out(cur).isDefault) return ok(res, { message: 'The template already has the default wording', item: out(cur) });
  const t = await LetterTemplate.findOneAndUpdate({ _id: kind }, { $set: { ...Object.fromEntries(LT.FIELDS.map(f => [f, d[f] || ''])), updatedBy: req.user._id, updatedByName: await S.actorName(req) }, $inc: { version: 1 } }, { new: true }).lean();
  await S.audit(req, 'Documents', `Reset the ${out(t).title.toLowerCase()} template to the default wording`, kind);
  ok(res, { message: `${out(t).title} template reset to the default wording`, item: out(t) });
};

/**
 * POST /api/letter-templates/:kind/preview { …fields (optional, unsaved) } – a PDF with sample employee values, the company's
 * real details and logo, and the wording sent (or the saved wording). Nothing is saved.
 */
exports.preview = async (req, res) => {
  const kind = kindOf(req, res); if (!kind) return;
  const cur = await LT.getTemplate(kind), [v, errs] = clean(kind, req.body || {});
  if (errs.length) return bad(res, errs);
  const t = { ...cur, ...v }, settings = await P.getSettings(), company = XD.companyOf(settings), today = S.localToday();
  const data = { ...LT.sample(), ...Object.fromEntries(Object.entries({ 'company.name': company.name, 'company.address': company.address, 'company.city': company.city, 'company.phone': company.phone, 'company.email': company.email, 'company.gstin': company.gstin }).filter(([, x]) => x)), 'letter.date': XD.longDate(today) };
  const ref = `SAMPLE/${kind === 'experience' ? 'EXP' : kind === 'relieving' ? 'REL' : 'FNF'}`;
  data['letter.ref'] = ref; data['settlement.ref'] = ref;
  let pdf;
  if (kind === 'fnf') {
    const b = XD.breakdown({ amt: 100000, lines: [['Salary for 31 of 31 days in 2026-12 (to 2026-12-31) — sample', 80000], ['Earned leave encashment (10 days, basic ÷ 26) — sample', 25000], ['Salary advance balance (LN000) — sample', -5000]] });
    pdf = await require('../services/fnfPdf').fnfPdf({ template: t, data, company, logo: XD.logoOf(settings), ref, issued: today, breakdown: b, payment: { status: 'Paid', paidOn: data['settlement.paidOn'], by: 'Sample', recordedOn: data['settlement.paidOn'], closedLoans: [] } });
  } else pdf = await require('../services/letterPdf').letterPdf({ kind, template: t, data, company, logo: XD.logoOf(settings), ref, issued: today });
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="Preview-${kind}.pdf"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }).send(pdf);
};
