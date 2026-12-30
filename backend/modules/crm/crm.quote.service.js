/**
 * Buvvas CRM — Quotations (requirement document, Chapter 3) and Invoices, with their masters
 * (Products, Price Lists, Quotation Templates). Reads/writes only CRM collections; Users are only read.
 * Nothing here uses the supplier app's products, quotes or invoices.
 */
const CrmProduct = require('./model/CrmProduct.model');
const CrmPriceList = require('./model/CrmPriceList.model');
const CrmQuoteTemplate = require('./model/CrmQuoteTemplate.model');
const CrmQuotation = require('./model/CrmQuotation.model');
const CrmInvoice = require('./model/CrmInvoice.model');
const CrmOpportunity = require('./model/CrmOpportunity.model');
const CrmProspect = require('./model/CrmProspect.model');
const CrmMaster = require('./model/CrmMaster.model');
const User = require('../auth/model/User.model');
const { staysPlanned, noteHtml } = require('./crm.activity');
const { AppError } = require('../../middlewares/error.middleware');
const { mine, isManager, crmRoleSet, hasCrm, canAssign, oppVisible, oppFilter, ADMIN_ROLES } = require('./crm.access');
const { generateCode } = require('./crmCode');
const { _h } = require('./crm.service');
const auto = require('./crm.automation');

