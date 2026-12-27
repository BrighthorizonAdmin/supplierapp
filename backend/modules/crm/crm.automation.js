/**
 * Buvvas CRM — automation (tracker CRM-016, 029, 032, 037, 054):
 *  1. Round-robin lead assignment: a new lead without a salesperson goes to the next salesperson in rotation
 *     (same Sales Team when the lead has one, otherwise everyone in Masters → Salesperson with a team). On/off in Masters.
 *  2. Follow-up reminders: bell notification 15 min before a planned activity is due, and once when it becomes overdue.
 *  3. @mentions in notes: the mentioned people get a bell notification.
 *  4. Website enquiries → CRM leads: new enquiries from the website (Get a quote / consultation forms) become CRM leads.
 *     Only READS the supplier's website enquiries; never changes them.
 *  5. Sales targets: one monthly target per salesperson (Masters → Targets), used by Team performance.
 *
 * Settings live in the CRM's own masters collection under names starting with "_" (hidden from the dropdown lists).
 */
const mongoose = require('mongoose');
const CrmMaster = require('./model/CrmMaster.model');
const CrmLead = require('./model/CrmLead.model');
const CrmOpportunity = require('./model/CrmOpportunity.model');
const CrmQuotation = require('./model/CrmQuotation.model');
const CrmInvoice = require('./model/CrmInvoice.model');
const CrmReminder = require('./model/CrmReminder.model');
const User = require('../auth/model/User.model');
const notificationService = require('../notifications/notification.service');
const { AppError } = require('../../middlewares/error.middleware');
const logger = require('../../utils/logger');

const SP_TEAMS = 'Salesperson Teams';
const K_ASSIGN = '_Lead Assignment';
const K_TARGETS = '_Sales Targets';
const K_WEB = '_Website Sync';
const isId = (v) => mongoose.Types.ObjectId.isValid(String(v || ''));
const notify = (o) => notificationService.create(o).catch(() => {});

const getDoc = async (category) => (await CrmMaster.findOne({ category }).lean()) || { map: {} };
const saveMap = (category, map, userId) => CrmMaster.updateOne({ category }, { $set: { map, ...(userId ? { updatedBy: userId } : {}) } }, { upsert: true });

/* ───────── 1. round-robin assignment ───────── */

const getAssign = async () => {
  const m = (await getDoc(K_ASSIGN)).map || {};
  return { enabled: m.enabled !== false, last: m.last || {} };
};
const setAssign = async ({ enabled }, userId) => {
  const cur = await getAssign();
  await saveMap(K_ASSIGN, { ...cur, enabled: !!enabled }, userId);
  return { enabled: !!enabled };
};

// next salesperson in rotation (null when switched off or nobody is set up)
const nextSalesperson = async (team) => {
  const cfg = await getAssign();
  if (!cfg.enabled) return null;
  const map = (await getDoc(SP_TEAMS)).map || {};
  // only real salespeople: ticked in Masters → Salesperson (when that list is set) and with CRM access.
  // Someone without CRM access (e.g. Support) never receives a lead; with nobody eligible the lead stays unassigned.
  const ticked = (((await getDoc('People Lists')).map || {}).salesperson || []).map(String);
  const { crmRoleSet, hasCrm } = require('./crm.access');
  const roles = await crmRoleSet();
  const eligible = async (ids) => {
    const list = ids.filter(isId).filter((id) => !ticked.length || ticked.includes(String(id)));
    if (!list.length) return [];
    const us = await User.find({ _id: { $in: list }, isActive: { $ne: false } }).select('name role').sort({ name: 1 }).lean();
    return us.filter((u) => hasCrm(u, roles));
  };
  let users = await eligible(Object.keys(map).filter((id) => map[id] && (!team || map[id] === team)));
  if (!users.length && team) users = await eligible(Object.keys(map).filter((id) => map[id])); // team has nobody: use everyone
  if (!users.length) return null;
  const key = team || '*';
  const i = users.findIndex((u) => String(u._id) === String(cfg.last[key] || ''));
  const pick = users[(i + 1) % users.length];
  await saveMap(K_ASSIGN, { enabled: true, last: { ...cfg.last, [key]: String(pick._id) } });
  return { id: String(pick._id), name: pick.name, team: map[String(pick._id)] || '' };
};

