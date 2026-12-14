/**
 * Buvvas CRM — opportunities and lead → opportunity conversion (same rules and wording as the CRM mockup).
 * Reads/writes only CRM collections; the User collection is only read.
 */
const CrmLead = require('./model/CrmLead.model');
const CrmOpportunity = require('./model/CrmOpportunity.model');
const CrmProspect = require('./model/CrmProspect.model');
const User = require('../auth/model/User.model');
const { AppError } = require('../../middlewares/error.middleware');
const { generateCode } = require('../../utils/autoCode');
const { _h } = require('./crm.service');
const { mine } = require('./crm.access');
const auto = require('./crm.automation');

const { OPP_STAGES, PROB } = CrmOpportunity;
const { esc, isId, PRI, pickLead, LEAD_FIELDS, USER_REFS, PROSPECT_REFS, QUIET, refName, show, teamOf, userName, by, similarOf } = _h;
const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

const POPULATE = [
  { path: 'prospect', populate: { path: 'company', select: 'name street street2 city state pin country gstin contacts' } },
  { path: 'referredBy', select: 'code name' },
  { path: 'salesperson', select: 'name email' }, { path: 'presales1', select: 'name email' }, { path: 'presales2', select: 'name email' },
  { path: 'generatedBy', select: 'name email' }, { path: 'createdBy', select: 'name email' }, { path: 'followers', select: 'name email' },
  { path: 'activities.assignedTo', select: 'name email' }, { path: 'fromLead', select: 'leadCode name source createdAt' }, { path: 'salesBuddy', select: 'name email' },
];
const find = async (id) => { const o = isId(id) ? await CrmOpportunity.findById(id) : null; if (!o) throw new AppError('Opportunity not found', 404); return o; };
const withProb = (o) => ({ ...o, probability: PROB[o.stage] ?? 0 });

/* visibility (mockup canSee): owner, tagged people and managers (crm:all) see an opportunity in full; others see a basic card */
const rid = (v) => String((v && v._id) || v || '');
const canSee = (o, u) => !u || u.all || mine(u, o.salesperson) || (o.followers || []).some((f) => rid(f) === String(u.id));
const mask = (ph) => (ph ? `${ph.slice(0, 4)}••••• •${ph.slice(-4)}` : '');
const findFor = async (id, u) => {
  const o = await find(id);
  if (!canSee(o, u)) { const ow = await userName(o.salesperson); throw new AppError(`This lead belongs to ${ow || 'another salesperson'}. Ask your manager for access.`, 403); }
  return o;
};

/* ── list (everything the list and the pipeline need) ── */
const listOpps = async (u) => {
  const rows = await CrmOpportunity.find({})
    .select('-notes -software -sizing')
    .populate([{ path: 'prospect', select: 'name city gstin company', populate: { path: 'company', select: 'name city' } }, { path: 'salesperson', select: 'name' }])
    .sort({ createdAt: -1 }).limit(5000).lean();
  return rows.map((o) => {
    const tl = o.timeline || [];
    const last = [...tl].reverse().find((x) => x.kind === 'change' || x.kind === 'sys');
    const row = withProb({ ...o, timeline: undefined, activities: (o.activities || []).filter((a) => !a.done), messages: tl.length || 1, lastUpdate: last ? last.at : o.createdAt, lastBy: tl.length ? tl[tl.length - 1].byName : '' });
    return canSee(o, u) ? row : { ...row, locked: true, phone: mask(o.phone), mobile: '', email: '', expectedRevenue: null, requirement: '', product: '', activities: [] };
  });
};

const getOpp = async (id, u) => {
  if (!isId(id)) throw new AppError('Opportunity not found', 404);
  const o = await CrmOpportunity.findById(id).populate(POPULATE).lean();
  if (!o) throw new AppError('Opportunity not found', 404);
  if (!canSee(o, u)) return { locked: true, _id: o._id, oppCode: o.oppCode, name: o.name, city: o.city, phone: mask(o.phone), salesperson: o.salesperson, stage: o.stage, lastUpdate: o.updatedAt };
  o.timeline = (o.timeline || []).sort((a, b) => new Date(b.at) - new Date(a.at));
  o.activities = (o.activities || []).filter((a) => !a.done).sort((a, b) => new Date(a.due) - new Date(b.due));
  const ph = (x) => String(x || '').replace(/\D/g, '').slice(-10);
  o.similarCount = await CrmOpportunity.countDocuments({ _id: { $ne: o._id }, $or: [{ city: o.city || '__none__' }, ...(ph(o.phone) ? [{ phone: o.phone }] : [])] });
  return withProb(o);
};