const { esc, isId, by, emailOk, gstOk } = _h;
const { QUOTE_STAGES, TAX_TYPES } = CrmQuotation;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const str = (v) => String(v ?? '').trim();
const inr = (n) => `₹${r2(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const rid = (v) => String((v && v._id) || v || '');
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const dmy = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

/* ── input checks: GSTIN and email addresses (one, or a list separated by , or ;) ── */
const emailList = (v) => String(v || '').split(/[,;]/).map((x) => x.trim()).filter(Boolean);
const checkEmails = (label, v) => {
  const bad = emailList(v).find((e) => !emailOk(e));
  if (bad) throw new AppError(`${label}: "${bad}" is not a valid email address (for example name@company.com)`, 400);
};
const checkGstin = (v) => { if (!gstOk(v)) throw new AppError('GSTIN: enter a valid 15-character GSTIN, for example 36AAKCS1209L1Z4', 400); };

/* ── tax type: Local (CGST + SGST) when the customer is in the same state as the invoice branch, else Interstate (IGST) ── */
// our state = the state of the invoice branch city (City master), else CRM_COMPANY_STATE, else Telangana
const COMPANY_STATE = process.env.CRM_COMPANY_STATE || 'Telangana';
const stKey = (s) => str(s).toLowerCase().replace(/\s+/g, ' ');
const homeState = async (branch) => {
  const b = stKey(branch);
  if (b) {
    const doc = await CrmMaster.findOne({ category: 'City' }).select('map').lean();
    const m = (doc && doc.map) || {};
    const k = Object.keys(m).find((c) => stKey(c) === b);
    if (k && m[k]) return m[k];
  }
  return COMPANY_STATE;
};
// null = customer state unknown (tax type stays as chosen by hand)
// supplies to an SEZ or overseas are always Interstate (IGST), whatever the state
const ALWAYS_IGST = ['Special Economic Zone', 'Overseas'];
const taxFor = async (state, branch, treatment) => (ALWAYS_IGST.includes(treatment) ? 'Interstate' : str(state) ? (stKey(state) === stKey(await homeState(branch)) ? 'Local' : 'Interstate') : null);

/* ── quotation rules (Masters → Quotation Rules): highest line discount a sales rep may give without a manager ── */
const K_RULES = '_Quote Rules';
const getRules = async () => {
  const m = ((await CrmMaster.findOne({ category: K_RULES }).lean()) || {}).map || {};
  return { maxDisc: Number.isFinite(Number(m.maxDisc)) ? Number(m.maxDisc) : 100 }; // 100 = no approval needed until a limit is set in Masters
};
const setRules = async (body, u) => {
  const n = Number(body.maxDisc);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new AppError('Maximum discount must be between 0 and 100 %', 400);
  const cur = await getRules();
  await CrmMaster.updateOne({ category: K_RULES }, { $set: { map: { ...cur, maxDisc: r2(n) }, updatedBy: u.id } }, { upsert: true });
  return getRules();
};

/* ── managers: told about approval requests (bell notification) ── */
const managerIds = async (saOnly) => {
  const Role = require('../roles/role.model');
  const roles = saOnly ? [] : await Role.find({ permissions: { $in: ['*', 'crm:*', 'crm:all', 'crm:team'] } }).select('name').lean();
  const users = await User.find({ role: { $in: [...(saOnly ? ADMIN_ROLES : ['super-admin']), ...roles.map((r) => r.name)] }, isActive: { $ne: false } }).select('_id').lean();
  return users.map((x) => String(x._id));
};
const tellManagers = async (q, u, title, message, saOnly) => {
  for (const to of await managerIds(saOnly)) {
    if (to === String(u.id)) continue;
    await auto.notifyUser(to, { title, message }, u, { type: 'CrmQuotation', id: q._id });
  }
};

/* ───────────── masters: products, price lists, quotation templates ───────────── */

const PRODUCT_FIELDS = ['code', 'name', 'description', 'category', 'uom', 'price', 'gst', 'hsn', 'active'];
const pick = (body, fields) => Object.fromEntries(fields.filter((k) => body[k] !== undefined).map((k) => [k, body[k]]));

const listProducts = () => CrmProduct.find({}).sort({ name: 1 }).lean();
const createProduct = async (body, u) => {
  if (!str(body.name)) throw new AppError('Product name is required', 400);
  return CrmProduct.create({ ...pick(body, PRODUCT_FIELDS), createdBy: u.id });
};
const updateProduct = async (id, body) => {
  if (!isId(id)) throw new AppError('Product not found', 404);
  if (body.name !== undefined && !str(body.name)) throw new AppError('Product name is required', 400);
  const p = await CrmProduct.findByIdAndUpdate(id, { $set: pick(body, PRODUCT_FIELDS) }, { new: true, runValidators: true }).lean();
  if (!p) throw new AppError('Product not found', 404);
  return p;
};
const removeProduct = async (id) => {
  if (!isId(id)) throw new AppError('Product not found', 404);
  const used = await CrmQuotation.exists({ 'lines.product': id });
  if (used) { await CrmProduct.findByIdAndUpdate(id, { active: false }); return { id, archived: true }; } // keep it for old quotations
  await CrmProduct.findByIdAndDelete(id);
  await CrmPriceList.updateMany({}, { $pull: { items: { product: id } } });
  return { id, deleted: true };
};

const cleanItems = (items) => (Array.isArray(items) ? items : []).filter((x) => x && isId(rid(x.product))).map((x) => ({ product: rid(x.product), price: Math.max(0, num(x.price)) }));
const listPriceLists = () => CrmPriceList.find({}).populate('items.product', 'name price uom').sort({ name: 1 }).lean();
const createPriceList = async (body, u) => {
  if (!str(body.name)) throw new AppError('Price list name is required', 400);
  const p = await CrmPriceList.create({ name: str(body.name), discount: Math.min(100, Math.max(0, num(body.discount))), items: cleanItems(body.items), active: body.active !== false, createdBy: u.id });
  return CrmPriceList.findById(p._id).populate('items.product', 'name price uom').lean();
};
const updatePriceList = async (id, body) => {
  if (!isId(id)) throw new AppError('Price list not found', 404);
  const set = {};
  if (body.name !== undefined) { if (!str(body.name)) throw new AppError('Price list name is required', 400); set.name = str(body.name); }
  if (body.discount !== undefined) set.discount = Math.min(100, Math.max(0, num(body.discount)));
  if (body.items !== undefined) set.items = cleanItems(body.items);
  if (body.active !== undefined) set.active = !!body.active;
  const p = await CrmPriceList.findByIdAndUpdate(id, { $set: set }, { new: true }).populate('items.product', 'name price uom').lean();
  if (!p) throw new AppError('Price list not found', 404);
  return p;
};
const removePriceList = async (id) => {
  if (!isId(id)) throw new AppError('Price list not found', 404);
  await CrmPriceList.findByIdAndDelete(id);
  return { id };
};

const cleanTplLines = (lines) => (Array.isArray(lines) ? lines : []).map((l) => ({
  kind: ['product', 'section', 'note'].includes(l.kind) ? l.kind : 'product',
  product: l.kind === 'product' && isId(rid(l.product)) ? rid(l.product) : undefined,
  description: str(l.description), qty: Math.max(0, num(l.qty, 1)),
})).filter((l) => (l.kind === 'product' ? l.product : l.description));
const listTemplates = () => CrmQuoteTemplate.find({}).populate('lines.product', 'name price uom gst description').sort({ name: 1 }).lean();
const createTemplate = async (body, u) => {
  if (!str(body.name)) throw new AppError('Template name is required', 400);
  const t = await CrmQuoteTemplate.create({ name: str(body.name), validityDays: Math.max(0, num(body.validityDays, 30)), terms: String(body.terms || ''), lines: cleanTplLines(body.lines), createdBy: u.id });
  return CrmQuoteTemplate.findById(t._id).populate('lines.product', 'name price uom gst description').lean();
};
const updateTemplate = async (id, body) => {
  if (!isId(id)) throw new AppError('Template not found', 404);
  const set = {};
  if (body.name !== undefined) { if (!str(body.name)) throw new AppError('Template name is required', 400); set.name = str(body.name); }
  if (body.validityDays !== undefined) set.validityDays = Math.max(0, num(body.validityDays, 30));
  if (body.terms !== undefined) set.terms = String(body.terms || '');
  if (body.lines !== undefined) set.lines = cleanTplLines(body.lines);
  const t = await CrmQuoteTemplate.findByIdAndUpdate(id, { $set: set }, { new: true }).populate('lines.product', 'name price uom gst description').lean();
  if (!t) throw new AppError('Template not found', 404);
  return t;
};
const removeTemplate = async (id) => {
  if (!isId(id)) throw new AppError('Template not found', 404);
  await CrmQuoteTemplate.findByIdAndDelete(id);
  return { id };
};

/* ───────────── shared: totals, address, visibility ───────────── */

// One switch: true = a Sales Order can be billed in parts (several invoices until its balance is zero);
// false = one invoice per Sales Order for the full amount.
const MULTI_INVOICE = true;

// untaxed = qty × price − discount; GST per line. Local = CGST + SGST (half each), Interstate = IGST.
const totals = (lines) => {
  let untaxed = 0; let tax = 0;
  (lines || []).filter((l) => (l.kind || 'product') === 'product').forEach((l) => {
    const base = num(l.qty) * num(l.price) * (1 - num(l.disc) / 100);
    untaxed += base; tax += (base * num(l.gst)) / 100;
  });
  return { untaxed: r2(untaxed), tax: r2(tax), total: r2(untaxed + tax) };
};

const addrOf = (p) => (p ? [p.street, p.street2, [p.city, p.pin].filter(Boolean).join(' '), p.state, p.country].map(str).filter(Boolean).join(', ') : '');
const firstContact = (co) => (co.contacts || []).find((c) => (c.kind || 'Contact') === 'Contact' && c.name) || null;
// the billing party: an individual linked to a company is billed on the company. Everything the
// prospect master knows flows into the quotation (address, GSTIN, grade, GST treatment, salesperson, terms).
const billingOf = async (prospectId) => {
  if (!isId(rid(prospectId))) return null;
  const p = await CrmProspect.findById(rid(prospectId)).populate('company').lean();
  if (!p) return null;
  const co = p.type === 'Individual' && p.company ? p.company : p;
  const c0 = p.type === 'Individual' ? { name: p.name, email: p.email || '' } : firstContact(co);
  const attentions = c0 ? [{ name: str(c0.name), email: str(c0.email) }] : [];
  return {
    customer: co._id, customerName: co.name, address: addrOf(co) || addrOf(p), gstin: co.gstin || '', state: co.state || p.state || '', city: co.city || p.city || '',
    paymentTerms: co.paymentTerms || '', priceListName: co.priceList || '', grade: co.grade || '', gstTreatment: co.gstTreatment || '',
    contactSalesperson: co.salesperson || null, invoiceBranch: co.invoiceBranch || '',
    attentions, attention: attentions.map((a) => a.name).join(', '), attentionEmail: (attentions[0] && attentions[0].email) || co.email || '',
  };
};

// same privacy as opportunities: managers (crm:all) see everything, others their own, the ones they follow
// and the ones on opportunities they are tagged on
const scope = async (u) => {
  if (!u || u.all) return {};
  const ids = u.ids || [String(u.id)];
  const opps = await CrmOpportunity.find(oppFilter(u)).select('_id').lean();
  return { $or: [{ salesperson: { $in: ids } }, { createdBy: { $in: ids } }, { followers: u.id }, { opportunity: { $in: opps.map((o) => o._id) } }] };
};
const canSeeDoc = async (d, u) => {
  if (!u || u.all || mine(u, d.salesperson) || mine(u, d.createdBy)) return true;
  if ((d.followers || []).some((f) => rid(f) === String(u.id))) return true;
  if (!d.opportunity) return false;
  return !!(await CrmOpportunity.exists({ _id: rid(d.opportunity), ...oppFilter(u) }));
};

const oppLog = async (oppId, text, u) => {
  if (!isId(rid(oppId))) return;
  await CrmOpportunity.updateOne({ _id: rid(oppId) }, { $push: { timeline: { kind: 'sys', text, ...by(u) } } });
};

/* ── activities and followers (quotations and invoices share them) ── */

// Schedule Activity window: Schedule / Schedule & Mark as Done / Done & Schedule Next
const putActivity = (doc, data, u, activityId) => {
  if (!str(data.type)) throw new AppError('Choose the activity type', 400);
  const due = data.due ? new Date(data.due) : new Date();
  if (Number.isNaN(due.getTime())) throw new AppError('Invalid due date', 400);
  const assignedTo = isId(rid(data.assignedTo)) ? rid(data.assignedTo) : (doc.salesperson || u.id);
  const type = str(data.type);
  const summary = str(data.summary) || type;
  const note = str(data.note);
  if (activityId) { const a = doc.activities.id(activityId); if (a) a.deleteOne(); }
  if (staysPlanned(data.mode, due)) {
    doc.activities.push({ type, due, assignedTo, summary, note, createdBy: u.id });
    doc.timeline.push({ kind: 'sys', text: `Activity <b>${esc(type)}</b> scheduled for ${esc(due.toISOString().slice(0, 10))}${summary !== type ? `: ${esc(summary)}` : ''}`, ...by(u) });
  } else {
    doc.timeline.push({ kind: 'change', text: `<b>${esc(type)}</b> done${summary !== type ? `: ${esc(summary)}` : ''}${note ? `<br>${esc(note).replace(/\n/g, '<br>')}` : ''}`, ...by(u) });
  }
};
const doneActivity = (doc, activityId, u) => {
  const a = doc.activities.id(activityId);
  if (!a) throw new AppError('Activity not found', 404);
  if (a.done) return;
  a.done = true; a.doneAt = new Date();
  doc.timeline.push({ kind: 'change', text: `<b>${esc(a.type)}</b> done${a.summary && a.summary !== a.type ? `: ${esc(a.summary)}` : ''}${noteHtml(a.note)}`, ...by(u) });
};
const setFollower = async (doc, userId, add, u) => {
  if (!isId(rid(userId))) throw new AppError('Choose the person to add', 400);
  const has = (doc.followers || []).some((f) => rid(f) === rid(userId));
  if (add && !has) doc.followers.push(rid(userId));
  if (!add && has) doc.followers = doc.followers.filter((f) => rid(f) !== rid(userId));
  if (add !== has) {
    const usr = await User.findById(rid(userId)).select('name').lean();
    doc.timeline.push({ kind: 'sys', text: `${esc((usr && usr.name) || 'User')} ${add ? 'added as a follower' : 'removed from followers'}`, ...by(u) });
  }
};

/* ───────────── quotations ───────────── */

const Q_POP = [
  { path: 'salesperson', select: 'name email' }, { path: 'createdBy', select: 'name email' }, { path: 'contactSalesperson', select: 'name' },
  { path: 'opportunity', select: 'oppCode name stage salesperson followers prospect contactName email' },
  { path: 'customer', select: 'code name type contacts email phone gstin state grade gstTreatment about' },
  { path: 'priceList', select: 'name' }, { path: 'template', select: 'name' }, { path: 'parentContract', select: 'number stage' },
  { path: 'followers', select: 'name' }, { path: 'activities.assignedTo', select: 'name' },
];

// an existing line keeps its id, so the timeline can say which line changed
const cleanLines = (lines) => (Array.isArray(lines) ? lines : []).map((l) => {
  const kind = ['product', 'section', 'note'].includes(l.kind) ? l.kind : 'product';
  const _id = isId(rid(l._id)) ? rid(l._id) : undefined;
  if (kind !== 'product') return { _id, kind, description: String(l.description || '').trim(), qty: 0, price: 0, disc: 0, gst: 0 };
  return {
    _id, kind, product: isId(rid(l.product)) ? rid(l.product) : undefined, name: str(l.name), description: String(l.description || '').trim(),
    qty: Math.max(0, num(l.qty, 1)), uom: str(l.uom) || 'Unit(s)', price: Math.max(0, num(l.price)),
    disc: Math.min(100, Math.max(0, num(l.disc))), gst: Math.min(100, Math.max(0, num(l.gst, 18))),
  };
}).filter((l) => (l.kind === 'product' ? (l.product || l.name) : l.description));

const cleanAttentions = (list) => (Array.isArray(list) ? list : []).map((a) => (typeof a === 'string' ? { name: str(a), email: '' } : { name: str(a && a.name), email: str(a && a.email) })).filter((a) => a.name).slice(0, 10);

const Q_FIELDS = ['customer', 'customerName', 'address', 'gstin', 'state', 'attention', 'attentionEmail', 'attentions', 'contactSalesperson', 'grade', 'gstTreatment', 'orderDate', 'parentContract',
  'salesperson', 'template', 'priceList', 'taxType', 'invoiceBranch', 'paymentTerms', 'customerRef', 'expiry', 'terms'];
const REFS = ['customer', 'salesperson', 'template', 'priceList', 'contactSalesperson', 'parentContract'];
const cleanQ = (body) => {
  const out = pick(body, Q_FIELDS);
  REFS.forEach((k) => { if (k in out) out[k] = isId(rid(out[k])) ? rid(out[k]) : null; });
  if ('taxType' in out && !TAX_TYPES.includes(out.taxType)) out.taxType = 'Local';
  ['expiry', 'orderDate'].forEach((k) => { if (k in out) out[k] = out[k] ? new Date(out[k]) : null; });
  ['customerName', 'address', 'gstin', 'state', 'attention', 'attentionEmail', 'invoiceBranch', 'paymentTerms', 'customerRef', 'grade', 'gstTreatment'].forEach((k) => { if (k in out) out[k] = str(out[k]); });
  if ('attentions' in out) {
    out.attentions = cleanAttentions(out.attentions);
    out.attention = out.attentions.map((a) => a.name).join(', ');
    if (!('attentionEmail' in body) || !out.attentionEmail) out.attentionEmail = (out.attentions.find((a) => a.email) || {}).email || '';
  }
  if ('terms' in out) out.terms = String(out.terms || '');
  // a wrong GSTIN or email is refused (never saved, never printed, never emailed)
  if ('gstin' in out) { out.gstin = out.gstin.toUpperCase(); checkGstin(out.gstin); }
  if ('attentionEmail' in out) checkEmails('Attention Email', out.attentionEmail);
  (out.attentions || []).forEach((a) => checkEmails(`Attention ${a.name} · email`, a.email));
  return out;
};

/* ── timeline: every change to a quotation is written down (customer, price, discount, tax type …) ── */
const Q_LABELS = {
  customerName: 'Customer', address: 'Address', gstin: 'GSTIN', state: 'Place of Supply', attention: 'Attention', attentionEmail: 'Attention Email',
  grade: 'Grade of customer', gstTreatment: 'GST Treatment', orderDate: 'Order Date', salesperson: 'Salesperson', contactSalesperson: 'Contact Sales Person',
  template: 'Quotation Template', priceList: 'Pricelist', taxType: 'Tax Type', invoiceBranch: 'Invoice Branch', paymentTerms: 'Payment Terms',
  customerRef: 'Customer Reference', expiry: 'Valid Until', terms: 'Terms and conditions', parentContract: 'Parent Contract',
};
const DATE_F = ['orderDate', 'expiry'];
const snap = (q) => Object.fromEntries(Object.keys(Q_LABELS).map((k) => [k, DATE_F.includes(k) ? day(q[k]) : ['salesperson', 'contactSalesperson', 'template', 'priceList', 'parentContract'].includes(k) ? rid(q[k]) : str(q[k])]));
const refLabel = async (k, v) => {
  if (!v) return 'None';
  if (k === 'salesperson' || k === 'contactSalesperson') { const x = await User.findById(v).select('name').lean(); return x ? x.name : 'None'; }
  if (k === 'template') { const x = await CrmQuoteTemplate.findById(v).select('name').lean(); return x ? x.name : 'None'; }
  if (k === 'priceList') { const x = await CrmPriceList.findById(v).select('name').lean(); return x ? x.name : 'None'; }
  if (k === 'parentContract') { const x = await CrmQuotation.findById(v).select('number').lean(); return x ? x.number : 'None'; }
  return v;
};
const shown = (k, v) => (DATE_F.includes(k) ? (v ? dmy(v) : 'None') : (v || 'None'));
const lineName = (l) => (l.kind === 'product' ? (l.name || 'product') : l.kind === 'section' ? `section "${l.description}"` : 'note');
const lineSig = (l) => `${l.qty} × ${inr(l.price)}${num(l.disc) ? ` · ${num(l.disc)}% off` : ''} · GST ${num(l.gst)}%`;
// [{ key, text }] — key is the field changed ('lines' for any order line)
const diffQuote = async (before, beforeLines, q) => {
  const out = [];
  const after = snap(q);
  for (const k of Object.keys(Q_LABELS)) {
    if (before[k] === after[k]) continue;
    if (k === 'terms') { out.push({ key: k, text: '<b>Terms and conditions</b> changed' }); continue; }
    const isRef = ['salesperson', 'contactSalesperson', 'template', 'priceList', 'parentContract'].includes(k);
    const a = isRef ? await refLabel(k, before[k]) : shown(k, before[k]);
    const b = isRef ? await refLabel(k, after[k]) : shown(k, after[k]);
    out.push({ key: k, text: `<b>${Q_LABELS[k]}</b>: ${esc(a)} → <b>${esc(b)}</b>` });
  }
  const old = new Map(beforeLines.map((l) => [rid(l._id), l]));
  const seen = new Set();
  (q.lines || []).forEach((l) => {
    const o = old.get(rid(l._id));
    if (!o) { out.push({ key: 'lines', text: `Line added: <b>${esc(lineName(l))}</b>${l.kind === 'product' ? ` · ${esc(lineSig(l))}` : ''}` }); return; }
    seen.add(rid(l._id));
    if (l.kind !== 'product') { if (str(o.description) !== str(l.description)) out.push({ key: 'lines', text: `${l.kind === 'section' ? 'Section' : 'Note'} changed: ${esc(o.description || '—')} → <b>${esc(l.description || '—')}</b>` }); return; }
    const ch = [];
    if (rid(o.product) !== rid(l.product) || str(o.name) !== str(l.name)) ch.push(`product ${esc(o.name || '—')} → <b>${esc(l.name || '—')}</b>`);
    if (num(o.qty) !== num(l.qty)) ch.push(`quantity ${num(o.qty)} → <b>${num(l.qty)}</b>`);
    if (num(o.price) !== num(l.price)) ch.push(`unit price ${esc(inr(o.price))} → <b>${esc(inr(l.price))}</b>`);
    if (num(o.disc) !== num(l.disc)) ch.push(`discount ${num(o.disc)}% → <b>${num(l.disc)}%</b>`);
    if (num(o.gst) !== num(l.gst)) ch.push(`GST ${num(o.gst)}% → <b>${num(l.gst)}%</b>`);
    if (str(o.uom) !== str(l.uom)) ch.push(`unit ${esc(o.uom)} → <b>${esc(l.uom)}</b>`);
    if (str(o.description) !== str(l.description)) ch.push('description changed');
    if (ch.length) out.push({ key: 'lines', text: `<b>${esc(l.name || 'Line')}</b>: ${ch.join(' · ')}` });
  });
  beforeLines.filter((l) => !seen.has(rid(l._id))).forEach((l) => out.push({ key: 'lines', text: `Line removed: <b>${esc(lineName(l))}</b>${l.kind === 'product' ? ` (${esc(lineSig(l))})` : ''}` }));
  return out;
};

/* ── discount above the limit: a sales rep needs a manager's approval before sending or confirming ── */
const topDisc = (lines) => (lines || []).filter((l) => (l.kind || 'product') === 'product').reduce((m, l) => Math.max(m, num(l.disc)), 0);
// returns true when a new approval request was raised (the caller tells the managers after saving)
const checkDiscount = async (q, u) => {
  const { maxDisc: limit } = await getRules();
  const top = topDisc(q.lines);
  const ap = q.approval || {};
  const pendingDisc = ap.kind === 'discount' && ap.status === 'Pending';
  if (top <= limit + 1e-9) {
    if (pendingDisc) { q.approval = {}; q.timeline.push({ kind: 'sys', text: `Discounts are back within the ${limit}% limit · approval request withdrawn`, ...by(u) }); }
    return false;
  }
  if (top <= num(q.approvedDisc) + 1e-9) return false; // a manager already approved this much
  if (isManager(u)) {
    q.approvedDisc = top;
    q.approval = { kind: 'discount', status: 'Approved', maxDisc: top, limit, by: u.id, byName: u.name || '', at: new Date(), decidedBy: u.id, decidedByName: u.name || '', decidedAt: new Date(), note: 'Given by a manager' };
    q.timeline.push({ kind: 'sys', text: `Discount of <b>${top}%</b> (above the ${limit}% limit) given by manager <b>${esc(u.name || '')}</b> · approved`, ...by(u) });
    return false;
  }
  if (pendingDisc && num(ap.maxDisc) === top) return false; // already asked for exactly this
  q.approval = { kind: 'discount', status: 'Pending', maxDisc: top, limit, by: u.id, byName: u.name || '', at: new Date() };
  q.timeline.push({ kind: 'sys', text: `Discount of <b>${top}%</b> is above the ${limit}% limit · <b>manager approval requested</b>. The quotation cannot be sent or confirmed until a manager approves`, ...by(u) });
  return true;
};
// why the quotation may not go to the customer / be confirmed yet ('' = fine)
const blockedBy = async (q) => {
  const { maxDisc: limit } = await getRules();
  const top = topDisc(q.lines);
  if (top > limit + 1e-9 && top > num(q.approvedDisc) + 1e-9) {
    const ap = q.approval || {};
    if (ap.kind === 'discount' && ap.status === 'Rejected') return `The manager rejected the ${num(ap.maxDisc)}% discount${ap.note ? ` (${ap.note})` : ''}. Bring the discount down to ${Math.max(limit, num(q.approvedDisc))}% or less, or change the discount to ask again.`;
    return `A ${top}% discount is above the ${limit}% limit and is waiting for a manager's approval.`;
  }
  return '';
};
const expired = (q) => !!q.expiry && day(q.expiry) < day(new Date());