/* ───────── 3. @mentions ───────── */

// users named in a note as "@Full Name" (the note box inserts the full name); returns [{_id, name}]
const mentionedUsers = async (text, ids) => {
  const list = (Array.isArray(ids) ? ids : []).filter(isId).slice(0, 20);
  if (!list.length) return [];
  const users = await User.find({ _id: { $in: list }, isActive: { $ne: false } }).select('name').lean();
  return users.filter((u) => String(text || '').includes(`@${u.name}`));
};
// bold the mentioned names in the saved (already escaped) note html
const markMentions = (html, users) => users.reduce((h, u) => h.split(`@${u.name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}`).join(`<b style="color:var(--acc)">@${u.name}</b>`), html);
const notifyMentions = async (users, by, rec) => {
  for (const u of users) {
    if (String(u._id) === String(by.id)) continue;
    await notify({
      recipientId: u._id,
      title: `${by.name || 'Someone'} mentioned you`,
      message: `${by.name || 'Someone'} mentioned you in a note on ${rec.code ? `${rec.code} · ` : ''}"${rec.name}".`,
      type: 'info',
      relatedEntity: { entityType: rec.type, entityId: rec.id },
      createdBy: by.id,
    });
  }
};

// one bell notification to one person about a CRM record (hand-over, tag)
const notifyUser = async (to, { title, message }, by, rec) => notify({
  recipientId: to, title, message, type: 'info',
  relatedEntity: { entityType: rec.type, entityId: rec.id },
  createdBy: by.id,
});

/* ───────── 2. follow-up reminders ───────── */

const SOON_MIN = 15;
const LATE_WINDOW_H = 48; // never alert about activities that were already overdue long before this was switched on
// date-only activities (saved as midnight UTC from a date picker) count as "due that whole day"
const allDay = (d) => d.getUTCHours() === 0 && d.getUTCMinutes() === 0;
const once = async (key) => {
  try { await CrmReminder.create({ key }); return true; } catch (e) { return false; } // duplicate key = already sent
};
const SOURCES = [
  { M: CrmLead, type: 'CrmLead', code: 'leadCode', label: 'lead', q: { lost: { $ne: true }, archived: { $ne: true }, converted: { $exists: false } } },
  { M: CrmOpportunity, type: 'CrmOpportunity', code: 'oppCode', label: 'opportunity', q: { lost: { $ne: true } } },
  { M: CrmQuotation, type: 'CrmQuotation', code: 'number', label: 'quotation', q: {} },
  { M: CrmInvoice, type: 'CrmInvoice', code: 'number', label: 'invoice', q: {} },
];
const remind = async () => {
  const now = Date.now();
  const from = new Date(now - LATE_WINDOW_H * 3600000 - 24 * 3600000);
  const to = new Date(now + SOON_MIN * 60000);
  for (const s of SOURCES) {
    const recs = await s.M.find({ ...s.q, activities: { $elemMatch: { done: { $ne: true }, due: { $gte: from, $lte: to } } } })
      .select(`${s.code} name customerName salesperson activities`).limit(500).lean();
    for (const r of recs) {
      for (const a of r.activities || []) {
        if (a.done || !a.due) continue;
        const due = new Date(a.due);
        const day = allDay(due);
        const lateAt = day ? due.getTime() + 24 * 3600000 : due.getTime();
        const who = a.assignedTo || r.salesperson;
        if (!who) continue;
        const name = r.name || r.customerName || r[s.code] || '';
        const what = `${a.type}${a.summary && a.summary !== a.type ? `: ${a.summary}` : ''}`;
        const rel = { entityType: s.type, entityId: r._id };
        if (now >= lateAt) {
          if (now - lateAt > LATE_WINDOW_H * 3600000) continue;
          if (await once(`late:${a._id}`)) {
            await notify({ recipientId: who, title: `Follow-up overdue: ${r[s.code] || name}`, message: `${what} on ${s.label} "${name}" is overdue.`, type: 'error', relatedEntity: rel });
          }
        } else if (day ? now >= due.getTime() : due.getTime() - now <= SOON_MIN * 60000) {
          if (await once(`soon:${a._id}`)) {
            const mins = Math.max(0, Math.round((due.getTime() - now) / 60000));
            await notify({ recipientId: who, title: `Follow-up ${day ? 'due today' : `in ${mins} min`}: ${r[s.code] || name}`, message: `${what} on ${s.label} "${name}" is due ${day ? 'today' : `in ${mins} minutes`}.`, type: 'warning', relatedEntity: rel });
          }
        }
      }
    }
  }
};