/* ── edit: same field rules as the lead, plus the opportunity fields ── */
const OPP_FIELDS = { requirement: 'Requirement', expectedClosing: 'Expected closing', stagnant: 'Stagnant opportunity', stagnantDate: 'Last stagnant update', invoiceBranch: 'Invoice Branch', misTag: 'Sales/MIS Tag' };
const updateOpp = async (id, data, user) => {
  const o = await findFor(id, user);
  const lines = [];
  const { stage, expectedRevenue } = data;
  const rest = { ...data };
  ['stage', 'expectedRevenue', 'requirement', 'expectedClosing', 'stagnant', 'stagnantDate', 'followers', 'invoiceBranch', 'misTag', 'salesBuddy', 'wonDate'].forEach((k) => delete rest[k]);
  const { set, unset } = pickLead(rest);

  if (stage !== undefined && stage !== o.stage) {
    if (!OPP_STAGES.includes(stage) || stage === 'Lost') throw new AppError('Invalid stage', 400);
    lines.push(`Stage changed from <b>${esc(o.stage)}</b> to <b>${esc(stage)}</b>`);
    o.stage = stage;
    if (stage === 'Won') {
      // Won (requirement doc): final revenue and actual deal closing date
      const wd = data.wonDate ? new Date(data.wonDate) : new Date();
      o.wonLostDate = Number.isNaN(wd.getTime()) ? new Date() : wd; o.lost = false;
    }
  }
  if (expectedRevenue !== undefined) {
    const v = Math.max(0, Math.round(Number(String(expectedRevenue).replace(/[^\d.]/g, '')) || 0));
    if (v !== o.expectedRevenue) { lines.push(`Expected value changed from ${inr(o.expectedRevenue)} to <b>${inr(v)}</b>`); o.expectedRevenue = v; }
  }
  Object.keys(OPP_FIELDS).forEach((k) => {
    if (data[k] === undefined) return;
    let v = data[k];
    if (k === 'stagnant') v = !!v;
    if (k === 'expectedClosing' || k === 'stagnantDate') v = v ? new Date(v) : undefined;
    const ov = o.get(k);
    const fmt = (x) => (x instanceof Date ? x.toISOString().slice(0, 10) : typeof x === 'boolean' ? (x ? 'Yes' : 'No') : x);
    if (String(fmt(ov) ?? '') === String(fmt(v) ?? '')) return;
    lines.push(`<b>${OPP_FIELDS[k]}</b>: ${esc(show(fmt(ov)))} → <b>${esc(show(fmt(v)))}</b>`);
    o.set(k, v);
  });
  if (data.salesBuddy !== undefined) {
    const nv = data.salesBuddy && isId(data.salesBuddy) ? String(data.salesBuddy) : '';
    if (nv !== String(o.salesBuddy || '')) { lines.push(`<b>Sales Buddy</b>: ${esc((await userName(o.salesBuddy)) || 'None')} → <b>${esc((await userName(nv)) || 'None')}</b>`); o.salesBuddy = nv || undefined; }
  }
  if ('salesperson' in set && set.salesperson && String(set.salesperson) !== String(o.salesperson || '')) set.salesTeam = await teamOf(set.salesperson);

  for (const k of [...Object.keys(set), ...Object.keys(unset)]) {
    if (QUIET.includes(k)) continue;
    const oldV = o.get(k); const newV = k in set ? set[k] : '';
    if (k === 'priority') { if (Number(oldV || 0) !== newV) lines.push(`<b>Priority</b> set to ${newV} of 3`); continue; }
    if (k === 'actStatus') { const AS = { '': 'Automatic', planned: 'Planned', none: 'Not planned', late: 'Overdue' }; if ((oldV || '') !== newV) lines.push(`<b>Activity status</b>: ${AS[oldV || '']} → <b>${AS[newV]}</b>`); continue; }
    if (k === 'tags' || k === 'verticals') {
      const was = [...(oldV || [])];
      newV.filter((x) => !was.includes(x)).forEach((x) => lines.push(`Pipeline tag <b>${esc(x)}</b> added`));
      was.filter((x) => !newV.includes(x)).forEach((x) => lines.push(`Pipeline tag <b>${esc(x)}</b> removed`));
      continue;
    }
    if (k === 'sizing' || k === 'software') {
      Object.entries(newV).forEach(([sk, sv]) => { const ov = (oldV && oldV[sk]) || ''; if (String(ov) !== String(sv ?? '')) lines.push(`<b>${esc(sk)}</b>: ${esc(show(ov))} → <b>${esc(show(sv))}</b>`); });
      continue;
    }
    const isRef = USER_REFS.includes(k) || PROSPECT_REFS.includes(k);
    if (isRef ? String(oldV || '') === String(newV || '') : String(oldV ?? '') === String(newV ?? '')) continue;
    if (k === 'salesTeam' && 'salesperson' in set) continue;
    const from = isRef ? await refName(k, oldV) : oldV; const to = isRef ? await refName(k, newV) : newV;
    lines.push(`<b>${LEAD_FIELDS[k]}</b>: ${esc(show(from))} → <b>${esc(show(to))}</b>${k === 'salesperson' && set.salesTeam ? ` · Sales Team filled automatically: ${esc(set.salesTeam)}` : ''}`);
  }
  Object.entries(set).forEach(([k, v]) => {
    if (k === 'sizing' || k === 'software') Object.entries(v).forEach(([sk, sv]) => o.set(`${k}.${sk}`, String(sv ?? '')));
    else o.set(k, v);
  });
  Object.keys(unset).forEach((k) => o.set(k, undefined));
  lines.forEach((text) => o.timeline.push({ kind: 'change', text, ...by(user) }));
  await o.save();
  return getOpp(id, user);
};