/* ── opportunity follows its Sales Order: confirmed = Won (100%); order cancelled = back to the earlier stage ── */
const winOpp = async (q, u) => {
  if (!isId(rid(q.opportunity))) return;
  const o = await CrmOpportunity.findById(rid(q.opportunity));
  if (!o || o.stage === 'Won') return;
  const from = o.stage;
  o.prevStage = from === 'Lost' ? (o.prevStage || 'Negotiation') : from;
  o.stage = 'Won'; o.lost = false; o.wonLostDate = new Date(); o.wonByQuote = q._id;
  if (!o.expectedRevenue) o.expectedRevenue = Math.round(q.untaxed || 0);
  o.timeline.push({ kind: 'change', text: `Stage changed from <b>${esc(from)}</b> to <b>Won</b> · Sales Order <b>${esc(q.number)}</b> confirmed (${esc(inr(q.total))})`, ...by(u) });
  await o.save();
};
const unwinOpp = async (q, u) => {
  if (!isId(rid(q.opportunity))) return;
  const o = await CrmOpportunity.findById(rid(q.opportunity));
  if (!o || o.stage !== 'Won' || rid(o.wonByQuote) !== String(q._id)) return; // won by hand or by another order: leave it
  const other = await CrmQuotation.findOne({ opportunity: o._id, stage: 'Sales Order', _id: { $ne: q._id } }).select('_id').lean();
  if (other) { o.wonByQuote = other._id; await o.save(); return; }
  const to = o.prevStage && o.prevStage !== 'Won' ? o.prevStage : 'Negotiation';
  o.stage = to; o.wonLostDate = undefined; o.wonByQuote = undefined;
  o.timeline.push({ kind: 'change', text: `Stage changed from <b>Won</b> to <b>${esc(to)}</b> · Sales Order <b>${esc(q.number)}</b> is no longer confirmed`, ...by(u) });
  await o.save();
};

