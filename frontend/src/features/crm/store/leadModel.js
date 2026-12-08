// Buvvas CRM — lead helpers, ported one-to-one from the CRM mockup (ncity, nteam, nstate, nval, odList, filters, group by, favourites).
import { iso, TODAY, MON3, fdate } from '../ui/kit';

export const LST = ['Raw', 'Details Found', 'Interested', 'Suspension'];
export const LSTONE = { Raw: '', 'Details Found': 'info', Interested: 'good', Suspension: 'warn' };
export const NSRC = { IndiaMART: ['warn', 'shopping-bag'], 'Meta Ads': ['info', 'megaphone'], 'Inbound Enquiry': ['good', 'phone-incoming'], 'Excel Upload': ['', 'file-spreadsheet'], Event: ['vio', 'calendar-days'], Website: ['', 'globe'] };
export const PRI = ['', 'Low', 'Medium', 'High'];
export const NCOLS = { product: 'Requirement', received: 'Received on', next: 'Next activity', name: 'Lead', contact: 'Contact name', email: 'Email', phone: 'Phone', city: 'City', country: 'Country', sp: 'Salesperson', team: 'Sales Team', source: 'Source', campaign: 'Campaign', stage: 'Stage', priority: 'Priority', prob: 'Probability', created: 'Created on' };

const company = (n) => { const p = n.prospect; if (!p || typeof p !== 'object') return null; return p.company && typeof p.company === 'object' ? p.company : (p.type === 'Individual' ? null : p); };
export const ncompany = (n) => { const c = company(n); return c ? c.name : ''; };
export const ncity = (n) => { const c = company(n); return n.city || (c ? c.city : '') || (n.prospect && n.prospect.city) || ''; };
export const nteam = (n) => n.salesTeam || '';
export const nsp = (n) => (n.salesperson && n.salesperson.name) || '';
export const ncreated = (n) => iso(n.createdAt);
export const nacts = (n) => (n.activities || []).map((a) => ({ t: a.type, d: iso(a.due), u: (a.assignedTo && a.assignedTo.name) || '', s: a.summary, _id: a._id }));
export const nstate = (n) => { const a = nacts(n); if (!a.length) return ''; const d = a.map((x) => x.d).sort()[0]; const T = TODAY(); return d < T ? 'late' : d === T ? 'today' : 'future'; };
export const nclosed = (n) => iso(n.closedDate) || (n.lost ? TODAY() : '');

export const nval = (n, k) => ({
  name: n.name, contact: n.contactName, email: n.email, phone: n.phone, city: ncity(n), country: 'India', sp: nsp(n), team: nteam(n), source: n.source,
  campaign: n.campaign, medium: n.medium, stage: n.stage, priority: PRI[n.priority] || '', prob: n.probability, created: ncreated(n), company: ncompany(n),
  product: n.product, received: n.receivedAt || n.createdAt || '', next: (nacts(n).map((a) => a.d).sort()[0]) || '',
  dealType: n.dealType, industry: n.industry, territory: n.territory, lostReason: n.lostReason, closed: nclosed(n), code: n.leadCode,
})[k];

// every field a custom filter / custom group can use: [key, label, type]
export const NFIELDS = [['name', 'Lead', 't'], ['code', 'Lead ID', 't'], ['contact', 'Contact name', 't'], ['email', 'Email', 't'], ['phone', 'Phone', 't'], ['company', 'Company', 't'],
  ['city', 'City', 't'], ['sp', 'Salesperson', 't'], ['team', 'Sales Team', 't'], ['stage', 'Stage', 't'], ['source', 'Source', 't'], ['campaign', 'Campaign', 't'], ['medium', 'Medium', 't'],
  ['product', 'Requirement', 't'], ['priority', 'Priority', 't'], ['dealType', 'Type of Deal', 't'], ['industry', 'Industry', 't'], ['territory', 'Sales Territory', 't'], ['lostReason', 'Lost Reason', 't'],
  ['prob', 'Probability', 'n'], ['created', 'Created on', 'd'], ['received', 'Received on', 'd'], ['next', 'Next activity', 'd'], ['closed', 'Closed on', 'd']];
export const NOPS = { t: [['has', 'contains'], ['not', 'does not contain'], ['is', 'is equal to'], ['isnt', 'is not equal to'], ['set', 'is set'], ['unset', 'is not set']],
  n: [['eq', '='], ['gt', 'greater than'], ['lt', 'less than'], ['set', 'is set'], ['unset', 'is not set']],
  d: [['on', 'is on'], ['after', 'is after'], ['before', 'is before'], ['between', 'is between'], ['set', 'is set'], ['unset', 'is not set']] };