const markLost = async (id, { reason, remarks, closingNote }, user) => {
  const o = await findFor(id, user);
  if (!reason) throw new AppError('Lost Reason is required', 400);
  o.prevStage = o.stage === 'Lost' ? o.prevStage : o.stage;
  o.lostReason = String(reason).trim(); o.lostRemarks = String(remarks || '').trim();
  o.stage = 'Lost'; o.lost = true; o.wonLostDate = new Date();
  const c = String(closingNote || '').trim();
  o.timeline.push({ kind: 'change', text: `Marked <b>Lost</b> · Lost Reason: ${esc(o.lostReason)}${o.lostRemarks ? ` · ${esc(o.lostRemarks)}` : ''}${c ? `<br>${esc(c)}` : ''}`, ...by(user) });
  await o.save();
  return getOpp(id, user);
};
const restore = async (id, user) => {
  const o = await findFor(id, user);
  const to = o.prevStage || 'Exploration';
  o.timeline.push({ kind: 'change', text: `Stage changed from <b>Lost</b> to <b>${esc(to)}</b>`, ...by(user) });
  o.stage = to; o.lost = false; o.wonLostDate = undefined;
  await o.save();
  return getOpp(id, user);
};

// Tag: give a teammate full access. Hand over to field: tag a field person who will close.
const tagUser = async (id, userId, handover, user) => {
  const o = await findFor(id, user);
  if (!isId(userId)) throw new AppError('Choose a person', 400);
  const nm = await userName(userId);
  if (!nm) throw new AppError('Person not found', 404);
  if (!o.followers.some((f) => String(f) === String(userId))) o.followers.push(userId);
  const owner = await userName(o.salesperson);
  o.timeline.push({ kind: 'change', text: handover ? `Handed over to field: <b>${esc(nm)}</b> will close. ${esc(owner || 'The owner')} stays as the generating associate for the incentive split` : `<b>${esc(nm)}</b> tagged on this lead (full access)`, ...by(user) });
  await o.save();
  return getOpp(id, user);
};