const ACT_SEL = 'type due summary done assignedTo';
const pendingActs = (acts) => (acts || []).filter((a) => !a.done).sort((a, b) => new Date(a.due) - new Date(b.due));

const listQuotes = async (u, query = {}) => {
  const match = { ...(await scope(u)) };
  if (isId(query.opp)) match.opportunity = query.opp;
  const rows = await CrmQuotation.find(match).select('-timeline -terms -lines')
    .populate([{ path: 'salesperson', select: 'name' }, { path: 'opportunity', select: 'oppCode name' }, { path: 'activities.assignedTo', select: 'name' }])
    .sort({ createdAt: -1 }).limit(5000).lean();
  const inv = await CrmInvoice.find({ quotation: { $in: rows.map((q) => q._id) }, status: { $ne: 'Cancelled' } }).select('quotation number status total paymentStatus').lean();
  return rows.map((q) => ({ ...q, activities: pendingActs(q.activities), invoices: inv.filter((i) => String(i.quotation) === String(q._id)) }));
};

// a confirmed Sales Order is cancelled / reopened only by the super admin or a CRM admin; everyone else sends a cancellation request
const canCancelQ = (u) => !!u && !!u.sa;
const findQ = async (id, u) => {
  const q = isId(id) ? await CrmQuotation.findById(id) : null;
  if (!q) throw new AppError('Quotation not found', 404);
  if (!(await canSeeDoc(q, u))) throw new AppError('This quotation belongs to another salesperson. Ask your manager for access.', 403);
  return q;
};
// what is already billed on a Sales Order (non-cancelled invoices), optionally leaving one invoice out
const invoicedOn = async (quoteId, exceptId) => {
  const m = { quotation: quoteId, status: { $ne: 'Cancelled' } };
  if (exceptId) m._id = { $ne: exceptId };
  const l = await CrmInvoice.find(m).select('total').lean();
  return r2(l.reduce((a, i) => a + (i.total || 0), 0));
};
const getQuote = async (id, u) => {
  await findQ(id, u);
  const q = await CrmQuotation.findById(id).populate(Q_POP).lean();
  const invoices = await CrmInvoice.find({ quotation: id }).select('number status paymentStatus total amountPaid invoiceDate share').sort({ createdAt: 1 }).lean();
  const invoiced = r2(invoices.filter((i) => i.status !== 'Cancelled').reduce((a, i) => a + (i.total || 0), 0));
  return {
    ...q, invoices, invoiced, balance: r2(Math.max(0, (q.total || 0) - invoiced)), multiInvoice: MULTI_INVOICE,
    rules: await getRules(), canApprove: isManager(u), canCancel: canCancelQ(u), homeState: await homeState(q.invoiceBranch), companyState: COMPANY_STATE, expired: expired(q),
  };
};

// what a new quotation starts with. From an opportunity: the opportunity and its prospect flow in.
// From the Quotations page (no opportunity): blank, the user picks the customer.
// a salesperson's quotation: the opportunity's salesperson, else themselves. null for those who may choose.
const ownSp = (u, o) => (canAssign(u) ? null : String((o && o.salesperson) || u.id));
const quoteDefaults = async (oppId, u) => {
  // managers and admins must choose the salesperson on every new quotation; a salesperson cannot choose, so it is filled in (see ownSp)
  const out = { stage: 'Draft', taxType: 'Local', lines: [], salesperson: ownSp(u), orderDate: new Date(), attentions: [], rules: await getRules(), canApprove: isManager(u), companyState: COMPANY_STATE };
  if (!isId(oppId)) return out;
  const o = await CrmOpportunity.findById(oppId).lean();
  if (!o) throw new AppError('Opportunity not found', 404);
  if (!oppVisible(o, u)) throw new AppError('This lead belongs to another salesperson. Ask your manager for access.', 403);
  const b = (await billingOf(o.prospect)) || {};
  const pl = b.priceListName ? await CrmPriceList.findOne({ name: b.priceListName }).select('_id').lean() : null;
  let attentions = b.attentions || [];
  if (o.contactName) attentions = [{ name: o.contactName, email: o.email || '' }, ...attentions.filter((a) => a.name !== o.contactName)].slice(0, 1);
  const invoiceBranch = o.invoiceBranch || b.invoiceBranch || o.salesTeam || '';
  const state = b.state || o.state || '';
  return {
    ...out, opportunity: o._id, oppName: o.name, oppCode: o.oppCode,
    customer: b.customer || null, customerName: b.customerName || o.name, address: b.address || [o.street, o.city, o.state].filter(Boolean).join(', '),
    gstin: b.gstin || '', state, attentions, attention: attentions.map((a) => a.name).join(', '), attentionEmail: (attentions[0] && attentions[0].email) || b.attentionEmail || '',
    grade: b.grade || '', gstTreatment: b.gstTreatment || '', contactSalesperson: b.contactSalesperson || null,
    salesperson: ownSp(u, o), invoiceBranch, paymentTerms: b.paymentTerms || '', priceList: pl ? pl._id : null,
    taxType: (await taxFor(state, invoiceBranch, b.gstTreatment)) || 'Local', homeState: await homeState(invoiceBranch),
  };
};

const fromBilling = (b) => ({ customerName: b.customerName, address: b.address, gstin: b.gstin, state: b.state, grade: b.grade, gstTreatment: b.gstTreatment, contactSalesperson: b.contactSalesperson, attentions: b.attentions, attention: b.attention, attentionEmail: b.attentionEmail });

