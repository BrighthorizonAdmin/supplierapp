/**
 * Exit document templates (experience letter, relieving letter, full and final settlement statement):
 * loading (with the defaults from config/letterTemplates.json), checking and filling in the placeholders.
 *
 * Template text:
 *   {{employee.name}}                 a value (see PLACEHOLDERS); an empty value prints as "—"
 *   {{#if clearance.assets}}…{{/if}}  shown only when the value is set (yes / a date / a name); {{else}} is allowed, no nesting
 *   **bold**                          bold text
 *   - item                            a bulleted line
 *   a blank line                      starts a new paragraph; paragraphs left empty by a condition are dropped
 * The wording lives only in the database (and the default file); money and dates come from the saved records.
 */
const LetterTemplate = require('../models/LetterTemplate');
const DEFAULTS = require('../config/letterTemplates.json');

const KINDS = ['experience', 'relieving', 'fnf'];
const FIELDS = ['heading', 'body', 'acknowledgement', 'closing', 'signatoryName', 'signatoryDesignation'];
const LIMIT = { heading: 120, body: 8000, acknowledgement: 2000, closing: 200, signatoryName: 100, signatoryDesignation: 100 };

// [key, what it is, sample value for the preview, kinds it applies to (all when omitted)]
const PLACEHOLDERS = [
  ['company.name', 'Company name (Settings › Payroll › Company)', 'BUVVAS'],
  ['company.address', 'Company address', '2nd Floor, Example Building, Main Road'],
  ['company.city', 'Company city', 'Hyderabad, Telangana'],
  ['company.phone', 'Company phone', '+91 90000 00000'],
  ['company.email', 'Company email', 'hr@example.com'],
  ['company.gstin', 'Company GSTIN', '36ABCDE1234F1Z5'],
  ['employee.name', 'Employee full name', 'Sample Employee'],
  ['employee.firstName', 'Employee first name', 'Sample'],
  ['employee.id', 'Employee ID', 'BV-0000'],
  ['employee.designation', 'Designation', 'Software Engineer'],
  ['employee.department', 'Department', 'Engineering'],
  ['employee.joined', 'Date of joining', '1 April 2024'],
  ['employee.lastDay', 'Last working date', '31 December 2026'],
  ['exit.type', 'Type of exit (Resignation, Termination …)', 'Resignation'],
  ['exit.isResignation', 'Set when the exit is a resignation', 'yes'],
  ['exit.resignationDate', 'Date the resignation was submitted', '1 December 2026'],
  ['letter.date', 'Date of issue', '24 December 2026'],
  ['letter.ref', 'Letter reference', 'EX0/REL'],
  ['clearance.handover', 'Set when "Handover and knowledge transfer" is ticked', 'yes'],
  ['clearance.assets', 'Set when "Company assets returned" is ticked', 'yes'],
  ['clearance.dues', 'Set when "Reimbursements and advances cleared" is ticked', 'yes'],
  ['clearance.access', 'Set when "Email, HRMS and CRM access revoked" is ticked', 'yes'],
  ['clearance.all', 'Set when every checklist item except the settlement is ticked', 'yes'],
  ['settlement.paid', 'Set when the settlement is marked Paid', 'yes'],
  ['settlement.paidOn', 'Date the settlement was paid', '5 January 2027'],
  ['settlement.status', 'Settlement status (Not started, In progress, Paid)', 'Paid'],
  ['settlement.net', 'Net amount of the saved settlement', '₹1,00,000'],
  ['settlement.netWords', 'Net amount in words', 'Rupees One Lakh Only'],
  ['settlement.period', 'Period the settlement covers', '1 December 2026 to 31 December 2026'],
  ['settlement.ref', 'Settlement reference', 'EX0/FNF'],
];
const KEYS = new Set(PLACEHOLDERS.map(p => p[0]));

const clone = o => JSON.parse(JSON.stringify(o));
const defaultsOf = kind => { const d = DEFAULTS[kind]; return d ? clone(d) : null; };

/** The saved template (created from the defaults the first time). */
async function getTemplate(kind) {
  if (!KINDS.includes(kind)) return null;
  let t = await LetterTemplate.findById(kind).lean();
  if (!t) {
    try { t = (await LetterTemplate.create({ _id: kind, ...defaultsOf(kind) })).toObject(); }
    catch (e) { if (e.code !== 11000) throw e; t = await LetterTemplate.findById(kind).lean(); }
  }
  return t;
}