/* ── timeline + activities (same as the lead) ── */
const addTimeline = async (id, body, user) => {
  const { kind } = body;
  if (!['note', 'call', 'wa', 'mail', 'sms'].includes(kind)) throw new AppError('Unknown entry type', 400);
  const t = String(body.text || '').trim().slice(0, 5000);
  if (!t && !body.outcome) throw new AppError(kind === 'note' ? 'Write a note first' : 'Write a message first', 400);
  const o = await findFor(id, user);
  const tx = esc(t).replace(/\n/g, '<br>');
  let text;
  // attachments: file names shown as chips (mockup attRow)
  const att = (Array.isArray(body.attachments) ? body.attachments : []).slice(0, 10).map((f) => String(f).slice(0, 120));
  const attH = att.length ? `<div class="row wrap" style="gap:5px;margin-top:5px">${att.map((f) => `<span class="chip" style="background:var(--fill);color:var(--ink);padding-right:8px">${esc(f)}</span>`).join('')}</div>` : '';
  const ment = kind === 'note' ? await auto.mentionedUsers(t, body.mentions) : [];
  if (kind === 'note') text = auto.markMentions(tx, ment);
  else if (kind === 'mail') text = `<b>${esc(body.subject || 'Your enquiry with Buvvas')}</b>${body.cc ? ` <span class="sm muted">· Cc ${esc(body.cc)}</span>` : ''}<div class="muted" style="margin-top:2px">${tx}</div>${attH}`;
  else if (kind === 'call') text = body.outcome ? `Outgoing call${body.duration ? ` · ${esc(body.duration)}` : ''} · outcome <b>${esc(body.outcome)}</b>${t ? `<br>${tx}` : ''}` : tx;
  else if (kind === 'wa') text = `${body.template ? `Template "${esc(body.template)}" · ` : ''}${tx}${attH}<div class="sm muted" style="margin-top:3px">Saved to the opportunity</div>`;
  else text = `${tx}<div class="sm muted" style="margin-top:3px">Saved to the opportunity</div>`;
  o.timeline.push({ kind, text, ...by(user) });
  await o.save();
  if (ment.length) await auto.notifyMentions(ment, user, { type: 'CrmOpportunity', id: o._id, code: o.oppCode, name: o.name });
  return getOpp(id, user);
};
const saveActivity = async (id, data, user, activityId) => {
  const o = await findFor(id, user);
  if (!data.type) throw new AppError('Choose the activity type', 400);
  const due = data.due ? new Date(data.due) : new Date();
  if (Number.isNaN(due.getTime())) throw new AppError('Invalid due date', 400);
  const assignedTo = data.assignedTo && isId(data.assignedTo) ? data.assignedTo : (o.salesperson || user.id);
  const summary = String(data.summary || '').trim() || String(data.type).trim();
  if (activityId) { const a = o.activities.id(activityId); if (a) a.deleteOne(); }
  if ((data.mode || 'plan') === 'plan') o.activities.push({ type: String(data.type).trim(), due, assignedTo, summary, createdBy: user.id });
  else { const note = String(data.note || '').trim(); o.timeline.push({ kind: 'change', text: `Completed <b>${esc(data.type)}</b> · ${esc(summary)}${note ? `<br>${esc(note)}` : ''}`, ...by(user) }); }
  await o.save();
  return getOpp(id, user);
};
const completeActivity = async (id, activityId, user) => {
  const o = await findFor(id, user);
  const a = o.activities.id(activityId);
  if (!a) throw new AppError('Activity not found', 404);
  o.timeline.push({ kind: 'change', text: `Completed <b>${esc(a.type)}</b> · ${esc(a.summary || a.type)}`, ...by(user) });
  a.done = true; a.doneAt = new Date();
  await o.save();
  return getOpp(id, user);
};