// A quotation always has a salesperson: an active user with CRM access who is in the Salesperson list
// (Masters → Salesperson; nobody ticked = everyone with CRM access). `keep` = the one already on the quotation.
const spEligible = async (id) => {
  if (!isId(rid(id))) return false;
  const usr = await User.findOne({ _id: rid(id), isActive: { $ne: false } }).select('role').lean();
  if (!usr || !hasCrm(usr, await crmRoleSet())) return false;
  const pl = await CrmMaster.findOne({ category: 'People Lists' }).select('map').lean();
  const list = ((pl && pl.map) || {}).salesperson || [];
  return !list.length || list.map(String).includes(String(rid(id)));
};
const needSalesperson = async (id, keep) => {
  if (!id || !isId(rid(id))) throw new AppError('Salesperson is required. A quotation cannot be created or saved without a salesperson.', 400);
  if (keep && String(rid(keep)) === String(rid(id))) return;
  if (!(await spEligible(id))) throw new AppError('Choose a salesperson from the Salesperson list (Masters → Salesperson)', 400);
};

const createQuote = async (body, u) => {
  const data = cleanQ(body);
  const oppId = isId(rid(body.opportunity)) ? rid(body.opportunity) : null;
  if (!canAssign(u)) data.salesperson = ownSp(u);
  if (oppId) {
    const d = await quoteDefaults(oppId, u); // also checks the user may see the opportunity
    if (!canAssign(u)) data.salesperson = d.salesperson;
    // everything flows in from the opportunity except the salesperson, which must be chosen on the quotation itself
    Object.entries(d).forEach(([k, v]) => { if (k !== 'salesperson' && Q_FIELDS.includes(k) && (data[k] === undefined || data[k] === '' || data[k] === null)) data[k] = v; });
    // the customer of a quotation raised from an opportunity is the opportunity's customer, never another one
    if (d.customer) { Object.assign(data, { customer: d.customer, customerName: d.customerName }); }
  }
  if (!data.customerName && !data.customer) throw new AppError('Choose the customer', 400);
  if (data.customer && !data.customerName) { const b = await billingOf(data.customer); if (b) Object.entries(fromBilling(b)).forEach(([k, v]) => { if (data[k] === undefined || data[k] === '' || data[k] === null) data[k] = v; }); }
  if (data.gstin) checkGstin(data.gstin);
  await needSalesperson(data.salesperson, canAssign(u) ? undefined : data.salesperson);
  if (data.parentContract) await findQ(data.parentContract, u);
  const lines = cleanLines(body.lines).map(({ _id, ...l }) => l);
  let terms = data.terms;
  if (data.template && !terms) { const t = await CrmQuoteTemplate.findById(data.template).lean(); if (t) { terms = t.terms; if (!data.expiry && t.validityDays) data.expiry = new Date(Date.now() + t.validityDays * 864e5); } }
  // tax type follows the customer's state: another state than the invoice branch = Interstate
  const tx = await taxFor(data.state, data.invoiceBranch, data.gstTreatment);
  if (tx) data.taxType = tx;
  const number = await generateCode(CrmQuotation, 'SO', 'number', 'yyyyMM');
  const q = new CrmQuotation({
    ...data, orderDate: data.orderDate || new Date(), terms: terms || '', number, opportunity: oppId || undefined, stage: 'Draft', lines, ...totals(lines), createdBy: u.id,
    timeline: [{ kind: 'sys', text: `Quotation <b>${esc(number)}</b> created${oppId ? ' from the opportunity' : ''} · ${esc(data.taxType || 'Local')} tax${tx ? ` (customer in ${esc(data.state)})` : ''}`, ...by(u) }],
  });
  if (data.parentContract) {
    const pc = await CrmQuotation.findById(data.parentContract).select('number').lean();
    if (pc) q.timeline.push({ kind: 'sys', text: `Built from earlier quotation <b>${esc(pc.number)}</b> (Parent Contract)`, ...by(u) });
  }
  const asked = await checkDiscount(q, u);
  await q.save();
  if (asked) await tellManagers(q, u, `Discount approval: ${q.number}`, `${u.name || 'A sales rep'} asked to give ${q.approval.maxDisc}% discount on ${q.number} · "${q.customerName}" (limit ${q.approval.limit}%).`);
  if (oppId) await oppLog(oppId, `Quotation <b>${esc(number)}</b> created · ${esc(inr(q.total))}`, u);
  return getQuote(q._id, u);
};

const LOCKED = ['Sales Order', 'Cancelled'];
// once sent, only these can still change without a revision (who it is for, their reference, and extending the validity)
const SENT_OK = ['attention', 'attentionEmail', 'customerRef', 'expiry'];
const updateQuote = async (id, body, u) => {
  const q = await findQ(id, u);
  if (LOCKED.includes(q.stage)) throw new AppError(q.stage === 'Cancelled' ? 'This quotation is cancelled. Set it back to draft to change it.' : 'This is a Sales Order and is locked. Cancel it first to change it.', 400);
  const data = cleanQ(body);
  // a salesperson may only put their own name on an old quotation that has none
  if (!canAssign(u) && 'salesperson' in data && rid(data.salesperson) !== rid(q.salesperson) && (rid(q.salesperson) || rid(data.salesperson) !== String(u.id))) throw new AppError('Only a sales manager or admin can change the salesperson', 403);
  if ('salesperson' in data) await needSalesperson(data.salesperson, q.salesperson);
  // the customer is fixed once the quotation is saved (the printed customer must match the opportunity it came from).
  // Only a draft that has no customer from the prospect master yet may be linked to one.
  const custTo = 'customer' in data ? rid(data.customer) : rid(q.customer);
  if (rid(q.customer) && custTo !== rid(q.customer)) throw new AppError('The customer cannot be changed on a saved quotation. Create a new quotation for the other customer.', 400);
  if (!rid(q.customer) && 'customer' in data && data.customer && q.stage !== 'Draft') throw new AppError('The customer cannot be changed after the quotation leaves Draft.', 400);
  if ('customerName' in data && data.customerName !== q.customerName && !(data.customer && !rid(q.customer))) throw new AppError('The customer name cannot be changed on a saved quotation. Fix it in the Prospect master, then create a new quotation.', 400);
  delete data.customerName;
  if (data.customer && !rid(q.customer)) {
    const b = await billingOf(data.customer);
    if (b) {
      const f = fromBilling(b);
      if (body.attentions !== undefined) { delete f.attentions; delete f.attention; delete f.attentionEmail; }
      Object.assign(data, f);
      if (!q.paymentTerms && b.paymentTerms && body.paymentTerms === undefined) data.paymentTerms = b.paymentTerms;
    }
  }
  if (data.parentContract) {
    if (data.parentContract === String(q._id)) throw new AppError('A quotation cannot be its own parent contract', 400);
    if (data.parentContract !== rid(q.parentContract)) await findQ(data.parentContract, u); // may the user see it
  }
  if (data.template && data.template !== rid(q.template) && body.terms === undefined) {
    const t = await CrmQuoteTemplate.findById(data.template).lean();
    if (t) { data.terms = t.terms; if (t.validityDays) data.expiry = new Date(Date.now() + t.validityDays * 864e5); }
  }
  const before = snap(q);
  const beforeLines = q.lines.map((l) => l.toObject());
  const wasTotal = q.total;
  Object.assign(q, data);
  if (body.lines !== undefined) { q.lines = cleanLines(body.lines); }
  Object.assign(q, totals(q.lines));
  // tax type follows the place of supply; picking the other one by hand is refused
  // (a quotation already sent keeps the tax type the customer has seen)
  const tx = q.stage === 'Quotation Sent' ? null : await taxFor(q.state, q.invoiceBranch, q.gstTreatment);
  if (tx) {
    if (Object.keys(body).length === 1 && body.taxType && body.taxType !== tx) throw new AppError(ALWAYS_IGST.includes(q.gstTreatment) ? `Tax type must be ${tx}: GST treatment is ${q.gstTreatment}.` : `Tax type must be ${tx}: the customer is in ${q.state} and the invoice branch is in ${await homeState(q.invoiceBranch)}.`, 400);
    q.taxType = tx;
  }
  const changes = await diffQuote(before, beforeLines, q);
  if (!changes.length) { await q.save(); return getQuote(id, u); }
  // a sent quotation is never changed silently: price, discount, tax and lines need a revision first
  if (q.stage === 'Quotation Sent' && changes.some((c) => !SENT_OK.includes(c.key))) {
    throw new AppError('This quotation was already sent to the customer. Click "Revise" to change prices, discounts, taxes or lines; the sent version is kept in the revision history.', 400);
  }
  changes.forEach((c) => q.timeline.push({ kind: 'change', text: c.text, ...by(u) }));
  if (r2(wasTotal) !== r2(q.total)) q.timeline.push({ kind: 'change', text: `<b>Total</b>: ${esc(inr(wasTotal))} → <b>${esc(inr(q.total))}</b>`, ...by(u) });
  const asked = await checkDiscount(q, u);
  await q.save();
  if (asked) await tellManagers(q, u, `Discount approval: ${q.number}`, `${u.name || 'A sales rep'} asked to give ${q.approval.maxDisc}% discount on ${q.number} · "${q.customerName}" (limit ${q.approval.limit}%).`);
  return getQuote(id, u);
};