/* ───────── 4. website enquiries → CRM leads ───────── */

const WEB_SOURCES = { get_quote_page: 'Get a quote', consultation_form: 'Consultation form', other: 'Website form' };
const syncWebsite = async () => {
  let Enq;
  try { Enq = mongoose.model('WebsiteEnquiry'); } catch (e) { Enq = require('../websiteEnquiries/model/WebsiteEnquiry.model'); }
  const doc = await getDoc(K_WEB);
  const m = doc.map || {};
  if (m.enabled === false) return;
  // first run: start from now, so old enquiries are not pulled in all at once
  if (!m.since) { await saveMap(K_WEB, { enabled: true, since: new Date().toISOString() }); return; }
  const rows = await Enq.find({ createdAt: { $gt: new Date(m.since) }, source: { $in: Object.keys(WEB_SOURCES) } }).sort({ createdAt: 1 }).limit(50).lean();
  if (!rows.length) return;
  const svc = require('./crm.service');
  const sys = { id: null, name: 'Website' };
  let since = m.since;
  for (const e of rows) {
    since = new Date(e.createdAt).toISOString();
    const key = `web:${e._id}`;
    if (await CrmLead.exists({ extRef: key })) continue;
    if (!(await once(key))) continue; // claimed by another server process already
    try {
      const lead = await svc.createLead({
        name: `${e.name}${e.businessType ? ` · ${e.businessType}` : ''}`.slice(0, 200),
        contactName: e.name, phone: e.mobile, email: e.email || '', source: 'Website',
        campaign: WEB_SOURCES[e.source] || 'Website form', notes: e.message || '',
      }, sys, { quiet: true, via: 'Website form' });
      await CrmLead.updateOne({ _id: lead._id }, { $set: { extRef: key } });
    } catch (err) { logger.error(`CRM website lead ${e.enquiryNumber || e._id} not created: ${err.message}`); }
  }
  await saveMap(K_WEB, { ...m, since });
};

/* ───────── 5. sales targets ───────── */

