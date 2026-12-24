/**
 * Buvvas CRM service — leads, prospects, masters. Same rules and timeline wording as the CRM mockup.
 * Self-contained: reads/writes only the CRM collections. The existing User collection is only READ.
 * Timeline text is stored as small HTML (only <b>, <br>, <div class>), every user value is escaped here.
 */
const mongoose = require('mongoose');
const CrmLead = require('./model/CrmLead.model');
const CrmProspect = require('./model/CrmProspect.model');
const CrmMaster = require('./model/CrmMaster.model');
const User = require('../auth/model/User.model');
const { DEFAULT_MASTERS, DEFAULT_CITIES } = require('./crm.defaults');
const { AppError } = require('../../middlewares/error.middleware');
const { generateCode, isDupCode } = require('./crmCode');
const { leadVisible, leadFilter } = require('./crm.access');
const auto = require('./crm.automation');

const { CRM_STAGES } = CrmLead;
const rx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isId = (v) => mongoose.Types.ObjectId.isValid(v) && String(v).length === 24;
const PRI = ['', 'Low', 'Medium', 'High'];
const SP_TEAMS = 'Salesperson Teams';
const CITY = 'City'; // values = city names, map = city -> state
const PEOPLE = 'People Lists'; // map = { salesperson: [userId], presales: [userId], generatedBy: [userId] }
const PEOPLE_KEYS = ['salesperson', 'presales', 'generatedBy'];

/* ── input checks (phone / mobile: numbers only; email: a real address) ── */
const digits = (x) => String(x || '').replace(/\D/g, '');
const phoneOk = (v) => { if (!v) return true; const d = digits(v); return /^[+\d\s\-().]+$/.test(String(v)) && d.length >= 6 && d.length <= 15; };
const emailOk = (v) => !v || /^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/i.test(String(v).trim());
const PHONE_MSG = 'enter numbers only (6 to 15 digits; +, spaces and - are allowed)';
const checkPhone = (label, v) => { if (!phoneOk(v)) throw new AppError(`${label}: ${PHONE_MSG}`, 400); };
const checkEmail = (label, v) => { if (!emailOk(v)) throw new AppError(`${label}: enter a valid email address, for example name@company.com`, 400); };
const samePeople = (a, b) => { const x = String(a || ''); return !!x && x === String(b || ''); };

/* ── duplicate keys: names without case, punctuation or Pvt/Ltd; phones by their last 10 digits ── */
const normName = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ')
  .replace(/\b(m s|pvt|private|ltd|limited|llp|the)\b/g, ' ').replace(/\s+/g, ' ').trim();
const nameKey = (s) => normName(s).replace(/ /g, '');
const phoneKey = (x) => { const d = digits(x); return d.length >= 10 ? d.slice(-10) : d.length >= 6 ? d : ''; };
// common words that alone do not make two names similar ("Mart", "Stores", "Sri" ...)
const STOP = new Set(['sri', 'shri', 'sree', 'and', 'mart', 'store', 'stores', 'traders', 'trading', 'enterprise', 'enterprises', 'shop', 'super', 'supermarket', 'supermarkets', 'market', 'india', 'group', 'industries', 'retail', 'fresh', 'new', 'solutions', 'services', 'agency', 'agencies', 'company', 'co']);
const sigWords = (s) => normName(s).split(' ').filter((w) => w.length >= 3 && !STOP.has(w));
const similarName = (a, b) => {
  const ka = nameKey(a); const kb = nameKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  if (Math.min(ka.length, kb.length) >= 6 && (ka.includes(kb) || kb.includes(ka))) return true;
  const wa = sigWords(a); const wb = new Set(sigWords(b));
  if (!wa.length || !wb.size) return false;
  const shared = wa.filter((w) => wb.has(w)).length;
  return shared > 0 && shared / Math.min(wa.length, wb.size) >= 0.67;
};

const LEAD_POPULATE = [
  { path: 'prospect', populate: { path: 'company', select: 'name street street2 city state pin country gstin contacts' } },
  { path: 'referredBy', select: 'code name' },
  { path: 'salesperson', select: 'name email' },
  { path: 'presales1', select: 'name email' },
  { path: 'presales2', select: 'name email' },
  { path: 'generatedBy', select: 'name email' },
  { path: 'createdBy', select: 'name email' },
  { path: 'activities.assignedTo', select: 'name email' },
  { path: 'converted', select: 'oppCode name stage' },
];
const findLead = async (id, user) => {
  const lead = isId(id) ? await CrmLead.findById(id) : null;
  if (!lead) throw new AppError('Lead not found', 404);
  if (user && !leadVisible(lead, user)) throw new AppError('This lead belongs to another salesperson. Ask your manager for access.', 403);
  return lead;
};
const by = (user) => ({ by: user.id, byName: user.name || '', at: new Date() });

/* ───────────────────────── Users (read only) ───────────────────────── */

const listUsers = async () => User.find({ isActive: { $ne: false } }).select('name email role lastLogin').sort({ name: 1 }).lean();
const userName = async (id) => { if (!id || !isId(id)) return ''; const u = await User.findById(id).select('name').lean(); return u ? u.name : ''; };

/* ───────────────────────── Masters ───────────────────────── */

const getMasters = async () => {
  const docs = await CrmMaster.find().lean();
  const have = new Set(docs.map((d) => d.category));
  const missing = [...Object.keys(DEFAULT_MASTERS), SP_TEAMS, CITY, PEOPLE].filter((c) => !have.has(c));
  if (missing.length) {
    await CrmMaster.insertMany(missing.map((category) => (category === CITY
      ? { category, values: Object.keys(DEFAULT_CITIES), map: { ...DEFAULT_CITIES } }
      : { category, values: DEFAULT_MASTERS[category] || [], map: {} })), { ordered: false }).catch(() => {});
    return getMasters();
  }
  const out = { lists: {}, salespersonTeams: {}, cityState: {}, people: {} };
  docs.forEach((d) => {
    if (d.category === SP_TEAMS) out.salespersonTeams = d.map || {};
    else if (d.category === PEOPLE) out.people = d.map || {};
    else if (d.category === CITY) { out.lists[CITY] = [...(d.values || [])].sort((a, b) => a.localeCompare(b)); out.cityState = d.map || {}; }
    else if (!String(d.category).startsWith('_')) out.lists[d.category] = d.values;
  });
  return out;
};