// Revise a sent quotation: the sent version is kept (revision history) and the quotation goes back to Quotation for changes
const reviseQuote = async (id, u, toStage = 'Quotation') => {
  const q = await findQ(id, u);
  if (q.stage !== 'Quotation Sent') throw new AppError('Only a sent quotation is revised. Before sending, just change it.', 400);
  const prev = q.revision || 0;
  q.revisions.push({ rev: prev, at: new Date(), by: u.id, byName: u.name || '', sentAt: q.sentAt, taxType: q.taxType, untaxed: q.untaxed, tax: q.tax, total: q.total, lines: q.lines.map((l) => { const o = l.toObject(); delete o._id; return o; }) });
  q.revision = prev + 1;
  q.stage = toStage === 'Draft' ? 'Draft' : 'Quotation';
  q.timeline.push({ kind: 'change', text: `<b>Revision R${q.revision}</b> started · Stage: Quotation Sent → <b>${esc(q.stage)}</b><br>The version sent to the customer (${prev ? `R${prev}` : 'original'}, total ${esc(inr(q.total))}) is kept in the revision history. Send the quotation again after the changes.`, ...by(u) });
  await q.save();
  await oppLog(q.opportunity, `Quotation <b>${esc(q.number)}</b> revised (R${q.revision})`, u);
  return getQuote(id, u);
};

// Draft > Quotation > Quotation Sent > Sales Order (the stage bar). Moving to Sales Order needs a remark
// (for example "Customer accepted on mail") — the customer's acceptance, recorded by the salesperson.
const setStage = async (id, stage, u, remark) => {
  const q = await findQ(id, u);
  if (!QUOTE_STAGES.includes(stage) || stage === 'Cancelled') throw new AppError('Unknown stage', 400);
  if (q.stage === stage) return getQuote(id, u);
  if (q.stage === 'Cancelled') throw new AppError('This quotation is cancelled. Set it back to draft first.', 400);
  if (q.stage === 'Quotation Sent' && ['Draft', 'Quotation'].includes(stage)) return reviseQuote(id, u, stage);
  if (q.stage === 'Sales Order') {
    if (!canCancelQ(u)) throw new AppError('Only the super admin or a CRM admin can reopen a confirmed Sales Order. Send a cancellation request instead.', 403);
    const inv = await CrmInvoice.exists({ quotation: q._id, status: { $ne: 'Cancelled' } });
    if (inv) throw new AppError('This Sales Order has an invoice. Cancel the invoice first.', 400);
  }
  const rem = str(remark);
  if (stage === 'Quotation Sent' || stage === 'Sales Order') {
    const why = await blockedBy(q);
    if (why) throw new AppError(why, 400);
  }
  if (stage === 'Sales Order') {
    if (!rem) throw new AppError('Write the remark: how the customer accepted the quotation', 400);
    if (!q.lines.some((l) => (l.kind || 'product') === 'product')) throw new AppError('Add at least one product before confirming the Sales Order', 400);
    if (expired(q)) throw new AppError(`This quotation expired on ${dmy(q.expiry)}. Check the prices with the customer, extend "Valid Until" (Other Info tab), then confirm.`, 400);
    q.confirmedAt = new Date();
    q.confirmRemark = rem;
  }
  // the tax type shown on the screen is the one that goes to the customer
  if ((stage === 'Quotation Sent' || stage === 'Sales Order') && ['Draft', 'Quotation'].includes(q.stage)) q.taxType = (await taxFor(q.state, q.invoiceBranch, q.gstTreatment)) || q.taxType;
  if (stage === 'Quotation Sent' && !q.sentAt) q.sentAt = new Date();
  const from = q.stage;
  q.stage = stage;
  q.timeline.push({ kind: 'change', text: `Stage: ${esc(from)} → <b>${esc(stage)}</b>${stage === 'Sales Order' ? `<br>Remark: ${esc(rem)}` : ''}`, ...by(u) });
  await q.save();
  if (stage === 'Sales Order') {
    await oppLog(q.opportunity, `Quotation <b>${esc(q.number)}</b> confirmed as a <b>Sales Order</b> · ${esc(inr(q.total))}<br>Remark: ${esc(rem)}`, u);
    await winOpp(q, u);
  }
  if (from === 'Sales Order') await unwinOpp(q, u);
  return getQuote(id, u);
};

// Cancel. A confirmed Sales Order is cancelled only by the super admin or a CRM admin; a salesperson's cancel becomes a request with a reason.
const doCancel = async (q, u, note) => {
  const inv = await CrmInvoice.exists({ quotation: q._id, status: { $ne: 'Cancelled' } });
  if (inv) throw new AppError('This Sales Order has an invoice. Cancel the invoice first.', 400);
  const from = q.stage;
  q.stage = 'Cancelled';
  if (q.approval && q.approval.kind === 'cancel') q.approval = {}; // an old cancellation request is no longer needed
  q.timeline.push({ kind: 'change', text: `Stage: ${esc(from)} → <b>Cancelled</b>${note ? `<br>${esc(note)}` : ''}`, ...by(u) });
  await q.save();
  await oppLog(q.opportunity, `Quotation <b>${esc(q.number)}</b> cancelled`, u);
  if (from === 'Sales Order') await unwinOpp(q, u);
};
const cancelQuote = async (id, u, body = {}) => {
  const q = await findQ(id, u);
  if (q.stage === 'Cancelled') return getQuote(id, u);
  const reason = str(body.reason).slice(0, 500);
  if (q.stage === 'Sales Order') {
    if (!reason) throw new AppError('Write why the confirmed order is cancelled', 400);
    if (!canCancelQ(u)) {
      if (q.approval && q.approval.kind === 'cancel' && q.approval.status === 'Pending') throw new AppError('Cancellation is already requested. The super admin or a CRM admin has to approve it.', 400);
      if (await CrmInvoice.exists({ quotation: q._id, status: { $ne: 'Cancelled' } })) throw new AppError('This Sales Order has an invoice. Cancel the invoice first.', 400);
      q.approval = { kind: 'cancel', status: 'Pending', reason, by: u.id, byName: u.name || '', at: new Date() };
      q.timeline.push({ kind: 'sys', text: `<b>Cancellation requested</b> · waiting for the super admin or a CRM admin<br>Reason: ${esc(reason)}`, ...by(u) });
      await q.save();
      await tellManagers(q, u, `Cancellation request: ${q.number}`, `${u.name || 'A salesperson'} asked to cancel Sales Order ${q.number} · "${q.customerName}": ${reason}`, true);
      return getQuote(id, u);
    }
  }
  await doCancel(q, u, q.stage === 'Sales Order' ? `Sales Order cancelled by ${u.name || 'the salesperson'} · ${reason}` : reason);
  return getQuote(id, u);
};

// Manager: approve or reject the pending request (discount above the limit, or cancelling a Sales Order)
const decideApproval = async (id, { approve, note }, u) => {
  if (!isManager(u) && !u.sa) throw new AppError('Approving or rejecting needs a manager (all-records or team access)', 403);
  const q = await findQ(id, u);
  const ap = q.approval || {};
  if (ap.status !== 'Pending') throw new AppError('Nothing is waiting for approval on this quotation', 400);
  if (ap.kind === 'cancel' && !canCancelQ(u)) throw new AppError('Only the super admin or a CRM admin can approve or reject a cancellation', 403);
  const n = str(note).slice(0, 500);
  const why = ap.reason || '';
  const what = ap.kind === 'cancel' ? 'cancellation of the Sales Order' : `${num(ap.maxDisc)}% discount`;
  q.approval.status = approve ? 'Approved' : 'Rejected';
  q.approval.decidedBy = u.id; q.approval.decidedByName = u.name || ''; q.approval.decidedAt = new Date(); q.approval.note = n;
  q.timeline.push({ kind: 'change', text: `${ap.kind === 'cancel' ? 'Admin' : 'Manager'} <b>${esc(u.name || '')}</b> <b>${approve ? 'approved' : 'rejected'}</b> the ${esc(what)}${n ? `<br>${esc(n)}` : ''}`, ...by(u) });
  if (approve && ap.kind === 'discount') q.approvedDisc = Math.max(num(q.approvedDisc), num(ap.maxDisc));
  if (approve && ap.kind === 'cancel') await doCancel(q, u, `Cancelled after approval · ${why}`);
  else await q.save();
  if (ap.by && String(ap.by) !== String(u.id)) {
    await auto.notifyUser(ap.by, { title: `${approve ? 'Approved' : 'Rejected'}: ${q.number}`, message: `${u.name || 'Your manager'} ${approve ? 'approved' : 'rejected'} the ${what} on ${q.number} · "${q.customerName}"${n ? `: ${n}` : ''}` }, u, { type: 'CrmQuotation', id: q._id });
  }
  return getQuote(id, u);
};