const monthKey = (v) => { const s = String(v || ''); if (/^\d{4}-\d{2}$/.test(s)) return s; const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const getTargets = async (month) => { const k = monthKey(month); const m = (await getDoc(K_TARGETS)).map || {}; return { month: k, targets: m[k] || {} }; };
const setTarget = async (month, userId, amount, by) => {
  const k = monthKey(month);
  if (!/^\d{4}-\d{2}$/.test(String(month))) throw new AppError('Invalid month', 400);
  if (!isId(userId)) throw new AppError('Invalid salesperson', 400);
  const n = Number(amount);
  if (amount !== '' && amount != null && (!Number.isFinite(n) || n < 0)) throw new AppError('Target must be 0 or more', 400);
  const m = (await getDoc(K_TARGETS)).map || {};
  const cur = { ...(m[k] || {}) };
  if (amount === '' || amount == null || n === 0) delete cur[userId]; else cur[userId] = Math.round(n);
  await saveMap(K_TARGETS, { ...m, [k]: cur }, by);
  return { month: k, targets: cur };
};

/* Target vs achieved. Achieved = opportunities moved to Won in that month by the salesperson. Value of a won deal:
 * the confirmed Sales Order's amount before GST when it was won through a Sales Order, else the Expected Revenue. */
const monthRange = (k) => { const [y, m] = k.split('-').map(Number); return [new Date(y, m - 1, 1), new Date(y, m, 1)]; };
const wonIn = async (from, to, userId) => {
  const q = { stage: 'Won', wonLostDate: { $gte: from, $lt: to } };
  if (userId) q.salesperson = userId;
  const rows = await CrmOpportunity.find(q).select('oppCode name salesperson expectedRevenue wonLostDate wonByQuote').populate('wonByQuote', 'number untaxed total').lean();
  return rows.map((o) => ({ _id: o._id, oppCode: o.oppCode, name: o.name, salesperson: String(o.salesperson || ''), at: o.wonLostDate,
    order: o.wonByQuote ? o.wonByQuote.number : '', value: Math.round(o.wonByQuote ? (o.wonByQuote.untaxed || 0) : (o.expectedRevenue || 0)) }));
};
const pctOf = (a, t) => (t > 0 ? Math.round((a / t) * 1000) / 10 : null);
// Monthly tab: every salesperson with that month's target, achieved value and the deals behind it
const targetReport = async (month) => {
  const k = monthKey(month);
  const tg = ((await getDoc(K_TARGETS)).map || {})[k] || {};
  const [from, to] = monthRange(k);
  const deals = await wonIn(from, to);
  const by = {};
  deals.forEach((d) => { (by[d.salesperson] = by[d.salesperson] || []).push(d); });
  const ids = [...new Set([...Object.keys(tg), ...Object.keys(by)])];
  const rows = ids.map((id) => { const ds = by[id] || []; const a = ds.reduce((s, d) => s + d.value, 0); return { user: id, target: tg[id] || 0, achieved: a, deals: ds.length, pct: pctOf(a, tg[id] || 0), wins: ds }; });
  const T = rows.reduce((s, r) => s + r.target, 0); const A = rows.reduce((s, r) => s + r.achieved, 0);
  return { month: k, rows, total: { target: T, achieved: A, deals: deals.length, pct: pctOf(A, T) } };
};
// Performance tab: one salesperson, month by month for a year (up to this month when it is the current year)
const personYear = async (userId, year) => {
  if (!isId(userId)) throw new AppError('Invalid salesperson', 400);
  const now = new Date();
  const y = /^\d{4}$/.test(String(year)) ? Number(year) : now.getFullYear();
  if (y > now.getFullYear()) throw new AppError('That year has not started yet', 400);
  const last = y === now.getFullYear() ? now.getMonth() : 11;
  const all = (await getDoc(K_TARGETS)).map || {};
  const deals = await wonIn(new Date(y, 0, 1), new Date(y, last + 1, 1), userId);
  let cT = 0; let cA = 0;
  const months = [];
  for (let m = 0; m <= last; m += 1) {
    const k = `${y}-${String(m + 1).padStart(2, '0')}`;
    const t = (all[k] || {})[String(userId)] || 0;
    const ds = deals.filter((d) => new Date(d.at).getMonth() === m);
    const a = ds.reduce((s, d) => s + d.value, 0);
    cT += t; cA += a;
    months.push({ month: k, target: t, achieved: a, deals: ds.length, pct: pctOf(a, t), cumTarget: cT, cumAchieved: cA, wins: ds });
  }
  const met = months.filter((x) => x.target > 0 && x.achieved >= x.target).length;
  const withT = months.filter((x) => x.target > 0).length;
  const best = months.reduce((b, x) => (x.achieved > (b ? b.achieved : 0) ? x : b), null);
  return { user: String(userId), year: y, upTo: months.length ? months[months.length - 1].month : null, months,
    total: { target: cT, achieved: cA, deals: deals.length, pct: pctOf(cA, cT), monthsMet: met, monthsWithTarget: withT, best: best ? best.month : null } };
};

/* ───────── timer ───────── */

let timer = null; let busy = false;
const tick = async () => {
  if (busy || mongoose.connection.readyState !== 1) return;
  busy = true;
  try { await remind(); } catch (e) { logger.error(`CRM reminders failed: ${e.message}`); }
  try { await syncWebsite(); } catch (e) { logger.error(`CRM website sync failed: ${e.message}`); }
  busy = false;
};
const startAutomation = () => {
  if (timer) return;
  timer = setInterval(tick, 60 * 1000);
  if (timer.unref) timer.unref();
};

module.exports = {
  getAssign, setAssign, nextSalesperson, mentionedUsers, markMentions, notifyMentions, notifyUser,
  remind, syncWebsite, getTargets, setTarget, targetReport, personYear, startAutomation, tick, K_ASSIGN, K_TARGETS, K_WEB,
};
