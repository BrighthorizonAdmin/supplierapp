/**
 * Buvvas CRM — Prospect master from Excel.
 * template()                    → .xlsx to fill in (one prospect per row, columns read by their heading)
 * importProspects(buf, apply)   → checks every row; apply=false only previews, apply=true saves.
 * Prospect ID empty = a new prospect (refused when it duplicates one already there: same name, GSTIN, mobile or email).
 * Prospect ID filled = update that prospect: only the cells that are filled in are changed; empty cells keep what is there.
 * Companies are saved before individuals, so an individual can be linked to a company added in the same file.
 */
const ExcelJS = require('exceljs');
const CrmProspect = require('./model/CrmProspect.model');
const CrmMaster = require('./model/CrmMaster.model');
const User = require('../auth/model/User.model');
const svc = require('./crm.service');
const { AppError } = require('../../middlewares/error.middleware');

const { pickProspect, prospectDup, nameKey, phoneKey } = svc._pro;
const GST_TREAT = ['Registered Business - Regular', 'Registered Business - Composition', 'Unregistered Business', 'Consumer'];
const GRADES = ['A', 'B', 'C'];
const TERMS = ['Immediate', '15 days', '30 days'];
const PRICE = ['Retail', 'Dealer'];

// [key, heading, width, other headings accepted]
const COLS = [
  ['code', 'Prospect ID', 14, ['id', 'code']], ['type', 'Type *', 13], ['name', 'Name *', 32], ['company', 'Company (for Individual)', 28, ['linked company', 'company']],
  ['title', 'Title', 8], ['job', 'Job position', 18], ['street', 'Street', 30], ['street2', 'Street 2', 22], ['city', 'City', 18], ['pin', 'ZIP', 9, ['pincode', 'pin', 'pin code']],
  ['state', 'State', 20], ['country', 'Country', 10], ['phone', 'Mobile 1', 15, ['mobile', 'phone', 'mobile number']], ['landline', 'Mobile 2', 15, ['landline']], ['email', 'Email', 26], ['website', 'Website', 22],
  ['gstTreatment', 'GST treatment', 26], ['gstin', 'GSTIN', 18, ['tax id', 'gst']], ['pan', 'PAN', 12], ['grade', 'Grade', 8, ['grade of customer']], ['tags', 'Tags', 14],
  ['invoiceBranch', 'Invoice branch', 16, ['sales team']], ['salesperson', 'Salesperson (login email)', 26, ['salesperson']], ['paymentTerms', 'Payment terms', 14], ['priceList', 'Price list', 10],
  ['notes', 'Notes', 30], ['cName', 'Contact name', 20], ['cPhone', 'Contact mobile', 15], ['cEmail', 'Contact email', 24], ['cJob', 'Contact job position', 18],
];
const LABEL = Object.fromEntries(COLS.map(([k, h]) => [k, h.replace(/ \*$/, '').replace(/ \(.*\)$/, '')]));
LABEL.partner = 'Made a partner';
const norm = (h) => String(h || '').toLowerCase().replace(/[*]/g, '').replace(/\(.*\)/, '').trim();
const colKey = (h) => { const t = norm(h); const c = COLS.find(([k, head, , alt]) => t === k.toLowerCase() || t === norm(head) || (alt || []).includes(t)); return c ? c[0] : null; };
const clean = (v) => {
  if (v && typeof v === 'object') v = v.text || v.result || (v.richText ? v.richText.map((x) => x.text).join('') : v.hyperlink || '');
  return String(v == null ? '' : v).trim().replace(/\s+/g, ' ');
};
const pickOf = (list, v) => list.find((x) => x.toLowerCase() === String(v).toLowerCase());

const head = (ws, cols) => {
  ws.columns = cols.map(([header, width]) => ({ header, width }));
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F5BD3' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
};
const masters = async () => {
  const [st, ct, tm] = await Promise.all(['State', 'City', 'Sales Team'].map((category) => CrmMaster.findOne({ category }).lean()));
  return { states: (st && st.values) || [], cities: (ct && ct.values) || [], cityState: (ct && ct.map) || {}, teams: (tm && tm.values) || [] };
};

