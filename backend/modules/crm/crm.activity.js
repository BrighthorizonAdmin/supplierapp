/**
 * Buvvas CRM — activities: small helpers for the Schedule Activity window, and the "Group By > Activity" list on the Leads screen.
 * The list is read only. What was done comes from the timelines (calls, messages, notes, finished activities), what is planned from the open activities.
 */
const CrmLead = require('./model/CrmLead.model');
const CrmOpportunity = require('./model/CrmOpportunity.model');
const { leadFilter, oppFilter } = require('./crm.access');

const TZ = 'Asia/Kolkata';
const ymd = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ });
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const strip = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// a note under the summary, keeping its line breaks
const noteHtml = (note) => (note ? `<br>${esc(note).replace(/\r?\n/g, '<br>')}` : '');
// "Done & Schedule Next" with a due date after today: the activity has not happened yet, so it stays planned (and is written in the timeline)
const staysPlanned = (mode, due) => (mode || 'plan') === 'plan' || (mode === 'next' && ymd(due) > ymd(new Date()));
const plannedLine = (type, due, summary, note) => `<b>${esc(type)}</b> planned for ${new Date(due).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ })}${summary && summary !== type ? `: ${esc(summary)}` : ''}${noteHtml(note)}`;

const KIND = { call: 'Call', wa: 'WhatsApp', mail: 'Email', sms: 'SMS', note: 'Note' };
// what a timeline line counts as: [type, details], or null when it is not an activity (field changes, system lines)
const readLine = (t) => {
  if (KIND[t.kind]) return [KIND[t.kind], strip(t.text)];
  if (t.kind !== 'change') return null;
  const m = /^<b>([^<]+)<\/b> done(?::\s*|(?=<br>)|$)([\s\S]*)$/.exec(t.text) || /^Completed <b>([^<]+)<\/b>(?: · )?([\s\S]*)$/.exec(t.text);
  return m ? [strip(m[1]), strip(m[2].replace(/^<br>/, '').replace(/<br>/g, ' · '))] : null;
};

/**
 * own scope: only the person's own activities; team: everyone in the sales team; all (CRM admin): everybody's.
 * days: how far back finished activities go (0 = everything). Planned ones are always included.
 */
const activityList = async (u, { days = 30, leads = true, opps = true } = {}) => {
  const n = Math.max(0, Number(days) || 0);
  const from = n ? new Date(Date.now() - n * 864e5) : null;
  const pick = 'name salesperson timeline activities converted';
  const pop = [{ path: 'activities.assignedTo', select: 'name' }, { path: 'salesperson', select: 'name' }];
  const [ls, os] = await Promise.all([
    leads ? CrmLead.find(leadFilter(u)).select(`leadCode ${pick}`).populate(pop).sort({ createdAt: -1 }).limit(5000).lean() : [],
    opps ? CrmOpportunity.find(u.all ? {} : oppFilter(u)).select(`oppCode ${pick}`).populate(pop).sort({ createdAt: -1 }).limit(5000).lean() : [],
  ]);
  const maySee = (id) => !!id && (u.all || (u.ids || [String(u.id)]).includes(id));
  const today = ymd(new Date());
  const seen = new Set(); // a converted lead's history is copied to its opportunity: count it once
  const rows = [];
  const add = (r, kind) => {
    const rec = { kind, id: r._id, code: r.leadCode || r.oppCode, name: r.name };
    (r.timeline || []).forEach((t) => {
      const by = t.by ? String(t.by) : '';
      if (!maySee(by) || (from && new Date(t.at) < from)) return;
      const a = readLine(t); if (!a) return;
      const key = `${by}|${+new Date(t.at)}|${t.text}`;
      if (seen.has(key)) return; seen.add(key);
      rows.push({ id: String(t._id), rec, who: { id: by, name: t.byName || '' }, type: a[0], text: a[1], at: t.at, state: 'done' });
    });
    (r.activities || []).forEach((a) => {
      if (a.done || r.converted) return; // a converted lead's open activities moved to its opportunity
      const p = a.assignedTo || r.salesperson; const id = p ? String(p._id) : '';
      if (!maySee(id)) return;
      rows.push({ id: String(a._id), rec, who: { id, name: p.name || '' }, type: a.type, text: [a.summary !== a.type && a.summary, a.note].filter(Boolean).join(' · '), at: a.due, state: ymd(a.due) < today ? 'late' : 'planned' });
    });
  };
  ls.forEach((l) => add(l, 'lead')); os.forEach((o) => add(o, 'opp'));
  rows.sort((a, b) => new Date(b.at) - new Date(a.at));
  return rows;
};

module.exports = { staysPlanned, plannedLine, noteHtml, activityList };
