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
const { DEFAULT_MASTERS } = require('./crm.defaults');
const { AppError } = require('../../middlewares/error.middleware');
const { generateCode } = require('../../utils/autoCode');
const { leadVisible, leadFilter } = require('./crm.access');
const auto = require('./crm.automation');

const { CRM_STAGES } = CrmLead;
const rx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isId = (v) => mongoose.Types.ObjectId.isValid(v) && String(v).length === 24;
const PRI = ['', 'Low', 'Medium', 'High'];
const SP_TEAMS = 'Salesperson Teams';

const LEAD_POPULATE = [
  { path: 'prospect', populate: { path: 'company', select: 'name street street2 city state pin country gstin contacts' } },
  { path: 'referredBy', select: 'code name' },
  { path: 'salesperson', select: 'name email' },
  { path: 'presales1', select: 'name email' },
  { path: 'presales2', select: 'name email' },
  { path: 'generatedBy', select: 'name email' },
  { path: 'createdBy', select: 'name email' },
  { path: 'activities.assignedTo', select: 'name email' },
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
  const missing = [...Object.keys(DEFAULT_MASTERS), SP_TEAMS].filter((c) => !have.has(c));
  if (missing.length) {
    await CrmMaster.insertMany(missing.map((category) => ({ category, values: DEFAULT_MASTERS[category] || [], map: {} })), { ordered: false }).catch(() => {});
    return getMasters();
  }
  const out = { lists: {}, salespersonTeams: {} };
  docs.forEach((d) => { if (d.category === SP_TEAMS) out.salespersonTeams = d.map || {}; else if (!String(d.category).startsWith('_')) out.lists[d.category] = d.values; });
  return out;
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
  'priceList', 'notes', 'about', 'stores', 'turnover', 'established', 'employees', 'swCurrent', 'swPast', 'msmeStatus', 'msmeType', 'msmeNo', 'contacts'];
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
  if (Array.isArray(out.productLines)) out.productLines = out.productLines.map(String);
  if (Array.isArray(out.contacts)) out.contacts = out.contacts.filter((c) => c && c.name).slice(0, 100);
  return { out, unset };
};

const listProspects = async (query = {}) => {
  const match = {};
  if (query.type) match.type = query.type;
  if (query.search) {
    const r = { $regex: rx(query.search), $options: 'i' };
    match.$or = [{ name: r }, { city: r }, { gstin: r }, { phone: r }, { code: r }];
  }
  return CrmProspect.find(match).populate('company', 'name street city state pin gstin contacts').sort({ createdAt: 1 }).lean();
};

const createProspect = async (data, userId) => {
  const { out } = pickProspect(data);
  if (!out.name || !String(out.name).trim()) throw new AppError('Enter the name', 400);
  out.code = await generateCode(CrmProspect, 'P', 'code', 'yyyyMM');
  out.createdBy = userId;
  const doc = await CrmProspect.create(out);
  return CrmProspect.findById(doc._id).populate('company', 'name street city state pin gstin contacts').lean();
};

const updateProspect = async (id, data) => {
  if (!isId(id)) throw new AppError('Prospect not found', 404);
  const { out, unset } = pickProspect(data);
  const doc = await CrmProspect.findByIdAndUpdate(id, { $set: out, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { returnDocument: 'after', runValidators: true })
    .populate('company', 'name street city state pin gstin contacts').lean();
  if (!doc) throw new AppError('Prospect not found', 404);
  return doc;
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
    set[k] = v;
  });
  return { set, unset };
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
  const lead = await CrmLead.create(set);
  return quiet ? lead : getLeadById(lead._id);
};

const updateLead = async (id, data, user) => {
  const lead = await findLead(id, user);
  const { set, unset } = pickLead(data);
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
  // Prospect chosen: contact name fills from the prospect when empty.
  if (set.prospect && String(set.prospect) !== String(lead.prospect || '') && !lead.contactName && set.contactName === undefined) {
    const p = await CrmProspect.findById(set.prospect).populate('company', 'contacts').lean();
    const c = p && (p.type === 'Company' ? p : p.company);
    if (p && p.type === 'Individual') set.contactName = p.name;
    else if (c && c.contacts && c.contacts[0] && c.contacts[0].name) set.contactName = c.contacts[0].name;
  }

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
  let created = 0; let skipped = 0;
  for (const r of rows.slice(0, 2000)) {
    const name = String(r.lead || r.name || '').trim();
    if (!name) { skipped++; continue; }
    const p = ph(r.phone); const em = String(r.email || '').toLowerCase().trim();
    if ((p && seenPh.has(p)) || (em && seenEm.has(em))) { skipped++; continue; }
    const sp = users.find((u) => u.name.toLowerCase() === String(r.salesperson || '').toLowerCase().trim());
    await createLead({ name, contactName: r.contact || '', email: em, phone: r.phone || '', city: r.city || '', source: r.source || 'Excel Upload', campaign: r.campaign || '', salesperson: sp ? String(sp._id) : '' }, user, { quiet: true });
    if (p) seenPh.add(p); if (em) seenEm.add(em);
    created++;
  }
  return { created, skipped };
};

// next lead number, shown on a new (unsaved) lead like the mockup
const nextLeadCode = async () => generateCode(CrmLead, 'LD', 'leadCode', 'yyyyMM');

// shared with the opportunity service
const _h = { esc, isId, PRI, pickLead, LEAD_FIELDS, USER_REFS, PROSPECT_REFS, QUIET, refName, show, teamOf, userName, by, similarOf };

module.exports = {
  _h, nextLeadCode, mergeSelected,
  listUsers, getMasters, updateMaster, setSalespersonTeam,
  listProspects, createProspect, updateProspect,
  getLeads, getLeadById, createLead, updateLead, addTimeline, saveActivity, completeActivity,
  markLost, restoreLead, setArchived, duplicateLead, getSimilar, mergeLeads, importLeads,
};