// one custom filter rule {k, op, v, v2}
export const custOk = (n, c) => {
  const fd = NFIELDS.find((x) => x[0] === c.k); if (!fd) return true;
  let x = nval(n, c.k);
  const empty = x === undefined || x === null || x === '';
  if (c.op === 'set') return !empty;
  if (c.op === 'unset') return empty;
  if (fd[2] === 'n') { const a = Number(x) || 0, b = Number(c.v) || 0; return c.op === 'gt' ? a > b : c.op === 'lt' ? a < b : a === b; }
  if (fd[2] === 'd') { if (empty) return false; x = iso(x); return c.op === 'on' ? x === c.v : c.op === 'after' ? x > c.v : c.op === 'before' ? x < c.v : x >= (c.v || '0000') && x <= (c.v2 || '9999'); }
  const a = String(x ?? '').toLowerCase(), b = String(c.v ?? '').trim().toLowerCase();
  return c.op === 'not' ? !a.includes(b) : c.op === 'is' ? a === b : c.op === 'isnt' ? a !== b : a.includes(b);
};
export const custLabel = (c) => {
  const fd = NFIELDS.find((x) => x[0] === c.k) || [c.k, c.k, 't']; const op = (NOPS[fd[2]].find((x) => x[0] === c.op) || [c.op, c.op])[1];
  const fmt = (v) => (fd[2] === 'd' && v ? fdate(v) : v);
  return ['set', 'unset'].includes(c.op) ? `${fd[1]} ${op}` : c.op === 'between' ? `${fd[1]} between ${fmt(c.v)} and ${fmt(c.v2)}` : `${fd[1]} ${op} "${fmt(c.v)}"`;
};

/* date grouping for Group By > Creation Date / Closed Date: Year, Quarter, Month, Week, Day */
export const dpart = (s, p) => {
  if (!s) return 'None';
  const [y, m, d] = s.split('-').map(Number);
  if (p === 'year') return `${y}`;
  if (p === 'quarter') return `Q${Math.ceil(m / 3)} ${y}`;
  if (p === 'month') return `${MON3[m - 1]} ${y}`;
  if (p === 'week') {
    const dt = new Date(Date.UTC(y, m - 1, d)); const wd = (dt.getUTCDay() + 6) % 7; dt.setUTCDate(dt.getUTCDate() - wd + 3);
    const j4 = new Date(Date.UTC(dt.getUTCFullYear(), 0, 4));
    return `W${1 + Math.round(((dt - j4) / 864e5 - 3 + ((j4.getUTCDay() + 6) % 7)) / 7)} ${dt.getUTCFullYear()}`;
  }
  return fdate(s);
};
export const odv = (n, k) => { const m = /^c([rl])-(year|quarter|month|week|day)$/.exec(k); return m ? dpart(m[1] === 'r' ? ncreated(n) : nclosed(n), m[2]) : nval(n, k); };

// relative month filters (mockup used fixed "November 2026 / October 2026 / Q4 2026")
const ym = (off) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + off); return { k: iso(d).slice(0, 7), l: `${MON3[d.getMonth()]} ${d.getFullYear()}` }; };
const dateOpts = (p) => { const Y = new Date().getFullYear(); return [...[0, -1, -2].map((o) => [`${p}:m:${ym(o).k}`, ym(o).l]), ...[1, 2, 3, 4].map((q) => [`${p}:q:${Y}-${q}`, `Q${q} ${Y}`]), [`${p}:y:${Y}`, `${Y}`], [`${p}:y:${Y - 1}`, `${Y - 1}`]]; };
const dateHit = (d, key) => { if (!d) return false; const [, kind, v] = key.split(':'); if (kind === 'm') return d.startsWith(v); if (kind === 'y') return d.startsWith(v); const [y, q] = v.split('-'); const m = Number(d.slice(5, 7)); return d.startsWith(y) && Math.ceil(m / 3) === Number(q); };
export const ODFILT = () => [['my', 'My Activities'], ['unassigned', 'Unassigned'], null, ['lost', 'Lost'], null,
  ['crdate', 'Creation Date', dateOpts('cr')],
  ['cldate', 'Closed Date', dateOpts('cl')], null,
  ['late', 'Late Activities'], ['today', 'Today Activities'], ['future', 'Future Activities'], null, ['archived', 'Archived']];
export const fsections = () => { const out = []; let cur = []; ODFILT().forEach((x) => { if (!x) { if (cur.length) out.push(cur); cur = []; return; } if (x[2]) { if (cur.length) out.push(cur); out.push(x[2].map((y) => y[0])); cur = []; } else cur.push(x[0]); }); if (cur.length) out.push(cur); return out; };
const DPARTS = [['year', 'Year'], ['quarter', 'Quarter'], ['month', 'Month'], ['week', 'Week'], ['day', 'Day']];
export const ODGRP = [['sp', 'Salesperson'], ['team', 'Sales Team'], ['city', 'City'], ['country', 'Country'], ['company', 'Company'], ['campaign', 'Campaign'], ['medium', 'Medium'], ['source', 'Source'], null,
  ['gcr', 'Creation Date', DPARTS.map(([p, l]) => [`cr-${p}`, l])], ['gcl', 'Closed Date', DPARTS.map(([p, l]) => [`cl-${p}`, l])]];
