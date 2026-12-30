// Buvvas CRM — shared CRM data for all CRM screens (leads list, masters, users, prospects).
// Kept inside the CRM module; nothing outside the CRM reads or writes it.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { crmApi } from '../crmApi';
import { useCrmAccess } from '../crmAccess';

const Ctx = createContext(null);
export const useCrm = () => useContext(Ctx);

// UI state that the mockup keeps between screens (S.nl / S.od): filters, grouping, view, page...
export const NL0 = { q: '', f: [], g: '', ga: false, fav: '', sk: 'created', sd: -1, page: 1, per: 25, view: 'list', lstg: 'All',
  // list columns (requirement doc: Lead, Email, City, Country, Salesperson, Sales Team; more can be shown)
  order: ['name', 'referred', 'email', 'city', 'country', 'sp', 'team', 'created', 'assigned', 'closed', 'product', 'source', 'stage', 'next', 'received', 'contact', 'phone', 'campaign', 'priority', 'prob'],
  vis: { name: 1, referred: 1, email: 1, city: 1, country: 1, sp: 1, team: 1, created: 1, assigned: 1, source: 1 }, cf: {}, cfOn: true, cust: [], rng: {}, ff: {} };

export const CrmStore = ({ children }) => {
  const [leads, setLeads] = useState([]);
  const [leadsLoaded, setLeadsLoaded] = useState(false);
  const [opps, setOpps] = useState([]);
  const [oppsLoaded, setOppsLoaded] = useState(false);
  const [masters, setMasters] = useState({ lists: {}, salespersonTeams: {} });
  const [users, setUsers] = useState([]);
  const [prospects, setProspects] = useState([]);
  const [nl, setNl] = useState(NL0);
  const acc = useCrmAccess();
  const canLeads = acc.can('leads');
  const canOpps = acc.can('opps');

  const reloadLeads = useCallback(() => (canLeads ? crmApi.leads() : Promise.resolve([])).then((d) => { setLeads(d); setLeadsLoaded(true); return d; }).catch(() => setLeadsLoaded(true)), [canLeads]);
  const reloadOpps = useCallback(() => (canOpps ? crmApi.opps() : Promise.resolve([])).then((d) => { setOpps(d); setOppsLoaded(true); return d; }).catch(() => setOppsLoaded(true)), [canOpps]);
  const reloadMasters = useCallback(() => crmApi.masters().then(setMasters).catch(() => {}), []);
  const reloadProspects = useCallback(() => crmApi.prospects().then(setProspects).catch(() => {}), []);

  useEffect(() => {
    reloadLeads();
    reloadOpps();
    reloadMasters();
    reloadProspects();
    crmApi.users().then(setUsers).catch(() => {});
  }, [reloadLeads, reloadOpps, reloadMasters, reloadProspects]);

  // refresh every minute so "Not started" and activity colours stay current;
  // prospects too, so a prospect saved in another tab or by a colleague appears in the dropdowns without a page refresh
  useEffect(() => { const t2 = setInterval(() => { reloadLeads(); reloadOpps(); reloadProspects(); }, 60000); return () => clearInterval(t2); }, [reloadLeads, reloadOpps, reloadProspects]);
  useEffect(() => {
    const onFocus = () => { reloadProspects(); reloadMasters(); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [reloadProspects, reloadMasters]);

  // keep the list in step after a lead is saved on the lead screen
  const putLead = useCallback((l) => {
    if (!l || !l._id) return;
    setLeads((list) => {
      const slim = { ...l, timeline: undefined };
      const i = list.findIndex((x) => x._id === l._id);
      if (i < 0) return [slim, ...list];
      const n = [...list]; n[i] = { ...n[i], ...slim }; return n;
    });
  }, []);

  const putOpp = useCallback((o) => {
    if (!o || !o._id) return;
    setOpps((list) => { const slim = { ...o, timeline: undefined, messages: (o.timeline || []).length || 1 }; const i = list.findIndex((x) => x._id === o._id); if (i < 0) return [slim, ...list]; const n = [...list]; n[i] = { ...n[i], ...slim }; return n; });
  }, []);

  // dropdown helpers: people lists from Masters (nobody ticked = everyone with CRM access, never e.g. Support staff)
  // and active prospects; the value already on a record always stays
  const idOf = (v) => String((v && v._id) || v || '');
  const people = useCallback((list, ...keep) => {
    const pl = masters.people || {};
    let ids = (pl[list] || []).map(String);
    // Presales Person 1 & 2 also offer everyone in the Salesperson list. No ticks in either list = everyone with CRM access
    if (list === 'presales' && ids.length) { const sp = (pl.salesperson || []).map(String); ids = sp.length ? [...new Set([...ids, ...sp])] : []; }
    const k = keep.map(idOf).filter(Boolean);
    return users.filter((u) => (u.crm !== false && (!ids.length || ids.includes(String(u._id)))) || k.includes(String(u._id)));
  }, [masters, users]);
  // Presales dropdowns: everyone except the salesperson assigned on the record and the person in the other presales box.
  // Someone already saved in this box stays listed, so an older record never looks empty
  const presalesFor = useCallback((rec, own, other) => {
    const cur = idOf(rec[own]); const out = [idOf(rec.salesperson), idOf(rec[other])];
    return people('presales', rec[own]).filter((u) => String(u._id) === cur || !out.includes(String(u._id)));
  }, [people]);
  const activePros = useCallback((...keep) => { const k = keep.map(idOf).filter(Boolean); return prospects.filter((p) => (p.active !== false && !p.mergedInto) || k.includes(String(p._id))); }, [prospects]);

  const value = useMemo(() => ({
    leads, leadsLoaded, reloadLeads, putLead, opps, oppsLoaded, reloadOpps, putOpp,
    masters, M: (k) => masters.lists[k] || [], reloadMasters, setMasters, people, presalesFor, activePros,
    users, setUsers, prospects, setProspects, reloadProspects,
    nl, setNl, patchNl: (p) => setNl((s) => ({ ...s, ...p })),
  }), [leads, leadsLoaded, reloadLeads, putLead, opps, oppsLoaded, reloadOpps, putOpp, masters, reloadMasters, people, presalesFor, activePros, users, prospects, reloadProspects, nl]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};