/* City master: add / rename / change state. Same city twice (any case) is refused. */
const saveCity = async ({ name, state, old }, userId) => {
  const nm = String(name || '').trim().replace(/\s+/g, ' ');
  const st = String(state || '').trim();
  if (!nm) throw new AppError('Enter the city name', 400);
  if (!/^[A-Za-z][A-Za-z .'-]{1,59}$/.test(nm)) throw new AppError('City: use letters only', 400);
  await getMasters();
  const doc = await CrmMaster.findOne({ category: CITY });
  const vals = [...(doc.values || [])];
  const map = { ...(doc.map || {}) };
  const oldName = old ? vals.find((v) => v.toLowerCase() === String(old).trim().toLowerCase()) : null;
  const clash = vals.find((v) => v.toLowerCase() === nm.toLowerCase() && v !== oldName);
  if (clash) throw new AppError(`${clash} is already in the City master`, 409);
  if (oldName) { vals.splice(vals.indexOf(oldName), 1); delete map[oldName]; }
  vals.push(nm); map[nm] = st;
  doc.values = vals; doc.map = map; doc.updatedBy = userId; doc.markModified('map');
  await doc.save();
  // a new state typed with the city joins the State master too
  if (st) {
    const sd = await CrmMaster.findOne({ category: 'State' });
    if (sd && !(sd.values || []).some((v) => v.toLowerCase() === st.toLowerCase())) { sd.values.push(st); await sd.save(); }
  }
  return getMasters();
};
const removeCity = async (name, userId) => {
  await getMasters();
  const doc = await CrmMaster.findOne({ category: CITY });
  const v = (doc.values || []).find((x) => x.toLowerCase() === String(name || '').trim().toLowerCase());
  if (!v) throw new AppError('City not found', 404);
  doc.values = doc.values.filter((x) => x !== v);
  const map = { ...(doc.map || {}) }; delete map[v];
  doc.map = map; doc.updatedBy = userId; doc.markModified('map');
  await doc.save();
  return getMasters();
};
// a city typed on a form that is not in the master yet is added then and there (with the state given)
const learnCity = async (city, state, userId) => {
  const c = String(city || '').trim();
  if (!c || !/^[A-Za-z][A-Za-z .'-]{1,59}$/.test(c)) return;
  const doc = await CrmMaster.findOne({ category: CITY }).lean();
  if (doc && (doc.values || []).some((v) => v.toLowerCase() === c.toLowerCase())) return;
  await saveCity({ name: c, state }, userId).catch(() => {});
};

/* People lists: who shows in the Salesperson / Presales / Lead Generated By dropdowns (empty list = everyone) */
const setPeople = async (list, ids, userId) => {
  if (!PEOPLE_KEYS.includes(list)) throw new AppError('Unknown list', 400);
  if (!Array.isArray(ids)) throw new AppError('Ids must be a list', 400);
  await getMasters();
  const doc = await CrmMaster.findOne({ category: PEOPLE });
  const map = { ...(doc.map || {}) };
  map[list] = [...new Set(ids.filter(isId).map(String))];
  doc.map = map; doc.updatedBy = userId; doc.markModified('map');
  await doc.save();
  return map;
};

const updateMaster = async (category, values, userId) => {
  if (!Object.prototype.hasOwnProperty.call(DEFAULT_MASTERS, category)) throw new AppError('Unknown master list', 400);
  if (!Array.isArray(values)) throw new AppError('Values must be a list', 400);
  const clean = [...new Set(values.map((v) => String(v || '').trim()).filter(Boolean))].slice(0, 500);
  const doc = await CrmMaster.findOneAndUpdate({ category }, { $set: { values: clean, updatedBy: userId } }, { returnDocument: 'after', upsert: true }).lean();
  return { category: doc.category, values: doc.values };
};

const setSalespersonTeam = async (userIdToSet, team, userId) => {
  if (!isId(userIdToSet)) throw new AppError('Invalid salesperson', 400);
  await getMasters();
  const doc = await CrmMaster.findOne({ category: SP_TEAMS });
  const map = { ...(doc.map || {}) };
  if (team) map[String(userIdToSet)] = String(team).trim(); else delete map[String(userIdToSet)];
  doc.map = map;
  doc.updatedBy = userId;
  doc.markModified('map');
  await doc.save();
  return map;
};
const teamOf = async (spId) => {
  if (!spId) return '';
  const doc = await CrmMaster.findOne({ category: SP_TEAMS }).lean();
  return (doc && doc.map && doc.map[String(spId)]) || '';
};

/* ───────────────────────── Prospects ───────────────────────── */

const PROSPECT_FIELDS = ['type', 'name', 'company', 'title', 'job', 'purpose', 'street', 'street2', 'city', 'state', 'pin', 'country', 'baCode', 'subAccount', 'license',
  'gstTreatment', 'gstin', 'pan', 'landline', 'phone', 'email', 'website', 'grade', 'productLines', 'tags', 'invoiceBranch', 'salesperson', 'paymentTerms',
  'priceList', 'notes', 'about', 'stores', 'turnover', 'established', 'employees', 'swCurrent', 'swPast', 'msmeStatus', 'msmeType', 'msmeNo', 'contacts', 'active'];
const pickProspect = (data) => {
  const out = {};
  const unset = {};
  PROSPECT_FIELDS.forEach((k) => { if (data[k] !== undefined) out[k] = data[k]; });
  ['company', 'salesperson'].forEach((k) => {
    if (k in out && !out[k]) { delete out[k]; unset[k] = 1; }
    if (out[k] && !isId(out[k])) throw new AppError(`Invalid ${k}`, 400);
  });
  if (out.type === 'Company') { delete out.company; unset.company = 1; }
  if ('license' in out) out.license = !!out.license;
  if ('active' in out) out.active = out.active !== false;
  if (Array.isArray(out.productLines)) out.productLines = out.productLines.map(String);
  ['name', 'phone', 'landline', 'email', 'city', 'state'].forEach((k) => { if (typeof out[k] === 'string') out[k] = out[k].trim(); });
  checkPhone('Mobile', out.phone); checkPhone('Landline', out.landline); checkEmail('Email', out.email);
  if (Array.isArray(out.contacts)) {
    out.contacts = out.contacts.filter((c) => c && String(c.name || '').trim()).slice(0, 100).map((c) => {
      const n = String(c.name).trim();
      checkEmail(`Contact ${n} · Email`, c.email); checkPhone(`Contact ${n} · Phone`, c.phone); checkPhone(`Contact ${n} · Mobile`, c.mobile);
      return { ...c, name: n, isDefault: !!c.isDefault };
    });
    // only one default contact
    let seen = false;
    out.contacts.forEach((c) => { if (c.isDefault) { if (seen) c.isDefault = false; seen = true; } });
  }
  return { out, unset };
};

const PRO_POP = ['company', 'name street city state pin gstin contacts'];
const listProspects = async (query = {}) => {
  const match = {};
  if (query.type) match.type = query.type;
  if (query.search) {
    const r = { $regex: rx(query.search), $options: 'i' };
    match.$or = [{ name: r }, { city: r }, { gstin: r }, { phone: r }, { code: r }];
  }
  return CrmProspect.find(match).populate(...PRO_POP).populate('mergedInto', 'code name').sort({ createdAt: 1 }).lean();
};

/* Duplicate check (create / edit / live hint in the form):
 * blocked = same name (ignoring case, dots, Pvt/Ltd), same GSTIN, or a mobile / email used by another prospect or its contacts.
 * similar = names that look alike (not blocked, only shown). An individual and its own company may share a phone or email. */
const phonesOf = (p) => [p.phone, p.landline, ...(p.contacts || []).flatMap((c) => [c.phone, c.mobile])].map(phoneKey).filter(Boolean);
const emailsOf = (p) => [p.email, ...(p.contacts || []).map((c) => c.email)].map((e) => String(e || '').trim().toLowerCase()).filter(Boolean);
const prospectDup = async (data, exceptId) => {
  const all = await CrmProspect.find({ mergedInto: { $exists: false } }).select('code name type company phone landline email gstin contacts active city').lean();
  const me = { ...data };
  const nk = nameKey(me.name); const ph = new Set(phonesOf(me)); const em = new Set(emailsOf(me)); const gst = String(me.gstin || '').trim().toUpperCase();
  const related = (o) => (me.company && String(me.company) === String(o._id)) || (exceptId && String(o.company || '') === String(exceptId))
    || (me.company && o.company && String(o.company) === String(me.company));
  let dup = null; const similar = [];
  for (const o of all) {
    if (exceptId && String(o._id) === String(exceptId)) continue;
    let why = '';
    if (nk && o.type === (me.type || 'Company') && nameKey(o.name) === nk) why = 'the same name';
    else if (gst && String(o.gstin || '').toUpperCase() === gst) why = `the same GSTIN (${gst})`;
    else if (!related(o)) {
      const p = phonesOf(o).find((x) => ph.has(x)); const e = emailsOf(o).find((x) => em.has(x));
      if (p) why = `the same mobile number (…${p.slice(-4)})`; else if (e) why = `the same email (${e})`;
    }
    if (why && !dup) dup = { _id: o._id, code: o.code, name: o.name, active: o.active !== false, why };
    else if (!why && me.name && similarName(me.name, o.name) && similar.length < 5) similar.push({ _id: o._id, code: o.code, name: o.name, city: o.city || '', active: o.active !== false });
  }
  return { dup, similar };
};
const blockDup = async (data, exceptId) => {
  const { dup } = await prospectDup(data, exceptId);
  if (dup) throw new AppError(`Duplicate prospect: ${dup.code} ${dup.name}${dup.active ? '' : ' (inactive)'} already has ${dup.why}. Use that prospect, or merge the two in Masters → Prospect.`, 409);
};
const checkProspect = async (q = {}) => prospectDup({ name: q.name, type: q.type || 'Company', company: isId(q.company) ? q.company : undefined, phone: q.phone, landline: q.landline, email: q.email, gstin: q.gstin, contacts: [] }, isId(q.id) ? q.id : undefined);

const createProspect = async (data, userId) => {
  const { out } = pickProspect(data);
  if (!out.name || !String(out.name).trim()) throw new AppError('Enter the name', 400);
  await blockDup(out);
  out.code = await generateCode(CrmProspect, 'P', 'code', 'yyyyMM');
  out.createdBy = userId;
  const doc = await CrmProspect.create(out);
  await learnCity(out.city, out.state, userId);
  return CrmProspect.findById(doc._id).populate(...PRO_POP).lean();
};

const updateProspect = async (id, data, userId) => {
  if (!isId(id)) throw new AppError('Prospect not found', 404);
  const { out, unset } = pickProspect(data);
  const cur = await CrmProspect.findById(id).lean();
  if (!cur) throw new AppError('Prospect not found', 404);
  if ('name' in out && !String(out.name || '').trim()) throw new AppError('Enter the name', 400);
  // only the identity fields are checked, and only against other prospects
  if (['name', 'type', 'company', 'phone', 'landline', 'email', 'gstin', 'contacts'].some((k) => k in out)) await blockDup({ ...cur, ...out, company: 'company' in unset ? undefined : (out.company || cur.company) }, id);
  const doc = await CrmProspect.findByIdAndUpdate(id, { $set: out, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { returnDocument: 'after', runValidators: true })
    .populate(...PRO_POP).lean();
  if (out.city) await learnCity(out.city, out.state, userId);
  return doc;
};

/* Merge prospects (Masters → Prospect): the kept one takes over every lead, opportunity, quotation, invoice and linked individual;
 * the others' contacts and empty fields are copied over and they become inactive ("merged into ..."). */
const mergeProspects = async ({ keep, ids }, userId) => {
  if (!isId(keep)) throw new AppError('Choose the prospect to keep', 400);
  const others = [...new Set((Array.isArray(ids) ? ids : []).filter(isId).map(String))].filter((x) => x !== String(keep));
  if (!others.length) throw new AppError('Select at least 2 prospects to merge', 400);
  const k = await CrmProspect.findById(keep);
  if (!k) throw new AppError('Prospect not found', 404);
  const rest = await CrmProspect.find({ _id: { $in: others } });
  if (rest.length !== others.length) throw new AppError('Prospect not found', 404);
  const CrmOpportunity = require('./model/CrmOpportunity.model');
  const move = async (Model, field) => Model.updateMany({ [field]: { $in: others } }, { $set: { [field]: k._id } });
  await move(CrmLead, 'prospect'); await move(CrmLead, 'referredBy');
  await move(CrmOpportunity, 'prospect'); await move(CrmOpportunity, 'referredBy');
  await move(require('./model/CrmQuotation.model'), 'customer');
  await move(require('./model/CrmInvoice.model'), 'customer');
  await CrmProspect.updateMany({ company: { $in: others }, _id: { $ne: k._id } }, { $set: { company: k._id } });
  const sig = (c) => `${String(c.name || '').toLowerCase()}|${phoneKey(c.phone || c.mobile)}|${String(c.email || '').toLowerCase()}`;
  const have = new Set((k.contacts || []).map(sig));
  for (const r of rest) {
    PROSPECT_FIELDS.filter((f) => !['type', 'name', 'company', 'contacts', 'active', 'productLines', 'license', 'country'].includes(f)).forEach((f) => { if (!k.get(f) && r.get(f)) k.set(f, r.get(f)); });
    (r.contacts || []).forEach((c) => { const o = c.toObject(); delete o._id; o.isDefault = false; if (!have.has(sig(o))) { k.contacts.push(o); have.add(sig(o)); } });
    r.active = false; r.mergedInto = k._id;
    await r.save();
  }
  if (k.company && others.includes(String(k.company))) k.company = undefined;
  k.active = true;
  await k.save();
  return { kept: await CrmProspect.findById(k._id).populate(...PRO_POP).lean(), merged: rest.map((r) => r.code) };
};

// what a prospect puts in a lead's Contact section: an individual itself, or the company's default contact (else its first contact)
const contactOf = async (pid) => {
  if (!pid || !isId(pid)) return null;
  const p = await CrmProspect.findById(pid).populate('company', 'city state').lean();
  if (!p) return null;
  if (p.type === 'Individual') return { contactName: p.name, title: p.title, jobPosition: p.job, email: p.email, phone: p.phone || p.landline, city: p.city || p.company?.city, state: p.state || p.company?.state };
  const cs = (p.contacts || []).filter((c) => !c.kind || c.kind === 'Contact');
  const c = cs.find((x) => x.isDefault) || cs[0] || {};
  return { contactName: c.name, title: c.title, jobPosition: c.job, email: c.email || p.email, phone: c.phone || p.phone || p.landline, mobile: c.mobile, city: p.city, state: p.state };
};
// fill the empty fields of the lead (typed values are never overwritten). When the prospect is changed,
// fields that still hold the old prospect's details are replaced with the new prospect's (or cleared).
const fillFromProspect = async (pid, current, set, oldPid) => {
  const info = await contactOf(pid);
  if (!info) return;
  const old = (oldPid && String(oldPid) !== String(pid) && (await contactOf(oldPid))) || {};
  new Set([...Object.keys(info), ...Object.keys(old)]).forEach((k) => {
    if (set[k] !== undefined) return;
    const cur = current(k);
    const fromOld = !!(old[k] && cur && String(cur) === String(old[k]));
    if (info[k] && (!cur || fromOld)) set[k] = info[k];
    else if (!info[k] && fromOld) set[k] = '';
  });
};

/* ───────────────────────── Leads ───────────────────────── */

const LEAD_FIELDS = {
  name: 'Lead Name', stage: 'Stage', probability: 'Probability',
  prospect: 'Prospect', intRef: 'Internal Reference', website: 'Website', language: 'Language', city: 'City', state: 'State',
  contactName: 'Contact Name', title: 'Title', email: 'Email', jobPosition: 'Job Position', phone: 'Phone', mobile: 'Mobile',
  salesperson: 'Salesperson', presales1: 'Presales Person 1', presales2: 'Presales Person 2', salesTeam: 'Sales Team',
  dealType: 'Type of Deal', product: 'Deal Product or Service', brand: 'Brand', referredBy: 'Lead Referred By',
  priority: 'Priority', tags: 'Tags', nature: 'Nature of Business', industry: 'Industry', verticals: 'Vertical',
  userReq: 'Users Requirement', territory: 'Sales Territory', generatedBy: 'Lead Generated By', source: 'Source',
  notes: 'Internal Notes', campaign: 'Campaign', medium: 'Medium', srcRef: 'Source Query ID',
  sizing: 'Sizing', software: 'Software', following: 'Following', actStatus: 'Activity status', receivedAt: 'Received on',
};
const USER_REFS = ['salesperson', 'presales1', 'presales2', 'generatedBy'];
const PROSPECT_REFS = ['prospect', 'referredBy'];
const QUIET = ['notes', 'following']; // saved without a timeline line

const refName = async (field, id) => {
  if (!id) return '';
  if (USER_REFS.includes(field)) return userName(id);
  const p = await CrmProspect.findById(id).select('name').lean();
  return p ? p.name : '';
};
const show = (v) => (v === '' || v === null || v === undefined ? 'None' : String(v));

const pickLead = (data) => {
  const set = {};
  const unset = {};
  Object.keys(LEAD_FIELDS).forEach((k) => {
    if (data[k] === undefined) return;
    let v = data[k];
    if (USER_REFS.includes(k) || PROSPECT_REFS.includes(k)) {
      if (v && typeof v === 'object' && v._id) v = v._id;
      if (!v) { unset[k] = 1; return; }
      if (!isId(v)) throw new AppError(`Invalid ${LEAD_FIELDS[k]}`, 400);
    }
    if (k === 'stage' && !CRM_STAGES.includes(v)) throw new AppError('Invalid stage', 400);
    if (k === 'probability') v = Math.max(0, Math.min(100, Number(v) || 0));
    if (k === 'priority') v = Math.max(0, Math.min(3, parseInt(v, 10) || 0));
    if (k === 'tags' || k === 'verticals') v = Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim()).filter(Boolean))] : [];
    if (k === 'sizing' || k === 'software') v = v && typeof v === 'object' ? v : {};
    if (k === 'following') v = !!v;
    if (k === 'receivedAt') { if (!v) { unset[k] = 1; return; } v = new Date(v); if (Number.isNaN(v.getTime())) throw new AppError('Invalid received date', 400); }
    if (k === 'actStatus' && !['', 'planned', 'none', 'late'].includes(v)) throw new AppError('Invalid activity status', 400);
    if (typeof v === 'string') v = v.trim();
    if (k === 'phone' || k === 'mobile') checkPhone(LEAD_FIELDS[k], v);
    if (k === 'email') checkEmail('Email', v);
    set[k] = v;
  });
  return { set, unset };
};
// Presales Person 1 and 2 must be two different people
const checkPresales = (set, unset, rec) => {
  const v = (k) => (k in set ? set[k] : k in unset ? '' : (rec && rec[k]) || '');
  if (samePeople(v('presales1'), v('presales2'))) throw new AppError('Presales Person 1 and Presales Person 2 must be different people', 400);
};

// first real action (call, note, message, activity, stage change) by the assigned salesperson
const markStarted = (lead, user) => {
  if (lead.salesperson && !lead.startedAt && String(lead.salesperson) === String(user.id)) {
    lead.startedAt = new Date();
    if (lead.assignedAt) { const m = Math.max(0, Math.round((lead.startedAt - lead.assignedAt) / 60000)); lead.timeline.push({ kind: 'sys', byName: 'System', at: new Date(), text: `Work started by <b>${esc(user.name || 'the salesperson')}</b> · ${m} min after assigning` }); }
  }
};

// Lead list: everything the list, kanban, calendar, pivot, graph and activity views need (no timeline).
const getLeads = async (user) => {
  const rows = await CrmLead.find(leadFilter(user))
    .select('-timeline -notes -software -sizing')
    .populate([{ path: 'prospect', select: 'name city state company', populate: { path: 'company', select: 'name city state' } },
      { path: 'salesperson', select: 'name' }, { path: 'activities.assignedTo', select: 'name' }])
    .sort({ createdAt: -1 }).limit(5000).lean();
  return rows.map((l) => ({ ...l, activities: (l.activities || []).filter((a) => !a.done) }));
};

const getLeadById = async (id, user) => {
  if (!isId(id)) throw new AppError('Lead not found', 404);
  const lead = await CrmLead.findById(id).populate(LEAD_POPULATE).lean();
  if (!lead) throw new AppError('Lead not found', 404);
  if (user && !leadVisible(lead, user)) throw new AppError('This lead belongs to another salesperson. Ask your manager for access.', 403);
  lead.timeline = (lead.timeline || []).sort((a, b) => new Date(b.at) - new Date(a.at));
  lead.activities = (lead.activities || []).filter((a) => !a.done).sort((a, b) => new Date(a.due) - new Date(b.due));
  return lead;
};

const createLead = async (data, user, { quiet } = {}) => {
  const { set } = pickLead(data);
  if (!set.name) throw new AppError('Lead Name is required', 400);
  checkPresales(set, {}, null);
  if (set.prospect) await fillFromProspect(set.prospect, () => '', set);
  let rr = null;
  if (!set.salesperson) { rr = await auto.nextSalesperson(set.salesTeam); if (rr) { set.salesperson = rr.id; if (!set.salesTeam) set.salesTeam = rr.team; } }
  if (set.salesperson && !set.salesTeam) set.salesTeam = await teamOf(set.salesperson);
  if (set.stage === 'Interested') { set.dealType = 'Prospect'; if ((set.probability ?? 0) < 40) set.probability = 40; }
  set.leadCode = await generateCode(CrmLead, 'LD', 'leadCode', 'yyyyMM');
  set.createdBy = user.id;
  if (!set.receivedAt) set.receivedAt = new Date();
  if (set.salesperson) set.assignedAt = new Date();
  const sp = await userName(set.salesperson);
  set.timeline = [{
    kind: 'sys', byName: 'System', at: new Date(),
    text: `Lead created from <b>${esc(set.source || 'manual entry')}</b>${set.campaign ? ` (${esc(set.campaign)})` : ''}${sp ? `, assigned to <b>${esc(sp)}</b>${rr ? ' automatically (round robin)' : ''}` : ', not assigned yet'}`,
  }];
  // two leads saved at the same moment can pick the same number: take the next one and try again
  let lead;
  for (let tries = 0; ; tries++) {
    try { lead = await CrmLead.create(set); break; } catch (err) {
      if (tries >= 4 || !isDupCode(err, 'leadCode')) throw err;
      set.leadCode = await generateCode(CrmLead, 'LD', 'leadCode', 'yyyyMM');
    }
  }
  return quiet ? lead : getLeadById(lead._id);
};

const updateLead = async (id, data, user) => {
  const lead = await findLead(id, user);
  const { set, unset } = pickLead(data);
  checkPresales(set, unset, lead);
  const lines = [];

  // Mockup rules: moving to Interested makes it a Prospect deal with at least 40% probability.
  if (set.stage === 'Interested' && lead.stage !== 'Interested') {
    if (lead.dealType !== 'Prospect' && set.dealType === undefined) set.dealType = 'Prospect';
    if ((set.probability ?? lead.probability ?? 0) < 40) set.probability = 40;
  }
  // Salesperson chosen: Sales Team fills automatically from the Salesperson master.
  if ('salesperson' in set || 'salesperson' in unset) {
    if (set.salesperson && String(set.salesperson) !== String(lead.salesperson || '')) set.salesTeam = await teamOf(set.salesperson);
    if ('salesperson' in unset) set.salesTeam = '';
  }
  // Prospect chosen: the empty Contact fields fill from the prospect's default contact (or the individual itself).
  if (set.prospect && String(set.prospect) !== String(lead.prospect || '')) await fillFromProspect(set.prospect, (k) => lead.get(k), set, lead.prospect);

  for (const k of [...Object.keys(set), ...Object.keys(unset)]) {
    if (QUIET.includes(k)) continue;
    const oldV = lead.get(k);
    const newV = k in set ? set[k] : '';
    if (k === 'priority') { if (Number(oldV || 0) !== newV) lines.push(`<b>Priority</b>: ${PRI[newV] || 'None'}`); continue; }
    if (k === 'tags' || k === 'verticals') {
      const o = [...(oldV || [])];
      const added = newV.filter((x) => !o.includes(x));
      const removed = o.filter((x) => !newV.includes(x));
      const L = k === 'tags' ? 'Tags' : 'Vertical';
      added.forEach((x) => lines.push(`<b>${L}</b>: added ${esc(x)}`));
      removed.forEach((x) => lines.push(`<b>${L}</b>: removed ${esc(x)}`));
      continue;
    }
    if (k === 'sizing' || k === 'software') {
      Object.entries(newV).forEach(([sk, sv]) => {
        const ov = (oldV && oldV[sk]) || '';
        if (String(ov) !== String(sv ?? '')) lines.push(`<b>${esc(sk === 'pains' ? 'Pain Points' : sk[0].toUpperCase() + sk.slice(1))}</b>: ${esc(show(ov))} → <b>${esc(show(sv))}</b>`);
      });
      continue;
    }
    if (k === 'actStatus') { const AS = { '': 'Automatic', planned: 'Planned', none: 'Not planned', late: 'Overdue' }; if ((oldV || '') !== newV) lines.push(`<b>Activity status</b>: ${AS[oldV || '']} → <b>${AS[newV]}</b>`); continue; }
    const isRef = USER_REFS.includes(k) || PROSPECT_REFS.includes(k);
    if (isRef ? String(oldV || '') === String(newV || '') : String(oldV ?? '') === String(newV ?? '')) continue;
    const from = isRef ? await refName(k, oldV) : oldV;
    const to = isRef ? await refName(k, newV) : newV;
    let extra = '';
    if (k === 'prospect' && newV) extra = ' · Company Name and Address filled from the Prospect master';
    if (k === 'salesperson' && newV && set.salesTeam) extra = ` · Sales Team filled automatically: ${esc(set.salesTeam)}`;
    if (k === 'salesTeam' && ('salesperson' in set || 'salesperson' in unset)) continue; // shown with the salesperson line
    lines.push(`<b>${LEAD_FIELDS[k]}</b>: ${esc(show(from))} → <b>${esc(show(to))}</b>${extra}`);
  }

  const spChanged = ('salesperson' in set && String(set.salesperson) !== String(lead.salesperson || '')) || ('salesperson' in unset && lead.salesperson);
  const stageChanged = 'stage' in set && set.stage !== lead.stage;
  Object.entries(set).forEach(([k, v]) => {
    if (k === 'sizing' || k === 'software') Object.entries(v).forEach(([sk, sv]) => lead.set(`${k}.${sk}`, String(sv ?? '')));
    else lead.set(k, v);
  });
  Object.keys(unset).forEach((k) => lead.set(k, undefined));
  if (spChanged) { lead.assignedAt = lead.salesperson ? new Date() : undefined; lead.startedAt = undefined; lead.notStartedAlertAt = undefined; }
  else if (stageChanged) markStarted(lead, user);
  lines.forEach((text) => lead.timeline.push({ kind: 'change', text, ...by(user) }));
  await lead.save();
  return getLeadById(id);
};

// Calls, WhatsApp, email, SMS and notes logged from the "Contact from the app" card.
const addTimeline = async (id, body, user) => {
  const { kind } = body;
  if (!['note', 'call', 'wa', 'mail', 'sms'].includes(kind)) throw new AppError('Unknown entry type', 400);
  const t = String(body.text || '').trim().slice(0, 5000);
  if (!t) throw new AppError(kind === 'note' ? 'Write a note first' : 'Write a message first', 400);
  const lead = await findLead(id, user);
  const tx = esc(t).replace(/\n/g, '<br>');
  let text;
  const ment = kind === 'note' ? await auto.mentionedUsers(t, body.mentions) : [];
  if (kind === 'note') text = auto.markMentions(tx, ment);
  else if (kind === 'mail') text = `<b>${esc(body.subject || 'Your enquiry with Buvvas')}</b><div class="muted" style="margin-top:2px">${tx}</div>`;
  else if (kind === 'call') text = body.outcome ? `Outgoing call${body.duration ? ` · ${esc(body.duration)}` : ''} · outcome <b>${esc(body.outcome)}</b>${t ? `<br>${tx}` : ''}` : tx;
  else text = `${tx}<div class="sm muted" style="margin-top:3px">Saved to the lead</div>`;
  lead.timeline.push({ kind, text, ...by(user) });
  markStarted(lead, user);
  await lead.save();
  if (ment.length) await auto.notifyMentions(ment, user, { type: 'CrmLead', id: lead._id, code: lead.leadCode, name: lead.name });
  return getLeadById(id);
};

// Schedule Activity window: Schedule / Schedule & Mark as Done / Done & Schedule Next.
const saveActivity = async (id, data, user, activityId) => {
  const lead = await findLead(id, user);
  if (!data.type) throw new AppError('Choose the activity type', 400);
  const due = data.due ? new Date(data.due) : new Date();
  if (Number.isNaN(due.getTime())) throw new AppError('Invalid due date', 400);
  const assignedTo = data.assignedTo && isId(data.assignedTo) ? data.assignedTo : (lead.salesperson || user.id);
  const summary = String(data.summary || '').trim() || String(data.type).trim();
  if (activityId) { const a = lead.activities.id(activityId); if (a) a.deleteOne(); }
  markStarted(lead, user);
  if ((data.mode || 'plan') === 'plan') {
    lead.activities.push({ type: String(data.type).trim(), due, assignedTo, summary, createdBy: user.id });
  } else {
    const note = String(data.note || '').trim();
    lead.timeline.push({ kind: 'change', text: `<b>${esc(data.type)}</b> done${summary !== data.type ? `: ${esc(summary)}` : ''}${note ? `<br>${esc(note)}` : ''}`, ...by(user) });
  }
  await lead.save();
  return getLeadById(id);
};

const completeActivity = async (id, activityId, user) => {
  const lead = await findLead(id, user);
  const a = lead.activities.id(activityId);
  if (!a) throw new AppError('Activity not found', 404);
  lead.timeline.push({ kind: 'change', text: `<b>${esc(a.type)}</b> done${a.summary && a.summary !== a.type ? `: ${esc(a.summary)}` : ''}`, ...by(user) });
  a.done = true; a.doneAt = new Date();
  await lead.save();
  return getLeadById(id);
};

const markLost = async (id, { reason, remarks, closingNote }, user) => {
  const lead = await findLead(id, user);
  if (!reason) throw new AppError('Lost Reason is required', 400);
  lead.lost = true;
  lead.lostReason = String(reason).trim();
  lead.lostRemarks = String(remarks || '').trim();
  lead.closedDate = new Date();
  const c = String(closingNote || '').trim();
  lead.timeline.push({ kind: 'change', text: `Marked as <b>Lost</b> · Lost Reason: ${esc(lead.lostReason)}${lead.lostRemarks ? ` · ${esc(lead.lostRemarks)}` : ''}${c ? `<br>${esc(c)}` : ''}`, ...by(user) });
  await lead.save();
  return getLeadById(id);
};

const restoreLead = async (id, user) => {
  const lead = await findLead(id, user);
  lead.lost = false;
  lead.closedDate = undefined;
  lead.timeline.push({ kind: 'change', text: 'Restored from <b>Lost</b>', ...by(user) });
  await lead.save();
  return getLeadById(id);
};

const setArchived = async (id, archived, user) => {
  const lead = await findLead(id, user);
  lead.archived = !!archived;
  lead.timeline.push({ kind: 'change', text: archived ? 'Archived' : 'Unarchived', ...by(user) });
  await lead.save();
  return getLeadById(id);
};

const duplicateLead = async (id, user) => {
  const src = (await findLead(id, user)).toObject();
  ['_id', 'leadCode', 'timeline', 'activities', 'createdAt', 'updatedAt', '__v', 'closedDate'].forEach((k) => delete src[k]);
  return createLead({ ...src, name: `${src.name} (copy)` }, user);
};

// Similar leads (mockup rule): same lead name, or the same prospect, company address, contact number or email.
const similarOf = async (lead) => {
  const ph = (x) => String(x || '').replace(/\D/g, '').slice(-10);
  const nm = String(lead.name || '').trim().toLowerCase();
  const all = await CrmLead.find({ _id: { $ne: lead._id } })
    .select('name leadCode prospect phone email contactName salesperson stage lost archived createdAt timeline')
    .populate('salesperson', 'name').populate({ path: 'prospect', select: 'type street city company', populate: { path: 'company', select: 'street city' } }).lean();
  const me = await CrmLead.findById(lead._id).select('prospect').populate({ path: 'prospect', select: 'type street city company', populate: { path: 'company', select: 'street city' } }).lean();
  const ad = (p) => { const c = p && (p.type === 'Company' ? p : p.company); return c && c.street ? `${c.street}|${c.city}`.toLowerCase() : ''; };
  const na = ad(me && me.prospect);
  const pid = me && me.prospect && String(me.prospect._id);
  return all.filter((x) => (pid && x.prospect && String(x.prospect._id) === pid)
    || (na && ad(x.prospect) === na)
    || (ph(lead.phone) && ph(x.phone) === ph(lead.phone))
    || (lead.email && x.email === lead.email)
    || (nm && String(x.name).trim().toLowerCase() === nm))
    .map((x) => ({ ...x, prospect: undefined, messages: (x.timeline || []).length, timeline: undefined }));
};
const getSimilar = async (id, user) => {
  const out = await similarOf(await findLead(id, user));
  return Array.isArray(out) ? out.filter((l) => leadVisible(l, user)) : out;
};

const mergeLeads = async (id, user) => {
  const lead = await findLead(id, user);
  const others = (await similarOf(lead)).filter((x) => !x.lost && !x.archived);
  if (!others.length) throw new AppError('No similar open leads to merge', 400);
  await CrmLead.updateMany({ _id: { $in: others.map((o) => o._id) } }, {
    $set: { archived: true },
    $push: { timeline: { kind: 'change', text: `Merged into <b>${esc(lead.name)}</b>`, ...by(user) } },
  });
  lead.timeline.push({ kind: 'change', text: `Merged ${others.length} similar lead${others.length > 1 ? 's' : ''} into this one: ${others.map((o) => esc(o.name)).join(', ')}`, ...by(user) });
  await lead.save();
  return getLeadById(id);
};

// Merge selected leads (Leads list > Actions > Merge): kept = the oldest; others archived; tags joined; optional new salesperson / team.
const mergeSelected = async ({ ids, salesperson, salesTeam }, user) => {
  const list = (Array.isArray(ids) ? ids : []).filter(isId);
  if (list.length < 2) throw new AppError('Select at least 2 leads to merge', 400);
  const leads = await CrmLead.find({ _id: { $in: list } }).sort({ createdAt: 1 });
  if (leads.length < 2) throw new AppError('Select at least 2 leads to merge', 400);
  const [keep, ...rest] = leads;
  keep.tags = [...new Set([...(keep.tags || []), ...rest.flatMap((r) => r.tags || [])])];
  if (salesperson && isId(salesperson) && String(salesperson) !== String(keep.salesperson || '')) {
    keep.salesperson = salesperson; keep.assignedAt = new Date(); keep.startedAt = undefined; keep.notStartedAlertAt = undefined;
    keep.salesTeam = salesTeam || (await teamOf(salesperson)) || keep.salesTeam;
  } else if (salesTeam) keep.salesTeam = salesTeam;
  for (const r of rest) {
    r.archived = true;
    r.timeline.push({ kind: 'change', text: `Merged into <b>${esc(keep.leadCode)}</b> and archived`, ...by(user) });
    await r.save();
  }
  keep.timeline.push({ kind: 'change', text: `Merged ${rest.map((r) => esc(r.leadCode)).join(', ')} into this lead. Their history is kept`, ...by(user) });
  await keep.save();
  return getLeadById(keep._id);
};

// Import Leads: rows from an Excel/CSV upload (Lead, Contact Name, Email, Phone, City, Source, Campaign, Salesperson).
const importLeads = async (rows, user) => {
  if (!Array.isArray(rows) || !rows.length) throw new AppError('The file has no rows', 400);
  const users = await listUsers();
  const existing = await CrmLead.find({}).select('phone email').lean();
  const ph = (x) => String(x || '').replace(/\D/g, '').slice(-10);
  const seenPh = new Set(existing.map((e) => ph(e.phone)).filter(Boolean));
  const seenEm = new Set(existing.map((e) => (e.email || '').toLowerCase()).filter(Boolean));
  let created = 0; let skipped = 0; let prospectsMade = 0;
  const reasons = [];
  const skip = (i, why) => { skipped++; if (reasons.length < 50) reasons.push(`Row ${i + 2}: ${why}`); };
  // Company column → the Prospect master: an existing company with the same name is linked, otherwise it is created
  const pros = await CrmProspect.find({ type: 'Company', mergedInto: { $exists: false } }).select('name').lean();
  const byKey = new Map(pros.map((x) => [nameKey(x.name), x._id]));
  const list = rows.slice(0, 2000);
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    const name = String(r.lead || r.name || '').trim();
    if (!name) { skip(i, 'no lead name'); continue; }
    const p = ph(r.phone || r.mobile); const em = String(r.email || '').toLowerCase().trim();
    if (!phoneOk(r.phone)) { skip(i, `phone "${r.phone}" is not a number`); continue; }
    if (!phoneOk(r.mobile)) { skip(i, `mobile "${r.mobile}" is not a number`); continue; }
    if (!emailOk(em)) { skip(i, `email "${r.email}" is not valid`); continue; }
    if ((p && seenPh.has(p)) || (em && seenEm.has(em))) { skip(i, 'a lead with this phone or email already exists'); continue; }
    const sp = users.find((u) => u.name.toLowerCase() === String(r.salesperson || '').toLowerCase().trim());
    let prospect = '';
    const coName = String(r.company || '').trim();
    if (coName) {
      prospect = byKey.get(nameKey(coName));
      if (!prospect) {
        const body = { type: 'Company', name: coName, city: r.city || '', state: r.state || '', phone: r.phone || r.mobile || '', email: em, contacts: r.contact ? [{ kind: 'Contact', name: r.contact, email: em, phone: r.phone || '', mobile: r.mobile || '', isDefault: true }] : [] };
        try { prospect = (await createProspect(body, user.id))._id; prospectsMade++; } catch (e) {
          // same phone / email as another prospect: link that one instead of making a duplicate
          const { dup } = await prospectDup(body); prospect = dup ? dup._id : '';
        }
        if (prospect) byKey.set(nameKey(coName), prospect);
      }
    }
    if (r.city) await learnCity(r.city, r.state, user.id);
    await createLead({ name, prospect: prospect ? String(prospect) : '', contactName: r.contact || '', email: em, phone: r.phone || '', mobile: r.mobile || '', city: r.city || '', state: r.state || '', source: r.source || 'Excel Upload', campaign: r.campaign || '', salesperson: sp ? String(sp._id) : '' }, user, { quiet: true });
    if (p) seenPh.add(p); if (em) seenEm.add(em);
    created++;
  }
  return { created, skipped, reasons, prospects: prospectsMade };
};

// next lead number, shown on a new (unsaved) lead like the mockup
const nextLeadCode = async () => generateCode(CrmLead, 'LD', 'leadCode', 'yyyyMM');

// shared with the opportunity service
const _h = { esc, isId, PRI, pickLead, LEAD_FIELDS, USER_REFS, PROSPECT_REFS, QUIET, refName, show, teamOf, userName, by, similarOf, checkPresales, checkPhone, nameKey, phoneKey, similarName, digits };

module.exports = {
  _h, nextLeadCode, mergeSelected,
  listUsers, getMasters, updateMaster, setSalespersonTeam, saveCity, removeCity, setPeople,
  listProspects, createProspect, updateProspect, checkProspect, mergeProspects,
  getLeads, getLeadById, createLead, updateLead, addTimeline, saveActivity, completeActivity,
  markLost, restoreLead, setArchived, duplicateLead, getSimilar, mergeLeads, importLeads,
};