const draftQuote = async (id, u) => {
  const q = await findQ(id, u);
  if (q.stage !== 'Cancelled') throw new AppError('Only a cancelled quotation can be set back to draft', 400);
  q.stage = 'Draft';
  if (q.approval && q.approval.kind === 'cancel') q.approval = {};
  q.timeline.push({ kind: 'change', text: 'Stage: Cancelled → <b>Draft</b>', ...by(u) });
  await q.save();
  return getQuote(id, u);
};

// Send by Email / Send PRO-FORMA Invoice: saved on the timeline (email sending is not connected yet).
// Refused (never shown as "sent") for a wrong email address, an expired quotation or a discount still waiting for approval.
const sendQuote = async (id, body, u) => {
  const q = await findQ(id, u);
  if (q.stage === 'Cancelled') throw new AppError('This quotation is cancelled', 400);
  const to = str(body.to);
  if (!to) throw new AppError('Enter the email address', 400);
  checkEmails('To', to);
  checkEmails('Cc', body.cc);
  const pro = !!body.proforma;
  if (q.stage !== 'Sales Order') {
    if (expired(q)) throw new AppError(`This quotation expired on ${dmy(q.expiry)}. Extend "Valid Until" (Other Info tab) before sending it.`, 400);
    const why = await blockedBy(q);
    if (why) throw new AppError(why, 400);
  }
  const subject = str(body.subject) || `${pro ? 'Pro-forma invoice' : 'Quotation'} ${q.number}`;
  q.timeline.push({ kind: 'mail', text: `${pro ? 'Pro-forma invoice' : 'Quotation'}${q.revision ? ` (R${q.revision})` : ''} emailed to <b>${esc(to)}</b>${body.cc ? ` · Cc ${esc(body.cc)}` : ''}<br><b>${esc(subject)}</b>${body.message ? `<br>${esc(body.message).replace(/\n/g, '<br>')}` : ''}`, ...by(u) });
  if (!pro && ['Draft', 'Quotation'].includes(q.stage)) {
    q.timeline.push({ kind: 'change', text: `Stage: ${esc(q.stage)} → <b>Quotation Sent</b>`, ...by(u) });
    q.taxType = (await taxFor(q.state, q.invoiceBranch, q.gstTreatment)) || q.taxType;
    q.stage = 'Quotation Sent'; q.sentAt = new Date();
  }
  await q.save();
  await oppLog(q.opportunity, `${pro ? 'Pro-forma invoice' : 'Quotation'} <b>${esc(q.number)}</b> emailed to ${esc(to)}`, u);
  return getQuote(id, u);
};
const quoteNote = async (id, body, u) => {
  const q = await findQ(id, u);
  const t = str(body.text);
  if (!t) throw new AppError('Write the note first', 400);
  q.timeline.push({ kind: 'note', text: esc(t).replace(/\n/g, '<br>'), ...by(u) });
  await q.save();
  return getQuote(id, u);
};
const quoteActivity = async (id, body, u, aid) => { const q = await findQ(id, u); putActivity(q, body, u, aid); await q.save(); return getQuote(id, u); };
const quoteActivityDone = async (id, aid, u) => { const q = await findQ(id, u); doneActivity(q, aid, u); await q.save(); return getQuote(id, u); };
const quoteFollower = async (id, userId, add, u) => { const q = await findQ(id, u); await setFollower(q, userId, add, u); await q.save(); return getQuote(id, u); };

/* ───────────── invoices (only from a Sales Order) ───────────── */

const I_POP = [
  { path: 'salesperson', select: 'name email' }, { path: 'createdBy', select: 'name email' },
  { path: 'opportunity', select: 'oppCode name' }, { path: 'quotation', select: 'number stage total' },
  { path: 'followers', select: 'name' }, { path: 'activities.assignedTo', select: 'name' },
];
const termDays = (t) => { const m = /(\d+)/.exec(String(t || '')); return m ? Number(m[1]) : 0; };
// old records stored "Paid" as a status; today it is status Posted + payment Paid
const norm = (i) => (i && i.status === 'Paid' ? { ...i, status: 'Posted', paymentStatus: 'Paid', amountPaid: i.amountPaid || i.total } : i);

// Create Invoice on a Sales Order. mode: 'balance' (what is left to bill), 'percent' (value = % of the order)
// or 'fixed' (value = amount incl. tax). Every line is billed in the same share, so GST stays per line.
const createInvoice = async (quoteId, u, body = {}) => {
  const q = await findQ(quoteId, u);
  if (q.stage !== 'Sales Order') throw new AppError('Only a Sales Order can be invoiced. Confirm the quotation as a Sales Order first.', 400);
  const done = await invoicedOn(q._id);
  if (!MULTI_INVOICE && done > 0) {
    const open = await CrmInvoice.findOne({ quotation: q._id, status: { $ne: 'Cancelled' } }).select('number').lean();
    throw new AppError(`This Sales Order is already invoiced (${open ? open.number : ''})`, 400);
  }
  const balance = r2(q.total - done);
  if (balance <= 0.009) throw new AppError('This Sales Order is fully invoiced. Its balance is zero.', 400);
  const mode = MULTI_INVOICE ? (['balance', 'percent', 'fixed'].includes(body.mode) ? body.mode : 'balance') : 'balance';
  let amount = balance;
  if (mode === 'percent') { const p = num(body.value); if (!(p > 0 && p <= 100)) throw new AppError('Enter a percentage between 1 and 100', 400); amount = r2((q.total * p) / 100); }
  if (mode === 'fixed') { amount = r2(num(body.value)); if (!(amount > 0)) throw new AppError('Enter the amount to invoice', 400); }
  if (amount > balance + 0.01) throw new AppError(`Only ${inr(balance)} is left to invoice on this Sales Order`, 400);
  const f = q.total > 0 ? amount / q.total : 1;
  const full = Math.abs(f - 1) < 1e-9;
  const share = r2(f * 100);
  const lines = q.lines.map((l) => { const o = { ...l.toObject(), _id: undefined }; if (!full && o.kind === 'product') o.price = num(o.price) * f; return o; });
  if (!full) lines.unshift({ kind: 'note', description: `Part invoice: ${share}% of Sales Order ${q.number} (order value ${inr(q.total)})`, qty: 0, price: 0, disc: 0, gst: 0 });
  const p = q.customer ? await CrmProspect.findById(q.customer).select('city').lean() : null;
  const number = await generateCode(CrmInvoice, 'INV', 'number', 'yyyyMM');
  const now = new Date();
  const inv = await CrmInvoice.create({
    number, status: 'Draft', paymentStatus: 'Not Paid', quotation: q._id, quotationNumber: q.number, opportunity: q.opportunity, customer: q.customer,
    customerName: q.customerName, address: q.address, gstin: q.gstin, state: q.state, city: (p && p.city) || '', grade: q.grade, gstTreatment: q.gstTreatment,
    attention: q.attention, customerRef: q.customerRef, salesperson: q.salesperson,
    taxType: q.taxType, invoiceBranch: q.invoiceBranch, paymentTerms: q.paymentTerms, invoiceDate: now, dueDate: new Date(now.getTime() + termDays(q.paymentTerms) * 864e5),
    share, lines, ...totals(lines), terms: q.terms, followers: q.followers, createdBy: u.id,
    timeline: [{ kind: 'sys', text: `Invoice <b>${esc(number)}</b> created from Sales Order <b>${esc(q.number)}</b>${full ? '' : ` · ${share}% of the order`}`, ...by(u) }],
  });
  q.timeline.push({ kind: 'sys', text: `Invoice <b>${esc(number)}</b> created · ${esc(inr(inv.total))}${full ? '' : ` (${share}% of the order)`}`, ...by(u) });
  await q.save();
  await oppLog(q.opportunity, `Invoice <b>${esc(number)}</b> created from Sales Order <b>${esc(q.number)}</b> · ${esc(inr(inv.total))}`, u);
  return getInvoice(inv._id, u);
};

const listInvoices = async (u, query = {}) => {
  const match = { ...(await scope(u)) };
  if (isId(query.quote)) match.quotation = query.quote;
  if (isId(query.opp)) match.opportunity = query.opp;
  const rows = await CrmInvoice.find(match).select('-timeline -lines -payments')
    .populate([{ path: 'salesperson', select: 'name' }, { path: 'opportunity', select: 'oppCode name' }, { path: 'activities.assignedTo', select: 'name' }])
    .sort({ createdAt: -1 }).limit(5000).lean();
  return rows.map((i) => ({ ...norm(i), activities: pendingActs(i.activities) }));
};
const findI = async (id, u) => {
  const i = isId(id) ? await CrmInvoice.findById(id) : null;
  if (!i) throw new AppError('Invoice not found', 404);
  if (!(await canSeeDoc(i, u))) throw new AppError('This invoice belongs to another salesperson. Ask your manager for access.', 403);
  if (i.status === 'Paid') { i.status = 'Posted'; i.paymentStatus = 'Paid'; if (!i.amountPaid) i.amountPaid = i.total; }
  return i;
};
const getInvoice = async (id, u) => { await findI(id, u); return norm(await CrmInvoice.findById(id).populate(I_POP).lean()); };

