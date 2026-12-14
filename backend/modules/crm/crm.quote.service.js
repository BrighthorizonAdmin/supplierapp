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
const User = require('../auth/model/User.model');
const { AppError } = require('../../middlewares/error.middleware');
const { mine } = require('./crm.access');
const { generateCode } = require('../../utils/autoCode');
const { _h } = require('./crm.service');

const { esc, isId, by } = _h;
const { QUOTE_STAGES, TAX_TYPES } = CrmQuotation;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const str = (v) => String(v ?? '').trim();
const inr = (n) => `₹${r2(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const rid = (v) => String((v && v._id) || v || '');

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
  const opps = await CrmOpportunity.find({ $or: [{ salesperson: { $in: ids } }, { followers: u.id }] }).select('_id').lean();
  return { $or: [{ salesperson: { $in: ids } }, { createdBy: { $in: ids } }, { followers: u.id }, { opportunity: { $in: opps.map((o) => o._id) } }] };
};
const canSeeDoc = async (d, u) => {
  if (!u || u.all || mine(u, d.salesperson) || mine(u, d.createdBy)) return true;
  if ((d.followers || []).some((f) => rid(f) === String(u.id))) return true;
  if (!d.opportunity) return false;
  return !!(await CrmOpportunity.exists({ _id: rid(d.opportunity), $or: [{ salesperson: { $in: u.ids || [String(u.id)] } }, { followers: u.id }] }));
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
  if ((data.mode || 'plan') === 'plan') {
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
  doc.timeline.push({ kind: 'change', text: `<b>${esc(a.type)}</b> done${a.summary && a.summary !== a.type ? `: ${esc(a.summary)}` : ''}`, ...by(u) });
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

const cleanLines = (lines) => (Array.isArray(lines) ? lines : []).map((l) => {
  const kind = ['product', 'section', 'note'].includes(l.kind) ? l.kind : 'product';
  if (kind !== 'product') return { kind, description: String(l.description || '').trim(), qty: 0, price: 0, disc: 0, gst: 0 };
  return {
    kind, product: isId(rid(l.product)) ? rid(l.product) : undefined, name: str(l.name), description: String(l.description || '').trim(),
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
  return out;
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
  return { ...q, invoices, invoiced, balance: r2(Math.max(0, (q.total || 0) - invoiced)), multiInvoice: MULTI_INVOICE };
};

// what a new quotation starts with. From an opportunity: the opportunity and its prospect flow in.
// From the Quotations page (no opportunity): blank, the user picks the customer.
const quoteDefaults = async (oppId, u) => {
  const out = { stage: 'Draft', taxType: 'Local', lines: [], salesperson: u.id, orderDate: new Date(), attentions: [] };
  if (!isId(oppId)) return out;
  const o = await CrmOpportunity.findById(oppId).lean();
  if (!o) throw new AppError('Opportunity not found', 404);
  if (!(u.all || mine(u, o.salesperson) || (o.followers || []).some((f) => rid(f) === String(u.id)))) throw new AppError('This lead belongs to another salesperson. Ask your manager for access.', 403);
  const b = (await billingOf(o.prospect)) || {};
  const pl = b.priceListName ? await CrmPriceList.findOne({ name: b.priceListName }).select('_id').lean() : null;
  let attentions = b.attentions || [];
  if (o.contactName) attentions = [{ name: o.contactName, email: o.email || '' }, ...attentions.filter((a) => a.name !== o.contactName)].slice(0, 1);
  return {
    ...out, opportunity: o._id, oppName: o.name, oppCode: o.oppCode,
    customer: b.customer || null, customerName: b.customerName || o.name, address: b.address || [o.street, o.city, o.state].filter(Boolean).join(', '),
    gstin: b.gstin || '', state: b.state || o.state || '', attentions, attention: attentions.map((a) => a.name).join(', '), attentionEmail: (attentions[0] && attentions[0].email) || b.attentionEmail || '',
    grade: b.grade || '', gstTreatment: b.gstTreatment || '', contactSalesperson: b.contactSalesperson || null,
    salesperson: o.salesperson || u.id, invoiceBranch: o.invoiceBranch || b.invoiceBranch || o.salesTeam || '', paymentTerms: b.paymentTerms || '', priceList: pl ? pl._id : null,
  };
};

const fromBilling = (b) => ({ customerName: b.customerName, address: b.address, gstin: b.gstin, state: b.state, grade: b.grade, gstTreatment: b.gstTreatment, contactSalesperson: b.contactSalesperson, attentions: b.attentions, attention: b.attention, attentionEmail: b.attentionEmail });

const createQuote = async (body, u) => {
  const data = cleanQ(body);
  const oppId = isId(rid(body.opportunity)) ? rid(body.opportunity) : null;
  if (oppId) {
    const d = await quoteDefaults(oppId, u); // also checks the user may see the opportunity
    Object.entries(d).forEach(([k, v]) => { if (Q_FIELDS.includes(k) && (data[k] === undefined || data[k] === '' || data[k] === null)) data[k] = v; });
  }
  if (!data.customerName && !data.customer) throw new AppError('Choose the customer', 400);
  if (data.customer && !data.customerName) { const b = await billingOf(data.customer); if (b) Object.entries(fromBilling(b)).forEach(([k, v]) => { if (data[k] === undefined || data[k] === '' || data[k] === null) data[k] = v; }); }
  if (data.parentContract) await findQ(data.parentContract, u);
  const lines = cleanLines(body.lines);
  let terms = data.terms;
  if (data.template && !terms) { const t = await CrmQuoteTemplate.findById(data.template).lean(); if (t) { terms = t.terms; if (!data.expiry && t.validityDays) data.expiry = new Date(Date.now() + t.validityDays * 864e5); } }
  const number = await generateCode(CrmQuotation, 'SO', 'number', 'yyyyMM');
  const q = await CrmQuotation.create({
    ...data, orderDate: data.orderDate || new Date(), terms: terms || '', number, opportunity: oppId || undefined, stage: 'Draft', lines, ...totals(lines), createdBy: u.id,
    salesperson: data.salesperson || u.id,
    timeline: [{ kind: 'sys', text: `Quotation <b>${esc(number)}</b> created${oppId ? ' from the opportunity' : ''}`, ...by(u) }],
  });
  if (data.parentContract) {
    const pc = await CrmQuotation.findById(data.parentContract).select('number').lean();
    if (pc) { q.timeline.push({ kind: 'sys', text: `Built from earlier quotation <b>${esc(pc.number)}</b> (Parent Contract)`, ...by(u) }); await q.save(); }
  }
  if (oppId) await oppLog(oppId, `Quotation <b>${esc(number)}</b> created · ${esc(inr(q.total))}`, u);
  return getQuote(q._id, u);
};

const LOCKED = ['Sales Order', 'Cancelled'];
const updateQuote = async (id, body, u) => {
  const q = await findQ(id, u);
  if (LOCKED.includes(q.stage)) throw new AppError(q.stage === 'Cancelled' ? 'This quotation is cancelled. Set it back to draft to change it.' : 'This is a Sales Order and is locked. Cancel it first to change it.', 400);
  const data = cleanQ(body);
  if (data.customer && data.customer !== rid(q.customer) && body.customerName === undefined) {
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
    if (data.parentContract !== rid(q.parentContract)) {
      const pc = await findQ(data.parentContract, u);
      q.timeline.push({ kind: 'sys', text: `Details taken from earlier quotation <b>${esc(pc.number)}</b> (Parent Contract)`, ...by(u) });
    }
  }
  if (data.template && data.template !== rid(q.template) && body.terms === undefined) {
    const t = await CrmQuoteTemplate.findById(data.template).lean();
    if (t) { data.terms = t.terms; if (t.validityDays) data.expiry = new Date(Date.now() + t.validityDays * 864e5); }
  }
  Object.assign(q, data);
  if (body.lines !== undefined) { q.lines = cleanLines(body.lines); }
  Object.assign(q, totals(q.lines));
  await q.save();
  return getQuote(id, u);
};

// Draft > Quotation > Quotation Sent > Sales Order (the stage bar). Moving to Sales Order needs a remark
// (for example "Customer accepted on mail") — the customer's acceptance, recorded by the salesperson.
const setStage = async (id, stage, u, remark) => {
  const q = await findQ(id, u);
  if (!QUOTE_STAGES.includes(stage) || stage === 'Cancelled') throw new AppError('Unknown stage', 400);
  if (q.stage === stage) return getQuote(id, u);
  if (q.stage === 'Cancelled') throw new AppError('This quotation is cancelled. Set it back to draft first.', 400);
  if (q.stage === 'Sales Order') {
    const inv = await CrmInvoice.exists({ quotation: q._id, status: { $ne: 'Cancelled' } });
    if (inv) throw new AppError('This Sales Order has an invoice. Cancel the invoice first.', 400);
  }
  const rem = str(remark);
  if (stage === 'Sales Order') {
    if (!rem) throw new AppError('Write the remark: how the customer accepted the quotation', 400);
    if (!q.lines.some((l) => (l.kind || 'product') === 'product')) throw new AppError('Add at least one product before confirming the Sales Order', 400);
    q.confirmedAt = new Date();
    q.confirmRemark = rem;
  }
  if (stage === 'Quotation Sent' && !q.sentAt) q.sentAt = new Date();
  const from = q.stage;
  q.stage = stage;
  q.timeline.push({ kind: 'change', text: `Stage: ${esc(from)} → <b>${esc(stage)}</b>${stage === 'Sales Order' ? `<br>Remark: ${esc(rem)}` : ''}`, ...by(u) });
  await q.save();
  if (stage === 'Sales Order') await oppLog(q.opportunity, `Quotation <b>${esc(q.number)}</b> confirmed as a <b>Sales Order</b> · ${esc(inr(q.total))}<br>Remark: ${esc(rem)}`, u);
  return getQuote(id, u);
};

const cancelQuote = async (id, u) => {
  const q = await findQ(id, u);
  if (q.stage === 'Cancelled') return getQuote(id, u);
  const inv = await CrmInvoice.exists({ quotation: q._id, status: { $ne: 'Cancelled' } });
  if (inv) throw new AppError('This Sales Order has an invoice. Cancel the invoice first.', 400);
  const from = q.stage;
  q.stage = 'Cancelled';
  q.timeline.push({ kind: 'change', text: `Stage: ${esc(from)} → <b>Cancelled</b>`, ...by(u) });
  await q.save();
  await oppLog(q.opportunity, `Quotation <b>${esc(q.number)}</b> cancelled`, u);
  return getQuote(id, u);
};
const draftQuote = async (id, u) => {
  const q = await findQ(id, u);
  if (q.stage !== 'Cancelled') throw new AppError('Only a cancelled quotation can be set back to draft', 400);
  q.stage = 'Draft';
  q.timeline.push({ kind: 'change', text: 'Stage: Cancelled → <b>Draft</b>', ...by(u) });
  await q.save();
  return getQuote(id, u);
};

// Send by Email / Send PRO-FORMA Invoice: saved on the timeline (email sending is not connected yet)
const sendQuote = async (id, body, u) => {
  const q = await findQ(id, u);
  if (q.stage === 'Cancelled') throw new AppError('This quotation is cancelled', 400);
  const to = str(body.to);
  if (!to) throw new AppError('Enter the email address', 400);
  const pro = !!body.proforma;
  const subject = str(body.subject) || `${pro ? 'Pro-forma invoice' : 'Quotation'} ${q.number}`;
  q.timeline.push({ kind: 'mail', text: `${pro ? 'Pro-forma invoice' : 'Quotation'} emailed to <b>${esc(to)}</b>${body.cc ? ` · Cc ${esc(body.cc)}` : ''}<br><b>${esc(subject)}</b>${body.message ? `<br>${esc(body.message).replace(/\n/g, '<br>')}` : ''}`, ...by(u) });
  if (!pro && ['Draft', 'Quotation'].includes(q.stage)) {
    q.timeline.push({ kind: 'change', text: `Stage: ${esc(q.stage)} → <b>Quotation Sent</b>`, ...by(u) });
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
  quoteActivity, quoteActivityDone, quoteFollower,
  createInvoice, listInvoices, getInvoice, updateInvoice, invoiceStatus, registerPayment, sendInvoice, invoiceNote,
  invoiceActivity, invoiceActivityDone, invoiceFollower,
  totals, MULTI_INVOICE,
};
