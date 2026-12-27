/**
 * Buvvas CRM — data for the Dashboard, Follow-ups, Inbox, Calls, Team performance, Activity and Lead sources screens.
 * Everything is worked out from the CRM's own leads and opportunities (read only). Users are only read.
 */
const CrmLead = require('./model/CrmLead.model');
const CrmOpportunity = require('./model/CrmOpportunity.model');
const User = require('../auth/model/User.model');
const { leadVisible, oppVisible } = require('./crm.access');
const { getTargets } = require('./crm.automation');

const strip = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const day0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

const insights = async (u) => {
  const [allLeads, allOpps, allUsers] = await Promise.all([
    CrmLead.find({}).select('leadCode name source campaign stage priority salesperson presales1 presales2 activities timeline lost archived converted assignedAt startedAt receivedAt createdAt contactName phone')
      .populate('salesperson', 'name').populate('activities.assignedTo', 'name').sort({ createdAt: -1 }).limit(3000).lean(),
    CrmOpportunity.find({}).select('oppCode name source stage priority salesperson presales1 presales2 followers activities timeline expectedRevenue wonLostDate createdAt contactName phone')
      .populate('salesperson', 'name').populate('activities.assignedTo', 'name').sort({ createdAt: -1 }).limit(3000).lean(),
    User.find({ isActive: { $ne: false } }).select('name role').lean(),
  ]);
  const leads = allLeads.filter((l) => leadVisible(l, u)); // new-style roles: own / presales / team leads
  // same privacy as the opportunity list: non-managers only see their own opportunities' details
  const rid = (v) => String((v && v._id) || v || '');
  const opps = allOpps.filter((o) => oppVisible(o, u));
  // people table: everyone for admins, the sales team for team leads, only themselves for salespeople
  const users = !u || u.all ? allUsers : allUsers.filter((p) => u.ids.includes(String(p._id)));
  const recs = [
    ...leads.map((l) => ({ kind: 'lead', id: l._id, code: l.leadCode, name: l.name, src: l.source, x: l })),
    ...opps.map((o) => ({ kind: 'opp', id: o._id, code: o.oppCode, name: o.name, src: o.source, x: o })),
  ];

  // follow-ups (planned activities), open and done
  const tasks = [];
  recs.forEach((r) => (r.x.activities || []).forEach((a) => tasks.push({
    _id: a._id, rec: { kind: r.kind, id: r.id, code: r.code, name: r.name }, priority: r.x.priority || 0, type: a.type, summary: a.summary, due: a.due,
    owner: (a.assignedTo && a.assignedTo.name) || (r.x.salesperson && r.x.salesperson.name) || '', done: !!a.done, doneAt: a.doneAt,
  })));
  tasks.sort((a, b) => new Date(a.due) - new Date(b.due));

  // every timeline entry, newest first
  const feed = [];
  recs.forEach((r) => (r.x.timeline || []).forEach((t) => feed.push({ rec: { kind: r.kind, id: r.id, code: r.code, name: r.name }, kind: t.kind, who: t.byName || 'System', by: t.by ? String(t.by) : '', at: t.at, text: strip(t.text) })));
  feed.sort((a, b) => new Date(b.at) - new Date(a.at));

  // per person
  const t0 = day0();
  const tg = (await getTargets()).targets; // this month's sales target per salesperson (Masters → Targets)
  const people = users.map((p) => {
    const id = String(p._id);
    const myLeads = leads.filter((l) => rid(l.salesperson) === id);
    const myOpps = opps.filter((o) => rid(o.salesperson) === id);
    const mine = feed.filter((f) => f.by === id);
    const resp = myLeads.filter((l) => l.assignedAt && l.startedAt).map((l) => (new Date(l.startedAt) - new Date(l.assignedAt)) / 60000);
    const today = mine.filter((f) => new Date(f.at) >= t0);
    const won = myOpps.filter((o) => o.stage === 'Won');
    const open = myOpps.filter((o) => o.stage !== 'Won' && o.stage !== 'Lost');
    const myTasks = tasks.filter((t) => t.owner === p.name);
    const dueDone = myTasks.filter((t) => t.done);
    return {
      _id: id, name: p.name, role: p.role, target: tg[id] || 0,
      soldMonth: won.filter((o) => o.wonLostDate && new Date(o.wonLostDate) >= new Date(t0.getFullYear(), t0.getMonth(), 1)).reduce((a, o) => a + (o.expectedRevenue || 0), 0),
      leads: myLeads.length, contacted: myLeads.filter((l) => l.startedAt).length, opps: myOpps.length, orders: won.length,
      sold: won.reduce((a, o) => a + (o.expectedRevenue || 0), 0), pipeline: open.reduce((a, o) => a + (o.expectedRevenue || 0), 0),
      calls: mine.filter((f) => f.kind === 'call').length, wa: mine.filter((f) => f.kind === 'wa').length, mails: mine.filter((f) => f.kind === 'mail').length,
      sms: mine.filter((f) => f.kind === 'sms').length, notes: mine.filter((f) => f.kind === 'note').length,
      resp: resp.length ? Math.round(resp.reduce((a, b) => a + b, 0) / resp.length) : null,
      fuDone: dueDone.length, fuOpen: myTasks.filter((t) => !t.done).length,
      fuLate: myTasks.filter((t) => !t.done && new Date(t.due) < t0).length,
      today: { first: today.length ? today[today.length - 1].at : null, last: today.length ? today[0].at : null, calls: today.filter((f) => f.kind === 'call').length, msgs: today.filter((f) => ['wa', 'mail', 'sms'].includes(f.kind)).length, changes: today.filter((f) => f.kind === 'change').length },
    };
  });

  // sources
  const sources = {};
  leads.forEach((l) => { const s = l.source || 'Not set'; sources[s] = sources[s] || { leads: 0, month: 0, converted: 0, last: null }; sources[s].leads++; if (l.converted) sources[s].converted++; if (new Date(l.createdAt) >= new Date(t0.getFullYear(), t0.getMonth(), 1)) sources[s].month++; if (!sources[s].last || new Date(l.createdAt) > new Date(sources[s].last)) sources[s].last = l.createdAt; });

  const openLeads = leads.filter((l) => !l.lost && !l.archived && !l.converted);
  const notStarted = openLeads.filter((l) => l.salesperson && l.assignedAt && !l.startedAt && Date.now() - new Date(l.assignedAt) >= 4 * 60000);
  const monthStart = new Date(t0.getFullYear(), t0.getMonth(), 1);
  const wonMonth = opps.filter((o) => o.stage === 'Won' && o.wonLostDate && new Date(o.wonLostDate) >= monthStart);
  const contacted = leads.filter((l) => l.assignedAt && l.startedAt);
  const within4 = contacted.filter((l) => new Date(l.startedAt) - new Date(l.assignedAt) <= 4 * 60000).length;

  return {
    scope: u ? u.scope : 'all', ids: u ? u.ids : [],
    kpi: {
      newToday: leads.filter((l) => new Date(l.createdAt) >= t0).length,
      newTodayBySource: Object.entries(leads.filter((l) => new Date(l.createdAt) >= t0).reduce((a, l) => { const s = l.source || 'Other'; a[s] = (a[s] || 0) + 1; return a; }, {})),
      notStarted: notStarted.map((l) => ({ id: l._id, code: l.leadCode, name: l.name, sp: l.salesperson && l.salesperson.name, assignedAt: l.assignedAt, src: l.source })),
      openPipeline: opps.filter((o) => o.stage !== 'Won' && o.stage !== 'Lost').reduce((a, o) => a + (o.expectedRevenue || 0), 0),
      openOpps: opps.filter((o) => o.stage !== 'Won' && o.stage !== 'Lost').length,
      openLeads: openLeads.length,
      wonMonth: wonMonth.reduce((a, o) => a + (o.expectedRevenue || 0), 0), wonMonthCount: wonMonth.length,
      within4Pct: contacted.length ? Math.round((within4 / contacted.length) * 100) : null,
    },
    tasks: tasks.slice(0, 1000),
    feed: feed.slice(0, 300),
    people,
    sources,
  };
};

module.exports = { insights };