const updateInvoice = async (id, body, u) => {
  const i = await findI(id, u);
  if (i.status !== 'Draft') throw new AppError('Only a draft invoice can be changed. Reset it to draft first.', 400);
  const I_LBL = { invoiceDate: 'Invoice Date', dueDate: 'Due Date', paymentTerms: 'Payment Terms', terms: 'Terms and conditions', attention: 'Attention', narration: 'Narration', customerRef: 'Customer Reference' };
  const was = Object.fromEntries(Object.keys(I_LBL).map((k) => [k, ['invoiceDate', 'dueDate'].includes(k) ? day(i[k]) : str(i[k])]));
  if (body.invoiceDate !== undefined) i.invoiceDate = body.invoiceDate ? new Date(body.invoiceDate) : new Date();
  if (body.dueDate !== undefined) i.dueDate = body.dueDate ? new Date(body.dueDate) : undefined;
  if (body.paymentTerms !== undefined) {
    i.paymentTerms = str(body.paymentTerms);
    if (body.dueDate === undefined) i.dueDate = new Date(new Date(i.invoiceDate || Date.now()).getTime() + termDays(i.paymentTerms) * 864e5);
  }
  if (body.terms !== undefined) i.terms = String(body.terms || '');
  if (body.attention !== undefined) i.attention = str(body.attention);
  if (body.narration !== undefined) i.narration = str(body.narration);
  if (body.customerRef !== undefined) i.customerRef = str(body.customerRef);
  // every change is written on the invoice timeline
  Object.keys(I_LBL).forEach((k) => {
    const now = ['invoiceDate', 'dueDate'].includes(k) ? day(i[k]) : str(i[k]);
    if (now === was[k]) return;
    const f = (v) => (['invoiceDate', 'dueDate'].includes(k) ? (v ? dmy(v) : 'None') : v || 'None');
    i.timeline.push({ kind: 'change', text: k === 'terms' || k === 'narration' ? `<b>${I_LBL[k]}</b> changed` : `<b>${I_LBL[k]}</b>: ${esc(f(was[k]))} → <b>${esc(f(now))}</b>`, ...by(u) });
  });
  await i.save();
  return getInvoice(id, u);
};

const payState = (i) => { const due = r2(i.total - (i.amountPaid || 0)); return (i.amountPaid || 0) <= 0.009 ? 'Not Paid' : due <= 0.009 ? 'Paid' : 'Partially Paid'; };

// Post / Cancel / Reset to Draft (payments go through Register Payment)
const invoiceStatus = async (id, action, body, u) => {
  if (action === 'pay') return registerPayment(id, body || {}, u);
  const i = await findI(id, u);
  const to = { post: 'Posted', cancel: 'Cancelled', draft: 'Draft' }[action];
  if (!to) throw new AppError('Unknown action', 400);
  const paid = (i.amountPaid || 0) > 0.009;
  if (action === 'post' && i.status !== 'Draft') throw new AppError('Only a draft invoice can be posted', 400);
  if (action === 'cancel') {
    if (!['Draft', 'Posted'].includes(i.status)) throw new AppError('This invoice is already cancelled', 400);
    if (paid) throw new AppError('This invoice has payments. It cannot be cancelled.', 400);
  }
  if (action === 'draft') {
    if (!['Posted', 'Cancelled'].includes(i.status)) throw new AppError('Only a posted or cancelled invoice can be reset to draft', 400);
    if (paid) throw new AppError('This invoice has payments. It cannot be reset to draft.', 400);
    if (i.status === 'Cancelled') {
      const q = await CrmQuotation.findById(i.quotation).select('stage total').lean();
      if (!q || q.stage !== 'Sales Order') throw new AppError('The Sales Order of this invoice is no longer confirmed', 400);
      const other = await invoicedOn(i.quotation, i._id);
      if (!MULTI_INVOICE && other > 0) throw new AppError('This Sales Order already has another invoice', 400);
      if (other + i.total > q.total + 0.01) throw new AppError(`The Sales Order has only ${inr(Math.max(0, q.total - other))} left to invoice`, 400);
    }
  }
  const from = i.status;
  i.status = to;
  if (to === 'Posted') i.postedAt = new Date();
  i.timeline.push({ kind: 'change', text: `Status: ${esc(from)} → <b>${esc(to)}</b>`, ...by(u) });
  await i.save();
  if (to === 'Posted' || to === 'Cancelled') await oppLog(i.opportunity, `Invoice <b>${esc(i.number)}</b> ${to === 'Posted' ? 'posted' : 'cancelled'} · ${esc(inr(i.total))}`, u);
  return getInvoice(id, u);
};

// Register Payment: full or part payment on a posted invoice
const registerPayment = async (id, body, u) => {
  const i = await findI(id, u);
  if (i.status !== 'Posted') throw new AppError('Post the invoice first. Only a posted invoice can be paid.', 400);
  const due = r2(i.total - (i.amountPaid || 0));
  if (due <= 0.009) throw new AppError('This invoice is already paid', 400);
  const amount = body.amount === undefined || body.amount === '' ? due : r2(num(body.amount));
  if (!(amount > 0)) throw new AppError('Enter the amount received', 400);
  if (amount > due + 0.01) throw new AppError(`The amount due is only ${inr(due)}`, 400);
  const date = body.paidAt || body.date ? new Date(body.paidAt || body.date) : new Date();
  const ref = str(body.paymentRef ?? body.ref);
  i.payments.push({ amount, date, ref, ...by(u) });
  i.amountPaid = r2((i.amountPaid || 0) + amount);
  const from = i.paymentStatus;
  i.paymentStatus = payState(i);
  if (i.paymentStatus === 'Paid') { i.paidAt = date; i.paymentRef = ref; }
  i.timeline.push({ kind: 'change', text: `Payment of <b>${esc(inr(amount))}</b> registered${ref ? ` · Ref ${esc(ref)}` : ''}<br>Payment: ${esc(from)} → <b>${esc(i.paymentStatus)}</b>`, ...by(u) });
  await i.save();
  await oppLog(i.opportunity, `Payment ${esc(inr(amount))} received on invoice <b>${esc(i.number)}</b> · ${esc(i.paymentStatus)}`, u);
  return getInvoice(id, u);
};

const sendInvoice = async (id, body, u) => {
  const i = await findI(id, u);
  const to = str(body.to);
  if (!to) throw new AppError('Enter the email address', 400);
  checkEmails('To', to);
  checkEmails('Cc', body.cc);
  i.timeline.push({ kind: 'mail', text: `Invoice emailed to <b>${esc(to)}</b>${body.cc ? ` · Cc ${esc(body.cc)}` : ''}<br><b>${esc(str(body.subject) || `Invoice ${i.number}`)}</b>${body.message ? `<br>${esc(body.message).replace(/\n/g, '<br>')}` : ''}`, ...by(u) });
  await i.save();
  return getInvoice(id, u);
};
const invoiceNote = async (id, body, u) => {
  const i = await findI(id, u);
  const t = str(body.text);
  if (!t) throw new AppError('Write the note first', 400);
  i.timeline.push({ kind: 'note', text: esc(t).replace(/\n/g, '<br>'), ...by(u) });
  await i.save();
  return getInvoice(id, u);
};
const invoiceActivity = async (id, body, u, aid) => { const i = await findI(id, u); putActivity(i, body, u, aid); await i.save(); return getInvoice(id, u); };
const invoiceActivityDone = async (id, aid, u) => { const i = await findI(id, u); doneActivity(i, aid, u); await i.save(); return getInvoice(id, u); };
const invoiceFollower = async (id, userId, add, u) => { const i = await findI(id, u); await setFollower(i, userId, add, u); await i.save(); return getInvoice(id, u); };

module.exports = {
  listProducts, createProduct, updateProduct, removeProduct,
  listPriceLists, createPriceList, updatePriceList, removePriceList,
  listTemplates, createTemplate, updateTemplate, removeTemplate,
  listQuotes, getQuote, quoteDefaults, createQuote, updateQuote, setStage, cancelQuote, draftQuote, sendQuote, quoteNote,
  reviseQuote, decideApproval, getRules, setRules,
  quoteActivity, quoteActivityDone, quoteFollower,
  createInvoice, listInvoices, getInvoice, updateInvoice, invoiceStatus, registerPayment, sendInvoice, invoiceNote,
  invoiceActivity, invoiceActivityDone, invoiceFollower,
  totals, MULTI_INVOICE,
};