/* ── convert a lead (mockup odConvertDlg / nlConvertOne) ── */
const convertCandidates = async (leadId) => {
  const lead = isId(leadId) ? await CrmLead.findById(leadId).populate({ path: 'prospect', populate: { path: 'company', select: 'name' } }).lean() : null;
  if (!lead) throw new AppError('Lead not found', 404);
  const c = lead.prospect ? (lead.prospect.type === 'Company' ? lead.prospect.name : lead.prospect.company && lead.prospect.company.name) : '';
  const ph = (x) => String(x || '').replace(/\D/g, '').slice(-10);
  const opps = (await CrmOpportunity.find({ stage: { $ne: 'Lost' } }).select('oppCode name contactName email phone stage salesperson salesTeam createdAt').populate('salesperson', 'name').lean())
    .filter((o) => (c && o.name === c) || (ph(lead.phone) && ph(o.phone) === ph(lead.phone)) || (lead.email && o.email === lead.email));
  const leads = (await similarOf(lead)).filter((x) => !x.lost && !x.archived && !x.converted);
  return { opps, leads };
};

const COPY = ['prospect', 'intRef', 'website', 'language', 'city', 'state', 'contactName', 'title', 'email', 'jobPosition', 'phone', 'mobile', 'presales1', 'presales2',
  'dealType', 'product', 'brand', 'referredBy', 'priority', 'tags', 'nature', 'industry', 'verticals', 'userReq', 'territory', 'generatedBy', 'source', 'notes', 'campaign',
  'medium', 'srcRef', 'sizing', 'software', 'createdBy'];
const convertLead = async (leadId, { mode, salesperson, mergeInto, mergeLeads }, user) => {
  const lead = isId(leadId) ? await CrmLead.findById(leadId).populate({ path: 'prospect', populate: { path: 'company', select: 'name' } }) : null;
  if (!lead) throw new AppError('Lead not found', 404);
  if (lead.converted) throw new AppError('This lead is already converted', 400);
  if (lead.stage !== 'Interested') throw new AppError('Only an Interested lead is converted to an opportunity', 400);
  let opp;
  if (mode === 'merge' && mergeInto) {
    opp = await findFor(mergeInto, user);
    opp.timeline.push({ kind: 'change', text: `Lead <b>${esc(lead.leadCode)}</b> (${esc(lead.name)}) merged into this opportunity`, ...by(user) });
    await opp.save();
    lead.timeline.push({ kind: 'change', text: `Merged into opportunity <b>${esc(opp.oppCode)}</b>`, ...by(user) });
  } else {
    const c = lead.prospect ? (lead.prospect.type === 'Company' ? lead.prospect.name : lead.prospect.company && lead.prospect.company.name) : '';
    const sp = salesperson && isId(salesperson) ? salesperson : lead.salesperson;
    const doc = { name: c || lead.name, requirement: lead.product, stage: lead.dealType === 'Prospect' ? 'Prospect' : 'Suspect', salesperson: sp, salesTeam: sp ? (await teamOf(sp)) || lead.salesTeam : lead.salesTeam, fromLead: lead._id };
    const lo = lead.toObject();
    COPY.forEach((k) => { if (lo[k] !== undefined) doc[k] = k === 'prospect' && lo.prospect ? lo.prospect._id : lo[k]; });
    doc.dealType = 'Prospect';
    doc.invoiceBranch = doc.salesTeam || '';
    doc.oppCode = await generateCode(CrmOpportunity, 'OP', 'oppCode', 'yyyyMM');
    doc.timeline = [{ kind: 'sys', text: `Converted from lead <b>${esc(lead.leadCode)}</b> (${esc(lead.name)}, ${esc(lead.source || 'manual entry')}). All fields and history carried over`, ...by(user) }, ...lo.timeline.map((t) => { const { _id, ...x } = t; return x; })];
    doc.activities = (lo.activities || []).filter((a) => !a.done).map((a) => { const { _id, ...x } = a; return x; });
    opp = await CrmOpportunity.create(doc);
    lead.timeline.push({ kind: 'change', text: `Converted to opportunity <b>${esc(opp.oppCode)}</b>`, ...by(user) });
  }
  lead.converted = opp._id;
  lead.closedDate = new Date();
  await lead.save();
  // other open leads of the same customer, merged into this opportunity
  const ids = (Array.isArray(mergeLeads) ? mergeLeads : []).filter((x) => isId(x) && String(x) !== String(lead._id));
  if (ids.length) {
    await CrmLead.updateMany({ _id: { $in: ids }, converted: { $exists: false } }, {
      $set: { archived: true },
      $push: { timeline: { kind: 'change', text: `Merged into the opportunity of <b>${esc(lead.name)}</b>`, ...by(user) } },
    });
  }
  return { opportunity: await getOpp(opp._id, user), merged: mode === 'merge' };
};