/** Problems with the placeholders of one text: unknown names, an {{else}} or {{/if}} without {{#if}}, nesting, a missing {{/if}}. */
function check(text) {
  const errs = [], seen = new Set();
  let open = false;
  for (const m of String(text || '').matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)) {
    const tok = m[1];
    let k = null;
    if (/^#if\s+/.test(tok)) { if (open) errs.push('Conditions cannot be nested: close {{/if}} first'); open = true; k = tok.replace(/^#if\s+/, ''); }
    else if (tok === 'else') { if (!open) errs.push('{{else}} without {{#if …}}'); }
    else if (tok === '/if') { if (!open) errs.push('{{/if}} without {{#if …}}'); open = false; }
    else k = tok;
    if (k !== null && !KEYS.has(k) && !seen.has(k)) { seen.add(k); errs.push(`Unknown placeholder {{${k}}}`); }
  }
  if (open) errs.push('A {{#if …}} is missing its {{/if}}');
  if (/\{\{(?![^}]*\}\})/.test(String(text || ''))) errs.push('A placeholder is missing its closing }}');
  return [...new Set(errs)];
}

/** Fill in conditions and values. data: { 'employee.name': 'Asha Rao', 'settlement.paid': true, … } */
function fill(text, data) {
  const truthy = k => { const v = data[k]; return !(v === undefined || v === null || v === false || v === ''); };
  let s = String(text || '').replace(/\{\{\s*#if\s+([\w.]+)\s*\}\}([\s\S]*?)\{\{\s*\/if\s*\}\}/g, (_, k, inner) => {
    const [yes, no = ''] = inner.split(/\{\{\s*else\s*\}\}/);
    return truthy(k) ? yes : no;
  });
  s = s.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k) => { const v = data[k]; return v === undefined || v === null || v === '' || v === true || v === false ? (v === true ? 'yes' : '—') : String(v); });
  return s;
}

/** Text runs of one line: [{ text, bold }] from **bold** markers. */
// a space that starts a run becomes a no-break space at the end of the run before it, so a wrapped line never starts with a
// space (a plain trailing space would make the PDF writer break the line after every bold word)
const runs = line => String(line).split(/(\*\*[^*]+\*\*)/).filter(Boolean).map(p => (/^\*\*[^*]+\*\*$/.test(p) ? { text: p.slice(2, -2), bold: true } : { text: p, bold: false }))
  .reduce((a, r) => { const m = /^\s+/.exec(r.text); if (m && a.length) { a[a.length - 1].text += '\u00a0'; r.text = r.text.slice(m[0].length); } if (r.text) a.push(r); return a; }, []);

/** Blocks to print: [{ type: 'p' | 'li', runs }]. Paragraphs a condition left empty are dropped. */
function blocks(text, data) {
  const out = [];
  for (const para of fill(text, data).replace(/\r\n/g, '\n').split(/\n\s*\n/)) {
    const lines = para.split('\n').map(l => l.replace(/\s+$/, '')).filter(l => l.trim());
    let buf = [];
    const flush = () => { const t = buf.join('\n').replace(/[ \t]{2,}/g, ' ').trim(); if (t) out.push({ type: 'p', runs: runs(t) }); buf = []; };
    for (const l of lines) {
      if (/^\s*[-•]\s+/.test(l)) { flush(); out.push({ type: 'li', runs: runs(l.replace(/^\s*[-•]\s+/, '').trim()) }); }
      else buf.push(l.trim());
    }
    flush();
    if (out.length && out[out.length - 1].type === 'li') out[out.length - 1].last = true;
  }
  return out;
}

/** One line of plain text (headings, closing, signatory), placeholders filled in and ** markers removed. */
const line = (text, data) => fill(text, data).replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();

/** Sample values for the preview. */
const sample = () => Object.fromEntries(PLACEHOLDERS.map(([k, , v]) => [k, v === 'yes' ? true : v]));

module.exports = { KINDS, FIELDS, LIMIT, PLACEHOLDERS, DEFAULTS, defaultsOf, getTemplate, check, fill, blocks, line, sample };