export const glab = (g) => {
  if (g === 'stage') return 'Stage';
  for (const x of ODGRP) { if (!x) continue; if (x[0] === g) return x[1]; if (x[2]) { const s = x[2].find((y) => y[0] === g); if (s) return `${x[1]}: ${s[1]}`; } }
  const fd = NFIELDS.find((x) => x[0] === g); return fd ? fd[1] : g;
};
export const ODFAV = [['affil', 'Affiliated Leads', (n) => !!n.referredBy], ['unq', 'Unqualified Leads', (n) => n.stage === 'Raw'], ['calling', 'Calling Data', (n) => n.source === 'Excel Upload'],
  ['inb', 'Inbound Inquiries', (n) => n.source === 'Inbound Enquiry'], ['inbl', 'Inbound Leads', (n) => ['Inbound Enquiry', 'Website'].includes(n.source)], ['bystage', 'Leads By Stages', null],
  ['lostl', 'Lost Leads', null], ['noowner', 'New Inbound Inquiries without Partner', (n) => !n.referredBy && n.source === 'Inbound Enquiry'], ['event', 'Event Suspect Leads', (n) => n.source === 'Event']];

export function odList(leads, st, meName) {
  const f = st.f || [];
  let l = leads.filter((n) => !n.converted);
  // Archived / Lost switch the list to those leads; a Closed Date filter means lost leads (closed = lost date)
  if (f.includes('archived')) l = l.filter((n) => n.archived);
  else if (f.includes('lost') || f.some((x) => x.startsWith('cl:'))) l = l.filter((n) => n.lost && !n.archived);
  else l = l.filter((n) => !n.archived && !n.lost);
  const T = TODAY();
  const PRD = {
    my: (n) => nsp(n) === meName || nacts(n).some((a) => a.u === meName), unassigned: (n) => !n.salesperson,
    late: (n) => nacts(n).some((a) => a.d < T), today: (n) => nacts(n).some((a) => a.d === T), future: (n) => nacts(n).some((a) => a.d > T),
  };
  const hit = (n, x) => (x.startsWith('cr:') ? dateHit(ncreated(n), x) : x.startsWith('cl:') ? dateHit(nclosed(n), x) : PRD[x] ? PRD[x](n) : true);
  fsections().forEach((sec) => {
    const on = f.filter((x) => sec.includes(x) && !['lost', 'archived'].includes(x));
    if (on.length) l = l.filter((n) => on.some((x) => hit(n, x)));
  });
  (st.cust || []).forEach((c) => { l = l.filter((n) => custOk(n, c)); });
  if (st.lstg && st.lstg !== 'All') l = l.filter((n) => n.stage === st.lstg);
  if (st.fav) { const fv = ODFAV.find((x) => x[0] === st.fav); if (fv && fv[2]) l = l.filter(fv[2]); }
  if (st.q) { const qq = st.q.toLowerCase(); l = l.filter((n) => [n.name, n.contactName, n.email, n.phone, ncompany(n), ncity(n), nsp(n), n.leadCode].join(' ').toLowerCase().includes(qq)); }
  const cmp = (a, b) => { const x = nval(a, st.sk); const y = nval(b, st.sk); return (typeof x === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''))) * st.sd; };
  l = [...l].sort(cmp);
  if (st.g) l.sort((a, b) => String(odv(a, st.g) || '').localeCompare(String(odv(b, st.g) || '')) || cmp(a, b));
  return l;
}

// opportunities (mockup STG / STONE / PROB)
export const STG = ['Suspect', 'Prospect', 'Exploration', 'Serious Consideration', 'Negotiation', 'Suspension', 'Won'];
export const STONE = { Suspect: 'bad', Prospect: 'info', Exploration: 'vio', 'Serious Consideration': 'warn', Negotiation: 'warn', Suspension: '', Won: 'good', Lost: '' };
export const PROB = { Suspect: 5, Prospect: 15, Exploration: 30, 'Serious Consideration': 50, Negotiation: 75, Suspension: 10, Won: 100, Lost: 0 };
export const SRCO = { IndiaMART: ['warn', 'shopping-bag'], 'Meta Ads': ['info', 'megaphone'], 'Meta ads': ['info', 'megaphone'], 'Google Ads': ['vio', 'search'], WhatsApp: ['good', 'message-circle'], Website: ['', 'globe'], JustDial: ['vio', 'phone'], 'Field visit': ['', 'map-pin'], 'Call list': ['', 'list'], 'Inbound Enquiry': ['good', 'phone-incoming'], 'Excel Upload': ['', 'file-spreadsheet'], Event: ['vio', 'calendar-days'] };
export const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
export const lk = (n) => (n >= 1e7 ? '₹' + (n / 1e7).toFixed(2) + ' Cr' : n >= 1e5 ? '₹' + (n / 1e5).toFixed(2) + ' L' : inr(n));