/* Snooze 7d (opportunity list): push the next open activity 7 days out, or plan a follow-up in 7 days */
const snooze = async (id, user) => {
  const o = await findFor(id, user);
  const open = (o.activities || []).filter((a) => !a.done).sort((a, b) => new Date(a.due) - new Date(b.due));
  const d7 = (from) => { const d = new Date(from); d.setDate(d.getDate() + 7); return d; };
  let text;
  if (open.length) { const a = open[0]; const base = new Date(a.due) > new Date() ? a.due : new Date(); a.due = d7(base); text = `Snoozed 7 days: <b>${esc(a.type)}</b> moved to ${a.due.toDateString().slice(4)}`; }
  else { const due = d7(new Date()); o.activities.push({ type: 'To-do', due, assignedTo: o.salesperson || user.id, summary: 'Follow up', createdBy: user.id }); text = `Snoozed 7 days: follow-up planned for ${due.toDateString().slice(4)}`; }
  o.timeline.push({ kind: 'change', text, ...by(user) });
  await o.save();
  return getOpp(id, user);
};

/* Add lead (mockup addLead): duplicate check on business name and phone, then a new opportunity in Suspect */
const dupCheck = async ({ name, phone }) => {
  const n = String(name || '').trim().toLowerCase();
  const p = String(phone || '').replace(/\D/g, '');
  if (n.length < 4 && p.length < 4) return null;
  const all = await CrmOpportunity.find({}).select('oppCode name city phone stage salesperson').populate('salesperson', 'name').lean();
  const d = all.find((o) => (n.length >= 4 && String(o.name).toLowerCase().includes(n)) || (p.length >= 4 && String(o.phone || '').replace(/\D/g, '').endsWith(p.slice(-Math.min(p.length, 10)))));
  return d ? { oppCode: d.oppCode, name: d.name, city: d.city, phone: mask(d.phone), stage: d.stage, owner: d.salesperson ? d.salesperson.name : 'Unassigned' } : null;
};
const createOpp = async (data, user) => {
  const name = String(data.name || '').trim(); const phone = String(data.phone || '').trim();
  if (!name || !phone) throw new AppError('Enter the business name and phone first', 400);
  const dup = await dupCheck({ name, phone });
  if (dup) throw new AppError(`This lead already exists and is owned by ${dup.owner}`, 409);
  const o = await CrmOpportunity.create({
    oppCode: await generateCode(CrmOpportunity, 'OP', 'oppCode', 'yyyyMM'),
    name, phone, contactName: String(data.contactName || '').trim() || '—', city: String(data.city || '').trim(), source: String(data.source || '').trim(),
    requirement: String(data.requirement || '').trim() || '—', product: String(data.requirement || '').trim(), stage: 'Suspect',
    salesperson: user.id, salesTeam: await teamOf(user.id), createdBy: user.id,
    timeline: [{ kind: 'sys', text: `Lead created by hand and assigned to <b>${esc(user.name || 'you')}</b>`, ...by(user) }],
  });
  return getOpp(o._id, user);
};
/* Notify owner / Ask manager for access (basic card) */
const accessRequest = async (id, kind, user) => {
  const o = await find(id);
  const ow = await userName(o.salesperson);
  o.timeline.push({ kind: 'sys', text: kind === 'ask' ? `<b>${esc(user.name)}</b> asked a manager for access to this lead` : `<b>${esc(user.name)}</b> notified the owner about an enquiry from this customer`, ...by(user) });
  await o.save();
  return { owner: ow || 'the owner' };
};

module.exports = { snooze, dupCheck, createOpp, accessRequest, listOpps, getOpp, updateOpp, markLost, restore, tagUser, addTimeline, saveActivity, completeActivity, convertCandidates, convertLead, OPP_STAGES, PROB, PRI };