const template = async (partner) => {
  const m = await masters();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Buvvas CRM';
  const ws = wb.addWorksheet(partner ? 'Partners' : 'Prospects');
  head(ws, COLS.map(([, h, w]) => [h, w]));
  ['A', 'J', 'M', 'N', 'R', 'AB'].forEach((c) => { ws.getColumn(c).numFmt = '@'; }); // IDs, ZIP and phone numbers stay text (no lost leading 0)
  const ref = wb.addWorksheet('Lists (pick from)');
  head(ref, [['Type', 12], ['State', 40], ['GST treatment', 32], ['Grade', 8], ['Payment terms', 14], ['Price list', 10], ['Invoice branch', 20]]);
  const lists = [['Company', 'Individual'], [...m.states].sort((a, b) => a.localeCompare(b)), GST_TREAT, GRADES, TERMS, PRICE, m.teams];
  const most = Math.max(...lists.map((l) => l.length));
  for (let i = 0; i < most; i += 1) ref.addRow(lists.map((l) => l[i] || ''));
  const dv = (col, li, title) => {
    const letter = String.fromCharCode(65 + li);
    for (let r = 2; r <= 2001; r += 1) ws.getCell(`${col}${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`'Lists (pick from)'!$${letter}$2:$${letter}$${Math.max(2, lists[li].length + 1)}`], showErrorMessage: true, errorTitle: title, error: `Pick ${title} from the list` };
  };
  dv('B', 0, 'Type'); dv('K', 1, 'State'); dv('Q', 2, 'GST treatment'); dv('T', 3, 'Grade'); dv('X', 4, 'Payment terms'); dv('Y', 5, 'Price list'); if (m.teams.length) dv('V', 6, 'Invoice branch');
  const help = wb.addWorksheet('Help');
  help.columns = [{ width: 130 }];
  help.getRow(1).font = { bold: true };
  [partner ? 'How to fill the Partners sheet (partners are offered in Lead Referred By on the lead form)' : 'How to fill the Prospects sheet', '',
    'One prospect per row. Type and Name are required; every other column is optional.',
    'Prospect ID: leave it empty for a new prospect. To update one already in the CRM, put its ID (e.g. P-202612-0003, shown in Masters → Prospect): only the cells you fill are changed.',
    'Type: Company or Individual. Company (for Individual): the company the person works for, by its name or Prospect ID; it can be a company added further up in this file.',
    'City and State: a city already in Masters → City fills its state by itself. A new city needs its State; it is added to the City master.',
    'State, GST treatment, Grade, Payment terms, Price list, Invoice branch: pick from the list (see the "Lists (pick from)" sheet).',
    'Mobile 1 / Mobile 2: numbers only (6 to 15 digits; +, spaces and - allowed). Email: name@company.com. GSTIN: 15 characters, e.g. 36AAKCS1209L1Z4. ZIP: 6 digits.',
    'Salesperson: the login email of a user in the CRM.',
    'Contact name / mobile / email / job position: adds one contact person to the prospect (skipped when a contact with that name is already there).',
    'Duplicates are not imported: a new prospect with the same name, GSTIN, mobile or email as one already there is shown as a problem. Use its Prospect ID to update it instead.',
    'Nothing is saved until you check the preview and click Import.', '',
    (partner ? 'Example rows (copy into the Partners sheet if you like):' : 'Example rows (copy into the Prospects sheet if you like):'),
    'Type Company · Name Sri Lakshmi Super Market · City Hyderabad · Mobile 9876543210 · GSTIN 36AAKCS1209L1Z4 · GST treatment Registered Business - Regular · Contact name Ravi Kumar',
    'Type Individual · Name Ravi Kumar · Company (for Individual) Sri Lakshmi Super Market · Job position Owner · Mobile 9876543211',
  ].forEach((t) => help.addRow([t]));
  return wb.xlsx.writeBuffer();
};

const readRows = async (buf) => {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch (e) { throw new AppError('Could not read the file. Upload the .xlsx template (Excel workbook).', 400); }
  const ws = wb.worksheets[0];
  if (!ws) throw new AppError('The file has no sheet', 400);
  const N = Math.max(2, Math.min(60, ws.columnCount || 2));
  const idx = Array.from({ length: N }, (_, i) => i + 1);
  const keys = idx.map((i) => colKey(clean(ws.getRow(1).getCell(i).value)));
  if (!keys.includes('name') || !keys.includes('type')) throw new AppError('This is not the Prospect template: the Type and Name columns are missing. Download the template and fill it in.', 400);
  const rows = [];
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    if (n === 1) return;
    const r = {};
    idx.forEach((i, j) => { if (keys[j] && r[keys[j]] === undefined) r[keys[j]] = clean(row.getCell(i).value); });
    if (Object.values(r).some(Boolean)) rows.push({ n, r });
  });
  if (rows.length > 2000) throw new AppError('At most 2000 rows in one file. Split the file and import it in parts.', 400);
  return rows;
};

const FIELDS = ['title', 'job', 'street', 'street2', 'city', 'pin', 'state', 'country', 'phone', 'landline', 'email', 'website', 'gstTreatment', 'gstin', 'pan', 'grade', 'tags', 'invoiceBranch', 'paymentTerms', 'priceList', 'notes'];

const importProspects = async (buf, apply, user, { partner } = {}) => {
  if (!buf || !buf.length) throw new AppError('Choose the Excel file to import', 400);
  const rows = await readRows(buf);
  const m = await masters();
  const all = await CrmProspect.find({ mergedInto: { $exists: false } }).select('code name type company contacts').lean();
  const byCode = new Map(all.map((p) => [String(p.code || '').toUpperCase(), p]));
  const companies = all.filter((p) => p.type === 'Company');
  const users = await User.find({ isActive: { $ne: false } }).select('email').lean();
  const userOf = new Map(users.map((u) => [String(u.email || '').toLowerCase(), u._id]));
  const errors = []; const added = []; const changed = []; let same = 0;
  const seen = { name: new Map(), gst: new Map(), phone: new Map() }; // duplicates inside the file
  const fileCompanies = new Map(); // nameKey -> row number (companies added by this file)
  const plan = [];

  // 1. check every row
  for (const { n, r } of rows) {
    try {
      const type = r.type ? pickOf(['Company', 'Individual'], r.type) : 'Company';
      if (!type) throw new AppError(`Type must be Company or Individual (not "${r.type}")`, 400);
      if (!r.name) throw new AppError('Name is empty', 400);
      const d = { type, name: r.name };
      if (partner) d.partner = true; // Partner import: every row is (or becomes) a partner
      FIELDS.forEach((k) => { if (r[k]) d[k] = r[k]; });
      if (d.state) { const s0 = pickOf(m.states, d.state); if (!s0) throw new AppError(`State "${d.state}" is not in Masters → State`, 400); d.state = s0; }
      if (d.city) {
        const c0 = pickOf(m.cities, d.city);
        if (c0) { d.city = c0; if (!d.state) d.state = m.cityState[c0] || ''; }
        else if (!d.state) throw new AppError(`City "${d.city}" is not in Masters → City: fill its State so it is added`, 400);
      }
      if (d.pin && !/^[1-9]\d{5}$/.test(d.pin)) throw new AppError(`ZIP ${d.pin}: 6 digits, not starting with 0`, 400);
      if (d.gstTreatment) { const g = pickOf(GST_TREAT, d.gstTreatment); if (!g) throw new AppError(`GST treatment "${d.gstTreatment}": pick one from the list`, 400); d.gstTreatment = g; }
      if (d.grade) { const g = pickOf(GRADES, d.grade); if (!g) throw new AppError('Grade: A, B or C', 400); d.grade = g; }
      if (d.paymentTerms) { const g = pickOf(TERMS, d.paymentTerms); if (!g) throw new AppError(`Payment terms: ${TERMS.join(', ')}`, 400); d.paymentTerms = g; }
      if (d.priceList) { const g = pickOf(PRICE, d.priceList); if (!g) throw new AppError(`Price list: ${PRICE.join(' or ')}`, 400); d.priceList = g; }
      if (d.invoiceBranch && m.teams.length) { const g = pickOf(m.teams, d.invoiceBranch); if (!g) throw new AppError(`Invoice branch "${d.invoiceBranch}" is not in Masters → Sales Team`, 400); d.invoiceBranch = g; }
      if (d.pan) { d.pan = d.pan.toUpperCase(); if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(d.pan)) throw new AppError(`PAN ${d.pan}: 10 characters, e.g. AAKCS1209L`, 400); }
      if (r.salesperson) { const id = userOf.get(r.salesperson.toLowerCase()); if (!id) throw new AppError(`Salesperson ${r.salesperson}: no CRM user with this login email`, 400); d.salesperson = String(id); }
      let companyRef = null; // existing company id, or the name key of a company added by this file
      if (type === 'Individual' && r.company) {
        const hit = byCode.get(r.company.toUpperCase());
        const ex = hit && hit.type === 'Company' ? hit : companies.find((c) => nameKey(c.name) === nameKey(r.company));
        if (ex) d.company = String(ex._id);
        else if (fileCompanies.has(nameKey(r.company)) || rows.some((x) => x.n !== n && nameKey(x.r.name) === nameKey(r.company) && pickOf(['Company'], x.r.type || 'Company'))) companyRef = nameKey(r.company);
        else throw new AppError(`Company "${r.company}" is not in Masters → Prospect (add it first, or in a row of this file)`, 400);
      }
      if (r.cName) d.contacts = [{ kind: 'Contact', name: r.cName, phone: r.cPhone || '', email: r.cEmail || '', job: r.cJob || '' }];
      const { out } = pickProspect(d); // checks mobile, landline, email, GSTIN and the contact
      const key = `${type}:${nameKey(r.name)}`;
      const dupIn = (map, k, what) => { if (!k) return; if (map.has(k)) throw new AppError(`Same ${what} as row ${map.get(k)} of this file`, 400); map.set(k, n); };

      if (r.code) {
        const cur = byCode.get(r.code.toUpperCase());
        if (!cur) throw new AppError(`Prospect ID ${r.code} is not in Masters → Prospect (leave it empty for a new prospect)`, 400);
        const full = await CrmProspect.findById(cur._id).lean();
        const set = {}; const diff = [];
        Object.keys(out).forEach((k) => {
          if (k === 'contacts') return;
          const a = String(full[k] == null ? '' : full[k]); const b = String(out[k]);
          if (k === 'company' ? String(full.company || '') !== b : a !== b) { set[k] = out[k]; diff.push(k === 'name' ? `Name ${a} → ${b}` : LABEL[k] || k); }
        });
        if (out.contacts && !(full.contacts || []).some((c) => nameKey(c.name) === nameKey(out.contacts[0].name))) { set.contacts = [...(full.contacts || []), out.contacts[0]]; diff.push(`Contact ${out.contacts[0].name} added`); }
        if (!diff.length && !companyRef) { same += 1; continue; }
        if (set.name || set.gstin || set.phone || set.landline || set.email || set.type || set.contacts) {
          const { dup } = await prospectDup({ ...full, ...set }, String(full._id));
          if (dup) throw new AppError(`${full.code}: ${dup.code} ${dup.name} already has ${dup.why}`, 409);
        }
        plan.push({ n, id: String(full._id), set, companyRef });
        changed.push(`${full.code} ${set.name || full.name}: ${diff.join(', ') || 'Company'}`);
      } else {
        dupIn(seen.name, key, 'name'); dupIn(seen.gst, out.gstin, 'GSTIN'); dupIn(seen.phone, phoneKey(out.phone), 'mobile');
        const { dup } = await prospectDup({ ...out, contacts: out.contacts || [] });
        if (dup) throw new AppError(`Already in Masters → Prospect: ${dup.code} ${dup.name}${dup.active ? '' : ' (inactive)'} has ${dup.why}. Put ${dup.code} in the Prospect ID column to update it`, 409);
        if (type === 'Company') fileCompanies.set(nameKey(r.name), n);
        plan.push({ n, set: out, companyRef, type });
        added.push(`${type}: ${r.name}${out.city ? ` · ${out.city}` : ''}${r.company && type === 'Individual' ? ` · works at ${r.company}` : ''}`);
      }
    } catch (e) {
      errors.push({ row: n, msg: e.message || 'Could not read this row' });
    }
  }
  if (!apply) return { rows: rows.length, added, changed, same, errors, applied: false };

  // 2. save: companies first, so individuals can link to them
  const made = new Map(); // nameKey -> new company id
  const order = [...plan.filter((p) => p.type === 'Company' || (!p.type && !p.companyRef)), ...plan.filter((p) => !(p.type === 'Company' || (!p.type && !p.companyRef)))];
  const saveErr = []; let ok = 0;
  for (const p of order) {
    try {
      const body = { ...p.set };
      if (p.companyRef) {
        const cid = made.get(p.companyRef) || (companies.find((c) => nameKey(c.name) === p.companyRef) || {})._id;
        if (!cid) throw new AppError('Its company could not be added, so it was skipped', 400);
        body.company = String(cid);
      }
      if (p.id) await svc.updateProspect(p.id, body, user.id);
      else {
        const doc = await svc.createProspect(body, user.id);
        if (doc.type === 'Company') made.set(nameKey(doc.name), doc._id);
      }
      ok += 1;
    } catch (e) { saveErr.push({ row: p.n, msg: e.message }); }
  }
  return { rows: rows.length, added, changed, same, errors: [...errors, ...saveErr].sort((a, b) => a.row - b.row), saved: ok, applied: true };
};

module.exports = { template, importProspects };
