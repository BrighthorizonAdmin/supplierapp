// Buvvas CRM — Leads (port of the mockup's V['crm-leads'] with odSearchBox, odViews, ldTable, odKanban, odCal, nlPivot, odGraph, odActView).
import { Fragment, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { I, Pill, Person, Btn, Head, Card, Seg, fdate, fdt, ftime, notStartedMin, TODAY, iso, MON3, ini, useToast, usePop } from '../ui/kit';
import { ActivityGroups } from '../ui/ActivityGroups';
import { SchedDlg, schedMsg, AssignDlg, ImportDlg, LostDlg, MergeDlg, BulkMsgDlg } from '../ui/LeadDialogs';
import { useCrm, NL0 } from '../store/CrmStore';
import { useCrmPage } from '../layout/CrmLayout';
import { crmApi, errMsg, isQuietError } from '../crmApi';
import { useCrmAccess } from '../crmAccess';
import { cfPass, cfValuesFor, ColMenu, FilterToggle } from '../ui/ColFilter';
import { LST, LSTONE, NSRC, PRI, NCOLS, ODFILT, ODGRP, ODFAV, NFIELDS, NOPS, custLabel, fsections, glab, odList, odv, nval, ncity, nsp, nteam, nacts, nstate, ncreated, nassigned, nclosed, nclosedAt, nreferred, DTL, FFG, FFIELDS, FF_NONE } from '../store/leadModel';

const nsrc = (s) => <Pill t={s} tone={(NSRC[s] || [''])[0]} ic={(NSRC[s] || [])[1]} />;
const OAVC = ['var(--acc)', '#017e84', '#a24689', '#2c7be5', '#e9a03b', '#00a09d', '#d23f3a', '#6c757d'];
const Oav = ({ n, s = 28 }) => (n ? <span className="oav" style={{ width: s, height: s, background: OAVC[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % OAVC.length], fontSize: Math.round(s * 0.4) }} title={n}>{ini(n)}</span> : null);
const Ostars = ({ n }) => <span className="row" style={{ gap: 1 }}>{[1, 2, 3].map((i) => <span key={i} className={`ostar ${i <= n.priority ? 'on' : ''}`}><I n="star" /></span>)}</span>;
const Oclock = ({ n }) => { const s = nstate(n); return <span title={s ? { late: 'Late activity', today: 'Activity due today', future: 'Activity planned' }[s] : 'No activity planned'} style={{ display: 'inline-flex', color: s === 'late' ? '#d23f3a' : s === 'today' ? '#e9a03b' : s === 'future' ? '#28a745' : '#adb5bd' }}><I n="clock" /></span>; };

const LdNext = ({ n }) => {
  const a = [...nacts(n)].sort((x, y) => x.d.localeCompare(y.d))[0];
  const T = TODAY();
  if (!a) return <span className="sm muted">No activity</span>;
  if (a.d < T) { const dd = Math.round((new Date(T) - new Date(a.d)) / 864e5); return <span className="pill bad"><I n="alarm-clock" />{a.t} · {dd} day{dd > 1 ? 's' : ''} late</span>; }
  if (a.d === T) return <span className="pill warn"><I n="alarm-clock" />{a.t} today</span>;
  return <span className="pill info"><I n="calendar" />{a.t} · {fdate(a.d).slice(0, 6)}</span>;
};

const VIEWS = [['list', 'list', 'List'], ['kanban', 'layout-grid', 'Kanban'], ['calendar', 'calendar', 'Calendar'], ['pivot', 'table-2', 'Pivot'], ['graph', 'bar-chart-3', 'Graph'], ['activity', 'clock', 'Activity']];
const PV = { source: 'Source', sp: 'Salesperson', team: 'Sales Team', city: 'City' };
const T6 = ['Call', 'Email', 'Meeting', 'Demo', 'Proposal', 'To-do'];

const CrmLeadsPage = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const acc = useCrmAccess();
  const canWrite = acc.can('leads', 'write');
  const canImp = acc.can('leads', 'import');
  const canExp = !acc.granular || canImp; // old roles could always export
  const canArc = acc.can('leads', 'archive');
  const actOk = (l) => (l === 'Export' ? canExp : ['Archive', 'Unarchive', 'Merge'].includes(l) ? canArc : canWrite);
  const me = useSelector((s) => s.auth.user?.name) || '';
  const { leads, leadsLoaded, reloadLeads, reloadProspects, reloadMasters, putLead, opps, putOpp, nl: st, patchNl, people } = useCrm();
  const [selIds, setSelIds] = useState([]);
  const [pop, setPop, togglePop] = usePop();
  const [dx, setDx] = useState({});
  const [cfx, setCfx] = useState({ k: 'city', op: 'has', v: '', v2: '' }); // Add Custom Filter form
  const [favName, setFavName] = useState('');
  const [myFavs, setMyFavs] = useState(() => { try { return JSON.parse(localStorage.getItem('crm-lead-favs') || '[]'); } catch (e) { return []; } });
  const saveFavs = (l) => { setMyFavs(l); try { localStorage.setItem('crm-lead-favs', JSON.stringify(l)); } catch (e) { /* private mode */ } };
  const [gc, setGc] = useState({});
  const [pv, setPv] = useState('source');
  const [dlg, setDlg] = useState(null);

  // column filters (list view) on top of the search / filters / favourites
  // spreadsheet-style: each column keeps the ticked values (st.cf[k] = list of values; empty = all)
  const cfUsed = Object.entries(st.cf || {}).filter(([, v]) => Array.isArray(v) && v.length);
  const base = useMemo(() => odList(leads, st, me), [leads, st, me]);
  const rows = useMemo(() => (cfUsed.length ? base.filter((n) => cfUsed.every(([k, v]) => cfPass(nval(n, k), v))) : base),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [base, st.cf]);
  // Group By → Activity: activities of the records that pass the same filters. Converted, lost and archived leads count too, and so do
  // opportunities (not when one lead stage is picked)
  const actIds = useMemo(() => {
    if (!st.ga) return null;
    const own = st.f.some((x) => ['lost', 'archived', 'converted'].includes(x) || x.startsWith('cl:')) || (st.rng || {}).cl;
    const pass = (l) => new Set(odList(own ? l : l.map((n) => ({ ...n, converted: null, archived: false, lost: false })), { ...st, g: '' }, me).filter((n) => cfUsed.every(([k, v]) => cfPass(nval(n, k), v))).map((n) => String(n._id)));
    return { leads: pass(leads), opps: st.lstg === 'All' && !own ? pass(opps.map((o) => ({ ...o, leadCode: o.oppCode }))) : new Set() };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, opps, st, me]);
  const tot = rows.length;
  const pages = Math.max(1, Math.ceil(tot / st.per));
  const page = Math.min(st.page, pages);
  const from = tot ? (page - 1) * st.per + 1 : 0;
  const to = Math.min(page * st.per, tot);
  const v = st.view;
  useCrmPage('Leads', v === 'list' || st.ga ? 'l' : 'h');

  const open = (n) => navigate(`/crm/leads/${n._id}`);
  const fil = ODFILT().filter((x) => acc.canAssign || !x || x[0] !== 'unassigned'); // salespeople never get unassigned leads
  const flab = (val) => { for (const x of fil) { if (!x) continue; if (x[0] === val) return x[1]; if (x[2]) { const s = x[2].find((y) => y[0] === val); if (s) return `${x[1]}: ${s[1]}`; } } return val; };
  const odF = (k, val) => {
    if (k === 'f') patchNl({ f: st.f.includes(val) ? st.f.filter((x) => x !== val) : [...st.f, val], page: 1 });
    else if (k === 'g') patchNl({ g: st.g === val ? '' : val, ...(val === 'sp' ? {} : { ga: false }), page: 1 }); // Activity goes together with Salesperson only
    else if (val === 'lostl') patchNl({ f: st.f.includes('lost') ? st.f : [...st.f, 'lost'], fav: '', page: 1 });
    else if (val === 'bystage') patchNl({ g: 'stage', ga: false, fav: '', page: 1 });
    else patchNl({ fav: st.fav === val ? '' : val, page: 1 });
  };
  const fi = (k, val, l, on, cls = '') => <button type="button" key={`${k}${val}`} className={`oi ${on ? 'on' : ''} ${cls}`} onClick={() => odF(k, val)}>{l}</button>;
  // From–To with date and time (hours and minutes) for the Creation / Assigned / Closed timelines
  const RNG_OF = { crdate: 'cr', asdate: 'as', cldate: 'cl' };
  const [rngd, setRngd] = useState({}); // what is being typed, per timeline
  // Field filters (Prospect, Contact, Sales, Classification, Status fields), all inside the Filters column:
  // choose a field, then a value; what is applied is listed below with a remove button
  const [fpk, setFpk] = useState('');
  const ffOn = (v) => v !== '' && v != null && !(Array.isArray(v) && !v.length);
  const setFF = (k, v) => patchNl({ ff: { ...(st.ff || {}), [k]: v }, page: 1 });
  const ffTxt = (v) => (Array.isArray(v) ? v : [v]).map((x) => (x === FF_NONE ? '(not set)' : x)).join(' or ');
  const ffVals = useMemo(() => {
    if (pop !== 'srch') return {};
    const out = {}; const pool = leads.filter((n) => !n.converted);
    FFG.forEach(([, , fields]) => fields.forEach(([k, , t, get]) => {
      if (t !== 'v') return;
      const m = new Map(); let none = 0;
      pool.forEach((n) => { const raw = get(n); const vs = (Array.isArray(raw) ? raw : [raw]).map((x) => String(x ?? '').trim()).filter(Boolean); if (!vs.length) none++; vs.forEach((v) => m.set(v, (m.get(v) || 0) + 1)); });
      out[k] = { list: [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'en', { sensitivity: 'base' })), none };
    }));
    return out;
  }, [pop, leads]);
  const rngBox = (k) => {
    // date + time boxes; time starts at 12:00 AM for From and 11:59 PM for To (the whole day), and can be changed
    const saved = (st.rng || {})[k] || {};
    const cur = rngd[k] || { fd: (saved.f || '').slice(0, 10), ft: (saved.f || '').slice(11, 16) || '00:00', td: (saved.t || '').slice(0, 10), tt: (saved.t || '').slice(11, 16) || '23:59' };
    const set = (part, v) => setRngd((x) => ({ ...x, [k]: { ...cur, [part]: v } }));
    const f = cur.fd ? `${cur.fd}T${cur.ft || '00:00'}` : ''; const t = cur.td ? `${cur.td}T${cur.tt || '23:59'}` : '';
    const apply = () => { if (!f && !t) { toast('Choose the From or To date'); return; } if (f && t && f > t) { toast('From must be before To'); return; } patchNl({ rng: { ...(st.rng || {}), [k]: { f, t } }, page: 1 }); };
    const clear = () => { const r = { ...(st.rng || {}) }; delete r[k]; patchNl({ rng: r, page: 1 }); setRngd((x) => ({ ...x, [k]: { fd: '', ft: '00:00', td: '', tt: '23:59' } })); };
    const on = (st.rng || {})[k];
    const box = { height: 30, fontSize: 12.5, padding: '0 6px', minWidth: 0 };
    const pair = (lab, dk, tk) => (
      <label className="sm" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>{lab}
        <span style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(118px,1fr))', gap: 4 }}>
          <input type="date" className="field" style={box} id={`od-rng-${k}-${dk}`} aria-label={`${DTL[k][0]} ${lab} date`} value={cur[dk]} onChange={(e) => set(dk, e.target.value)} />
          <input type="time" className="field" style={box} id={`od-rng-${k}-${tk}`} aria-label={`${DTL[k][0]} ${lab} time`} value={cur[tk]} onChange={(e) => set(tk, e.target.value)} />
        </span>
      </label>
    );
    return (
      <div className="sub" style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: '6px 4px 10px 12px' }}>
        <span className="sm b">Custom range · date and time</span>
        {on && (
          <div className="sm" id={`od-rng-${k}-on`} style={{ padding: '6px 8px', borderRadius: 8, background: 'color-mix(in srgb,var(--acc) 10%,transparent)', color: 'var(--ink)', lineHeight: 1.45 }}>
            <b>Applied</b><br />From: {on.f ? fdt(on.f) : 'the start'}<br />To: {on.t ? fdt(on.t) : 'now'}
          </div>
        )}
        {pair('From', 'fd', 'ft')}
        {pair('To', 'td', 'tt')}
        <span className="row" style={{ gap: 4 }}><button type="button" className="btn p xs" onClick={apply}>Apply</button>{on && <button type="button" className="btn s xs" onClick={clear}>Clear</button>}</span>
      </div>
    );
  };
  const dxBtn = (x, onState0) => { const rk = RNG_OF[x[0]]; const ron = !!(rk && (st.rng || {})[rk]); const onState = onState0 || ron; const open = dx[x[0]] !== undefined ? dx[x[0]] : ron; return (
    <Fragment key={x[0]}>
      <button type="button" className={`oi ${onState ? 'on' : ''}`} onClick={() => setDx((d) => ({ ...d, [x[0]]: !open }))}>{x[1]}{ron && <span className="sm" style={{ marginLeft: 6, color: 'var(--acc)' }}>· range</span>}<I n={open ? 'chevron-up' : 'chevron-down'} /></button>
      {open && x[2].map(([val, l]) => fi(x === fil.find((y) => y && y[0] === x[0]) ? 'f' : 'g', val, l, x[0].startsWith('g') ? st.g === val : st.f.includes(val), 'sub'))}
      {open && rk && rngBox(rk)}
    </Fragment>
  ); };

  const exportAll = () => exportRows(rows);

  /* ── control panel ── */
  const facets = (
    <>
      {fsections().map((sec) => { const on = st.f.filter((x) => sec.includes(x)); if (!on.length) return null; const head = fil.find((x) => x && x[2] && x[2].some((y) => y[0] === on[0])); return (
        <span key={sec[0]} className="ofac"><span style={{ color: 'var(--acc)', display: 'flex' }}><I n="filter" /></span>{head ? `${head[1]}: ${on.map((x) => head[2].find((y) => y[0] === x)[1]).join(' or ')}` : on.map(flab).join(' or ')}<button type="button" onClick={() => patchNl({ f: st.f.filter((x) => !sec.includes(x)), page: 1 })} aria-label="Remove this filter"><I n="x" /></button></span>); })}
      {Object.entries(st.ff || {}).filter(([, v]) => ffOn(v)).map(([k, v]) => (
        <span key={`ff${k}`} className="ofac"><span style={{ color: 'var(--acc)', display: 'flex' }}><I n="filter" /></span>{(FFIELDS[k] || [])[1] || k}: {ffTxt(v)}<button type="button" onClick={() => setFF(k, '')} aria-label={`Remove ${(FFIELDS[k] || [])[1] || k} filter`}><I n="x" /></button></span>))}
      {Object.entries(st.rng || {}).map(([k, r]) => (
        <span key={`rg${k}`} className="ofac"><span style={{ color: 'var(--acc)', display: 'flex' }}><I n="calendar" /></span>{DTL[k][0]}: {r.f ? fdt(r.f) : 'start'} – {r.t ? fdt(r.t) : 'now'}<button type="button" onClick={() => { const x = { ...(st.rng || {}) }; delete x[k]; patchNl({ rng: x, page: 1 }); setRngd((y) => ({ ...y, [k]: undefined })); }} aria-label="Remove date range"><I n="x" /></button></span>))}
      {(st.cust || []).map((c, i) => <span key={`c${i}`} className="ofac"><span style={{ color: 'var(--acc)', display: 'flex' }}><I n="filter" /></span>{custLabel(c)}<button type="button" onClick={() => patchNl({ cust: st.cust.filter((_, j) => j !== i), page: 1 })} aria-label="Remove custom filter"><I n="x" /></button></span>)}
      {st.ga && <span className="ofac"><span style={{ color: '#017e84', display: 'flex' }}><I n="layers" /></span>Activity<button type="button" onClick={() => patchNl({ ga: false })} aria-label="Remove activity grouping"><I n="x" /></button></span>}
      {st.g && <span className="ofac"><span style={{ color: '#017e84', display: 'flex' }}><I n="layers" /></span>{glab(st.g)}<button type="button" onClick={() => patchNl({ g: '' })} aria-label="Remove grouping"><I n="x" /></button></span>}
      {st.fav && <span className="ofac"><span style={{ color: '#e9a03b', display: 'flex' }}><I n="star" /></span>{(ODFAV.find((x) => x[0] === st.fav) || [])[1] || (myFavs.find((x) => x.id === st.fav) || {}).name || st.fav}<button type="button" onClick={() => patchNl({ fav: '' })} aria-label="Remove favourite"><I n="x" /></button></span>}
    </>
  );
  const searchBox = (
    <div className="osb" data-pop>
      <I n="search" />{facets}
      <input id="od-q" value={st.q} onChange={(e) => patchNl({ q: e.target.value, page: 1 })} placeholder="Search..." aria-label="Search leads" />
      <button type="button" className="otog" onClick={() => togglePop('srch')} aria-label="Toggle search panel"><I n="chevron-down" /></button>
      {pop === 'srch' && (
        <div className="odrop osp">
          <div><h6><span style={{ color: 'var(--acc)', display: 'flex' }}><I n="filter" /></span>Filters</h6>
            {fil.map((x, i) => (!x ? <div key={`s${i}`} className="osep" /> : x[2] ? dxBtn(x, x[2].some((y) => st.f.includes(y[0]))) : fi('f', x[0], x[1], st.f.includes(x[0]))))}
            <div className="osep" />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: '4px 10px 6px' }}>
              <span className="sm b">Filter by a field</span>
              <select className="field" id="od-fpick" style={{ height: 30 }} value={fpk} onChange={(e) => setFpk(e.target.value)} aria-label="Choose a field">
                <option value="">Choose a field…</option>
                {FFG.map(([g, , fields]) => <optgroup key={g} label={g}>{fields.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>)}
              </select>
              {fpk && (FFIELDS[fpk][2] === 't'
                ? <input className="field" id="od-fval" style={{ height: 30 }} autoFocus placeholder={`Type the ${FFIELDS[fpk][1].toLowerCase()}`} value={typeof (st.ff || {})[fpk] === 'string' ? st.ff[fpk] : ''} onChange={(e) => setFF(fpk, e.target.value)} aria-label={FFIELDS[fpk][1]} />
                : <select className="field" id="od-fval" style={{ height: 30 }} value="" onChange={(e) => { if (e.target.value) { setFF(fpk, e.target.value); setFpk(''); } }} aria-label={FFIELDS[fpk][1]}>
                  <option value="">Choose a value…</option>
                  {(ffVals[fpk]?.list || []).map(([x, c]) => <option key={x} value={x}>{x} ({c})</option>)}
                  {ffVals[fpk]?.none > 0 && <option value={FF_NONE}>(not set) ({ffVals[fpk].none})</option>}
                </select>)}
              {Object.entries(st.ff || {}).filter(([, v]) => ffOn(v)).map(([k, v]) => (
                <span key={k} className="row sm" style={{ gap: 6, padding: '4px 8px', borderRadius: 8, background: 'color-mix(in srgb,var(--acc) 10%,transparent)' }}>
                  <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><b>{(FFIELDS[k] || [])[1] || k}:</b> {ffTxt(v)}</span>
                  <button type="button" className="ib" style={{ width: 20, height: 20, marginLeft: 'auto', flex: 'none' }} onClick={() => setFF(k, '')} aria-label={`Remove ${(FFIELDS[k] || [])[1] || k} filter`}><I n="x" /></button>
                </span>))}
            </div>
            <div className="osep" /><button type="button" className={`oi ${(st.cust || []).length ? 'on' : ''}`} onClick={() => setDx((d) => ({ ...d, cust: !d.cust }))}>Add Custom Filter<I n={dx.cust ? 'chevron-up' : 'chevron-down'} /></button>
            {dx.cust && (() => { const fd = NFIELDS.find((x) => x[0] === cfx.k) || NFIELDS[0]; const ops = NOPS[fd[2]]; const op = ops.some((o) => o[0] === cfx.op) ? cfx.op : ops[0][0]; const needV = !['set', 'unset'].includes(op); const typ = fd[2] === 'd' ? 'date' : fd[2] === 'n' ? 'number' : 'text';
              const add = () => { if (needV && !String(cfx.v).trim()) { toast('Enter a value'); return; } patchNl({ cust: [...(st.cust || []), { k: fd[0], op, v: cfx.v, v2: cfx.v2 }], page: 1 }); setCfx((x) => ({ ...x, v: '', v2: '' })); };
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: '6px 6px 8px' }}>
                  <select className="field" style={{ height: 28 }} value={fd[0]} onChange={(e) => setCfx((x) => ({ ...x, k: e.target.value, op: '', v: '', v2: '' }))} aria-label="Field">{NFIELDS.map((x) => <option key={x[0]} value={x[0]}>{x[1]}</option>)}</select>
                  <select className="field" style={{ height: 28 }} value={op} onChange={(e) => setCfx((x) => ({ ...x, op: e.target.value }))} aria-label="Condition">{ops.map((o) => <option key={o[0]} value={o[0]}>{o[1]}</option>)}</select>
                  {needV && <input className="field" style={{ height: 28 }} type={typ} value={cfx.v} placeholder="Value" aria-label="Value" onChange={(e) => setCfx((x) => ({ ...x, v: e.target.value }))} onKeyDown={(e) => e.key === 'Enter' && add()} />}
                  {needV && op === 'between' && <input className="field" style={{ height: 28 }} type="date" value={cfx.v2} aria-label="To date" onChange={(e) => setCfx((x) => ({ ...x, v2: e.target.value }))} />}
                  <button type="button" className="btn p xs" onClick={add}><I n="plus" />Apply filter</button>
                </div>
              ); })()}
          </div>
          <div><h6><span style={{ color: '#017e84', display: 'flex' }}><I n="layers" /></span>Group By</h6>
            <button type="button" id="od-g-act" className={`oi ${st.ga ? 'on' : ''}`} onClick={() => patchNl({ ga: !st.ga, g: st.g === 'sp' ? 'sp' : '', page: 1 })} title="Pick Salesperson too, to see each person's activities">Activity</button>
            {ODGRP.map((x, i) => (!x ? <div key={`g${i}`} className="osep" /> : x[2] ? dxBtn(x, x[2].some((y) => y[0] === st.g)) : fi('g', x[0], x[1], st.g === x[0])))}
            <div className="osep" /><button type="button" className={`oi ${['stage', 'priority', 'product', 'dealType', 'industry', 'lostReason'].includes(st.g) ? 'on' : ''}`} onClick={() => setDx((d) => ({ ...d, props: !d.props }))}>Properties<I n={dx.props ? 'chevron-up' : 'chevron-down'} /></button>
            {dx.props && [['stage', 'Stage'], ['priority', 'Priority'], ['product', 'Requirement'], ['dealType', 'Type of Deal'], ['industry', 'Industry'], ['lostReason', 'Lost Reason']].map(([val, l]) => fi('g', val, l, st.g === val, 'sub'))}
            <div className="osep" /><button type="button" className="oi" onClick={() => setDx((d) => ({ ...d, cgrp: !d.cgrp }))}>Add Custom Group<I n={dx.cgrp ? 'chevron-up' : 'chevron-down'} /></button>
            {dx.cgrp && <div style={{ padding: '6px 6px 8px' }}><select className="field" style={{ height: 28 }} value={NFIELDS.some((x) => x[0] === st.g) ? st.g : ''} onChange={(e) => patchNl({ g: e.target.value, ga: false, page: 1 })} aria-label="Group by field"><option value="">Choose a field…</option>{NFIELDS.filter((x) => x[2] !== 'd').map((x) => <option key={x[0]} value={x[0]}>{x[1]}</option>)}</select></div>}
          </div>
          <div><h6><span style={{ color: '#e9a03b', display: 'flex' }}><I n="star" /></span>Favorites</h6>
            {ODFAV.map(([val, l]) => <div key={val} className="row" style={{ gap: 0 }}>{fi('fav', val, l, st.fav === val)}<button type="button" className="oib" onClick={() => toast('This favourite is built in and cannot be deleted')} aria-label={`Delete ${l}`}><I n="trash-2" /></button></div>)}
            {myFavs.map((x) => <div key={x.id} className="row" style={{ gap: 0 }}><button type="button" className={`oi ${st.fav === x.id ? 'on' : ''}`} onClick={() => patchNl(st.fav === x.id ? { fav: '' } : { ga: false, ...x.s, fav: x.id, page: 1 })}>{x.name}</button><button type="button" className="oib" onClick={() => { saveFavs(myFavs.filter((y) => y.id !== x.id)); if (st.fav === x.id) patchNl({ fav: '' }); toast(`${x.name} deleted`); }} aria-label={`Delete ${x.name}`}><I n="trash-2" /></button></div>)}
            <div className="osep" /><button type="button" className="oi" onClick={() => setDx((d) => ({ ...d, save: !d.save }))}>Save current search<I n={dx.save ? 'chevron-up' : 'chevron-down'} /></button>
            {dx.save && (() => { const save = () => { const name = favName.trim(); if (!name) { toast('Give the search a name'); return; } const id = `my-${Date.now()}`; saveFavs([...myFavs, { id, name, s: { f: st.f, g: st.g, ga: st.ga, q: st.q, lstg: st.lstg, cust: st.cust || [], cf: st.cf } }]); patchNl({ fav: id }); setFavName(''); setDx((d) => ({ ...d, save: false })); toast(`Saved as ${name}`); };
              return <div style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: '6px 6px 8px' }}><input className="field" style={{ height: 28 }} value={favName} placeholder="Name, e.g. Hyderabad December leads" aria-label="Favourite name" onChange={(e) => setFavName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} /><button type="button" className="btn p xs" onClick={save}><I n="star" />Save</button></div>; })()}
          </div>
        </div>
      )}
    </div>
  );
  /* ── selection + Actions (requirement doc: tick leads, then Actions) ── */
  const pageRows = rows.slice((page - 1) * st.per, page * st.per);
  const sel = selIds.filter((id) => rows.some((r) => r._id === id));
  const selLeads = sel.map((id) => rows.find((r) => r._id === id)).filter(Boolean);
  const ACTS = [...(acc.canAssign ? [['Assign to salesperson', 'user-plus']] : []), ['Export', 'upload'], ['Archive', 'archive'], ['Unarchive', 'archive-restore'], ['Duplicate', 'copy'], ['Mark Lost', ''], ['Convert to opportunities', ''], ['Merge', ''], ['Send email', ''], ['Send SMS Text Message', ''], ['Mark as lost', ''], ['Enrich', '']];
  const COLS = NCOLS;
  const cols = (st.order || []).filter((k) => st.vis && st.vis[k]);
  const each = async (fn, done) => {
    let ok = 0;
    for (const l of selLeads) { try { const r = await fn(l); if (r) { putLead(r); ok++; } } catch (e) { if (!isQuietError(e)) toast(errMsg(e)); } }
    setSelIds([]); if (done) toast(done(ok));
  };
  const exportRows = (list) => {
    const cs = cols.length ? cols : ['name', 'email', 'city', 'country', 'sp', 'team'];
    const csv = [cs.map((k) => COLS[k]), ...list.map((n) => cs.map((k) => (k === 'received' ? fdt(nval(n, k)) : nval(n, k))))].map((r) => r.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = 'leads.csv'; document.body.appendChild(a); a.click(); a.remove();
    toast(`${list.length} leads exported to leads.csv (opens in Excel)`);
  };
  const bulk = async (a) => {
    setPop(null);
    if (a === 'Export') { if (canExp) exportRows(selLeads); return; }
    if (!actOk(a)) { toast('You do not have permission to change leads'); return; }
    if (a === 'Assign to salesperson') { setDlg({ k: 'assign', leads: selLeads }); return; }
    if (a === 'Archive' || a === 'Unarchive') { await each((l) => crmApi.archive(l._id, a === 'Archive'), (k) => `${k} lead${k === 1 ? '' : 's'} ${a.toLowerCase()}d`); return; }
    if (a === 'Duplicate') { await each((l) => crmApi.duplicate(l._id), (k) => `${k} lead${k === 1 ? '' : 's'} duplicated`); return; }
    if (a === 'Mark Lost' || a === 'Mark as lost') { setDlg({ k: 'lost', leads: selLeads }); return; }
    if (a === 'Convert to opportunities') {
      const ready = selLeads.filter((l) => l.stage === 'Interested');
      let ok = 0;
      for (const l of ready) { try { const r = await crmApi.convert(l._id, { mode: 'convert' }); putOpp(r.opportunity); ok++; } catch (e) { if (!isQuietError(e)) toast(errMsg(e)); } }
      await reloadLeads(); setSelIds([]);
      toast(`${ok} lead${ok === 1 ? '' : 's'} converted to opportunities${selLeads.length > ready.length ? `. ${selLeads.length - ready.length} skipped: move them to Interested first` : ''}`);
      return;
    }
    if (a === 'Merge') { if (selLeads.length < 2) { toast('Select at least 2 leads to merge'); return; } setDlg({ k: 'merge', leads: selLeads }); return; }
    if (a === 'Send email') { setDlg({ k: 'bmsg', leads: selLeads, kind: 'mail' }); return; }
    if (a === 'Send SMS Text Message') { setDlg({ k: 'bmsg', leads: selLeads, kind: 'sms' }); return; }
    if (a === 'Enrich') toast('Enrich fills company details from a data provider (for example a GSTIN lookup). It needs that service connected first.');
  };
  const center = sel.length ? (
    <div className="row" style={{ gap: 8 }}>
      <span className="osel">{sel.length} selected<button type="button" className="oib" style={{ width: 22, height: 22, color: 'inherit' }} onClick={() => setSelIds([])} aria-label="Unselect all"><I n="x" /></button></span>
      <div className="rel" data-pop>
        <button type="button" className="obtn s" onClick={() => togglePop('acts')}><I n="settings" />Actions</button>
        {pop === 'acts' && <div className="odrop" style={{ top: 34, left: 0, minWidth: 230 }}>{ACTS.filter(([l]) => actOk(l)).map(([l, ic]) => <button type="button" key={l} className="omi" onClick={() => bulk(l)}>{ic ? <I n={ic} /> : <span style={{ width: 14, display: 'inline-block' }} />}{l}</button>)}</div>}
      </div>
    </div>
  ) : searchBox;

  const cp = (
    <div className="ltool">
      <div className="ocpc">{center}</div>
      <div className="ocpr">
        {!st.ga && <div className="opg rel" data-pop>
          <span className="rng" onClick={() => togglePop('per')} title="Change how many leads show per page">{from}-{to} / {tot}</span>
          {pop === 'per' && (
            <div className="odrop" style={{ top: 28, right: 0, padding: 10, minWidth: 190 }}>
              <label className="sm" htmlFor="od-per" style={{ display: 'block', marginBottom: 4 }}>Leads per page</label>
              <select id="od-per" className="field" value={st.per} onChange={(e) => { patchNl({ per: +e.target.value, page: 1 }); setPop(null); }}>{[10, 25, 50, 80].map((x) => <option key={x}>{x}</option>)}</select>
            </div>
          )}
          <button type="button" className="oib" disabled={page === 1} onClick={() => patchNl({ page: 1 })} title="First page" aria-label="First page"><I n="chevrons-left" /></button>
          <button type="button" className="oib" disabled={page === 1} onClick={() => patchNl({ page: page - 1 })} title="Previous" aria-label="Previous page"><I n="chevron-left" /></button>
          <button type="button" className="oib" disabled={page === pages} onClick={() => patchNl({ page: page + 1 })} title="Next" aria-label="Next page"><I n="chevron-right" /></button>
          <button type="button" className="oib" disabled={page === pages} onClick={() => patchNl({ page: pages })} title="Last page" aria-label="Last page"><I n="chevrons-right" /></button>
        </div>}
        {v === 'list' && !st.ga && <FilterToggle on={!!st.cfOn} count={cfUsed.length} onClick={() => patchNl({ cfOn: !st.cfOn, cf: st.cfOn ? {} : st.cf, page: 1 })} />}
        <div className="ovs">{VIEWS.map(([val, ic, l]) => <button type="button" key={val} className={v === val && !st.ga ? 'on' : ''} onClick={() => { patchNl({ view: val, ga: false }); setPop(null); }} title={l} aria-label={`${l} view`}><I n={ic} /></button>)}</div>
      </div>
    </div>
  );

  const counts = Object.fromEntries(LST.map((s0) => [s0, leads.filter((x) => x.stage === s0 && !x.converted && !x.archived && !x.lost).length]));
  const unN = leads.filter((x) => !x.salesperson && !x.converted && !x.archived && !x.lost).length;
  const segRow = (
    <div className="row wrap ldrow" style={{ padding: '12px 14px' }}>
      <Seg opts={[['All', 'All'], ...LST.map((s0) => [`${s0} · ${counts[s0]}`, s0]), ...(acc.canAssign ? [[`Unassigned · ${unN}`, 'Unassigned']] : [])]} value={st.lstg} onChange={(val) => patchNl({ lstg: val, page: 1 })} />
      <span className="sp" />{cp}
    </div>
  );

  /* ── list: columns can be shown / hidden / moved, sorted and filtered ── */
  const cell = (n, k) => {
    switch (k) {
      case 'name': return <><b style={{ color: 'var(--ink)' }}>{n.name}</b><div className="mono">{n.leadCode}{n.phone ? ` · ${n.phone}` : ''}</div>{n.converted && n.converted.oppCode && <button type="button" className="btn s xs" style={{ marginTop: 4 }} title={`Open opportunity ${n.converted.oppCode} · ${n.converted.name}`} onClick={(e) => { e.stopPropagation(); navigate(`/crm/opps/${n.converted._id}`); }}><I n="arrow-right-left" />In opportunity {n.converted.oppCode}</button>}</>;
      case 'email': return n.email || <span className="muted">—</span>;
      case 'sp': return <><Person n={nsp(n) || 'Unassigned'} />{n.assignedAt && n.salesperson && <div className="sm muted">Assigned {iso(n.assignedAt) === TODAY() ? ftime(n.assignedAt) : fdate(iso(n.assignedAt))}</div>}{notStartedMin(n) > 0 && <div><span className="pill bad" style={{ marginTop: 3 }}><I n="alarm-clock" />Not started · {notStartedMin(n)} min</span></div>}</>;
      case 'team': return nteam(n) || <span className="muted">—</span>;
      case 'source': return nsrc(n.source || 'Manual'); // no source = typed in by hand
      case 'stage': return <Pill t={n.stage} tone={LSTONE[n.stage]} />;
      case 'priority': return <Ostars n={n} />;
      case 'created': return <span style={{ whiteSpace: 'nowrap' }}>{fdt(n.createdAt)}</span>;
      case 'assigned': return n.assignedAt ? <span style={{ whiteSpace: 'nowrap' }}>{fdt(n.assignedAt)}</span> : <span className="muted">Not assigned</span>;
      case 'closed': return nclosedAt(n) ? <span style={{ whiteSpace: 'nowrap' }}>{fdt(nclosedAt(n))}</span> : <span className="muted">—</span>;
      case 'referred': return nreferred(n) || <span className="muted">—</span>;
      case 'received': return fdt(n.receivedAt || n.createdAt);
      case 'prob': return `${n.probability || 0} %`;
      case 'product': return <>{n.product || '—'}<div className="sm muted">{n.contactName || ''}</div></>;
      case 'next': return <LdNext n={n} />;
      default: return nval(n, k) || '';
    }
  };
  const moveCol = (k, d) => { const o = [...st.order]; const i = o.indexOf(k); const j = i + d; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; patchNl({ order: o }); };
  const allOn = pageRows.length > 0 && pageRows.every((n) => sel.includes(n._id));
  // column chooser: outside the scrolling table, scrolls on its own
  const colPop = pop === 'cols' && (
      <div className="odrop ocolp" data-pop style={{ textAlign: 'left', position: 'absolute', right: 12, top: 118, zIndex: 30, maxHeight: 'calc(100% - 130px)', overflowY: 'auto', overscrollBehavior: 'contain' }}>
        <div className="sm muted" style={{ padding: '2px 4px 6px' }}>Show, hide and arrange columns</div>
        <div className="ocolr" style={{ justifyContent: 'space-between' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, fontWeight: 600 }}>
            <input type="checkbox" id="oc-all" checked={st.order.every((k) => st.vis[k])} ref={(el) => { if (el) el.indeterminate = st.order.some((k) => st.vis[k]) && !st.order.every((k) => st.vis[k]); }}
              onChange={(e) => patchNl({ vis: e.target.checked ? Object.fromEntries(st.order.map((k) => [k, 1])) : { name: 1 } })} /> Select all
          </label>
          <button type="button" className="btn g xs" onClick={() => patchNl({ vis: { ...NL0.vis }, order: [...NL0.order] })} title="Back to the default columns">Reset</button>
        </div>
        <div className="osep" />
        {st.order.map((k, i) => (
          <div key={k} className="ocolr">
            <input type="checkbox" id={`oc-${k}`} checked={!!st.vis[k]} onChange={(e) => patchNl({ vis: { ...st.vis, [k]: e.target.checked ? 1 : 0 } })} />
            <label htmlFor={`oc-${k}`} style={{ flex: 1 }}>{COLS[k]}</label>
            <button type="button" className="oib" disabled={!i} onClick={() => moveCol(k, -1)} aria-label={`Move ${COLS[k]} up`}><I n="arrow-up" /></button>
            <button type="button" className="oib" disabled={i === st.order.length - 1} onClick={() => moveCol(k, 1)} aria-label={`Move ${COLS[k]} down`}><I n="arrow-down" /></button>
          </div>
        ))}
        <div className="osep" />
        <label className="ocolr"><input type="checkbox" checked={!!st.cfOn} onChange={(e) => patchNl({ cfOn: e.target.checked, cf: e.target.checked ? st.cf : {} })} /> <span>Show column filters</span></label>
      </div>
    );
  const ldTable = () => {
    let lastG = null;
    const span = cols.length + 2;
    const body = [];
    pageRows.forEach((n) => {
      if (st.g) {
        const g = odv(n, st.g) || 'None';
        if (g !== lastG) {
          lastG = g;
          const cnt = rows.filter((x) => (odv(x, st.g) || 'None') === g).length;
          body.push(<tr key={`g-${g}`} className="click" onClick={() => setGc((c) => ({ ...c, [g]: !c[g] }))}><td colSpan={span} style={{ background: 'var(--fill)', fontWeight: 600 }}><I n={gc[g] ? 'chevron-right' : 'chevron-down'} /> {g} <span className="muted">({cnt})</span></td></tr>);
        }
        if (gc[g]) return;
      }
      const on = sel.includes(n._id);
      body.push(
        <tr key={n._id} className={`click ${on ? 'on' : ''}`} onClick={() => open(n)}>
          <td style={{ width: 32 }} onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={on} onChange={(e) => setSelIds((s) => (e.target.checked ? [...s, n._id] : s.filter((x) => x !== n._id)))} aria-label={`Select ${n.name}`} /></td>
          {cols.map((k) => <td key={k}>{cell(n, k)}</td>)}
          <td />
        </tr>
      );
    });
    return (
      <div className="tw" data-fs=""><table className="tbl">
        <thead>
          <tr>
            <th style={{ width: 32 }}><input type="checkbox" checked={allOn} onChange={(e) => setSelIds((s) => (e.target.checked ? [...new Set([...s, ...pageRows.map((n) => n._id)])] : s.filter((x) => !pageRows.some((n) => n._id === x))))} aria-label="Select all" /></th>
            {cols.map((k) => <th key={k} className="srt" onClick={() => patchNl({ sk: k, sd: st.sk === k ? -st.sd : 1 })}>{COLS[k]}<span className="ar">{st.sk === k ? (st.sd > 0 ? '▲' : '▼') : ''}</span></th>)}
            <th style={{ width: 34, textAlign: 'right', position: 'relative' }} data-pop><button type="button" className="oib" onClick={() => togglePop('cols')} title="Optional columns" aria-label="Optional columns"><I n="sliders-horizontal" /></button></th>
          </tr>
          {st.cfOn && <tr className="ocf"><th />{cols.map((k) => <th key={k}><ColMenu label={COLS[k]} sel={Array.isArray(st.cf[k]) ? st.cf[k] : []} values={() => cfValuesFor(base, nval, st.cf, k)} onSel={(v) => patchNl({ cf: { ...st.cf, [k]: v }, page: 1 })} sortDir={st.sk === k ? st.sd : 0} onSort={(d) => patchNl(d ? { sk: k, sd: d } : { sk: 'created', sd: -1 })} /></th>)}<th /></tr>}
        </thead>
        <tbody>{body.length ? body : <tr><td colSpan={span}><div className="empty">{leadsLoaded ? 'No leads found. Try removing a filter.' : 'Loading…'}</div></td></tr>}</tbody>
      </table></div>
    );
  };

  /* ── other views ── */
  const okcard = (n) => (
    <div key={n._id} className="okc" role="button" tabIndex={0} onClick={() => open(n)} onKeyDown={(e) => e.key === 'Enter' && open(n)}>
      <b>{n.name}</b>{n.contactName && <small>{n.contactName}</small>}
      <div>{(n.tags || []).map((t) => <span key={t} className="otag">{t} </span>)}</div>
      <div className="ft"><Ostars n={n} /><Oclock n={n} /><span style={{ flex: 1 }} /><Oav n={nsp(n)} s={22} /></div>
    </div>
  );
  const kanban = () => {
    if (!st.g) return <div className="okan">{rows.length ? rows.map(okcard) : <div className="muted">No leads</div>}</div>;
    const keys = [...new Set(rows.map((n) => odv(n, st.g) || 'None'))];
    return <div className="okcols">{keys.map((k) => { const it = rows.filter((n) => (odv(n, st.g) || 'None') === k); return <div key={k} className="okcol"><h4>{k}<span className="muted">{it.length}</span></h4>{it.map(okcard)}</div>; })}</div>;
  };
  const calendar = () => {
    const now = new Date(); const y = now.getFullYear(); const m = now.getMonth();
    const first = new Date(y, m, 1).getDay(); const days = new Date(y, m + 1, 0).getDate(); const T = TODAY();
    const cells = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="dh">{d}</div>);
    for (let i = 0; i < first; i++) cells.push(<div key={`e${i}`} />);
    for (let d = 1; d <= days; d++) {
      const di = iso(new Date(y, m, d));
      cells.push(
        <div key={di} className={di === T ? 'td' : ''}>
          <span className="muted">{d}</span>
          {rows.filter((n) => ncreated(n) === di).map((n) => <button type="button" key={`c${n._id}`} className="ev" onClick={() => open(n)} title={`Created ${fdt(n.createdAt)}: ${n.name}`}>{ftime(n.createdAt)} · {n.name}</button>)}
          {rows.filter((n) => n.assignedAt && nassigned(n) === di).map((n) => <button type="button" key={`s${n._id}`} className="ev" style={{ background: '#e2f5e9', color: '#1e6b3a' }} onClick={() => open(n)} title={`Assigned ${fdt(n.assignedAt)} to ${nsp(n) || 'nobody'}: ${n.name}`}>{ftime(n.assignedAt)} · Assigned · {n.name}</button>)}
          {rows.filter((n) => nclosedAt(n) && nclosed(n) === di).map((n) => <button type="button" key={`l${n._id}`} className="ev" style={{ background: '#fde5e5', color: '#9b1c1c' }} onClick={() => open(n)} title={`Closed ${fdt(nclosedAt(n))}: ${n.name}`}>{ftime(nclosedAt(n))} · Closed · {n.name}</button>)}
          {rows.flatMap((n) => nacts(n).filter((a) => a.d === di).map((a) => <button type="button" key={`a${n._id}${a._id}`} className="ev a" onClick={() => open(n)} title={`${a.t}: ${n.name}`}>{a.t} · {n.name}</button>))}
        </div>
      );
    }
    return (
      <>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}><b style={{ fontSize: 15 }}>{MON3[m]} {y}</b><span className="sm muted"><span className="otag" style={{ background: '#efe6ed', color: 'var(--acc)' }}>Lead created</span> <span className="otag" style={{ background: '#e2f5e9', color: '#1e6b3a' }}>Assigned</span> <span className="otag" style={{ background: '#fde5e5', color: '#9b1c1c' }}>Closed</span> <span className="otag" style={{ background: '#fff3cd', color: '#7a5a00' }}>Activity due</span></span></div>
        <div className="ocal">{cells}</div>
      </>
    );
  };
  const pivot = () => {
    const keys = [...new Set(rows.map((n) => nval(n, pv) || 'None'))].sort();
    const cnt = (k, s0) => rows.filter((n) => (nval(n, pv) || 'None') === k && (!s0 || n.stage === s0)).length;
    return (
      <Card t="Leads by stage" sub="How many leads are in Raw, Details Found, Interested and Suspension" fl>
        <div style={{ padding: '0 16px 10px' }}><Seg opts={Object.entries(PV).map(([k, l]) => [l, k])} value={pv} onChange={setPv} /></div>
        <div className="tw"><table className="tbl pv">
          <thead><tr><th>{PV[pv]}</th>{LST.map((s0) => <th key={s0}>{s0}</th>)}<th>Total</th></tr></thead>
          <tbody>{keys.map((k) => <tr key={k}><td><b>{k}</b></td>{LST.map((s0) => <td key={s0} className="num">{cnt(k, s0) || <span className="muted">0</span>}</td>)}<td className="num b">{cnt(k)}</td></tr>)}</tbody>
          <tfoot><tr><td>Total</td>{LST.map((s0) => <td key={s0} className="num">{rows.filter((n) => n.stage === s0).length}</td>)}<td className="num">{rows.length}</td></tr></tfoot>
        </table></div>
      </Card>
    );
  };
  const graph = () => {
    const byk = st.g || 'stage';
    const keys = byk === 'stage' ? LST : [...new Set(rows.map((n) => odv(n, byk) || 'None'))];
    const vals = keys.map((k) => rows.filter((n) => (odv(n, byk) || 'None') === k).length);
    const mx = Math.max(1, ...vals);
    return (
      <div className="olist" style={{ padding: '12px 0' }}>
        <div className="row" style={{ padding: '0 16px', justifyContent: 'space-between' }}><b>Leads by {glab(byk)}</b><span className="sm muted">Measure: Count. Use Group By to change the bars.</span></div>
        <div className="ograph">{vals.map((x, i) => <div key={keys[i]}><span className="sm">{x}</span><i style={{ height: `${(x / mx) * 85}%` }} /></div>)}</div>
        <div className="oglab">{keys.map((k) => <span key={k}>{k}</span>)}</div>
      </div>
    );
  };
  const actView = () => (
    <div className="olist"><table><thead><tr><th>Lead</th>{T6.map((t) => <th key={t}>{t}</th>)}</tr></thead>
      <tbody>{rows.map((n) => (
        <tr key={n._id}><td><span onClick={() => open(n)} style={{ cursor: 'pointer' }}>{n.name}</span></td>
          {T6.map((t) => {
            const a = nacts(n).find((x) => x.t === t);
            if (!a) return <td key={t}><button type="button" className="oac n" onClick={() => canWrite && setDlg({ k: 'sched', lead: n, type: t })} aria-label={`Schedule ${t}`}>+</button></td>;
            const T = TODAY(); const c = a.d < T ? 'l' : a.d === T ? 't' : 'f';
            return <td key={t}><button type="button" className={`oac ${c}`} onClick={() => open(n)}>{fdate(a.d).slice(0, 6)}</button></td>;
          })}
        </tr>
      ))}</tbody></table></div>
  );
  const body = v === 'kanban' ? kanban() : v === 'calendar' ? calendar() : v === 'pivot' ? pivot() : v === 'graph' ? graph() : v === 'activity' ? actView() : null;

  const hd = (
    <Head icon="user-plus" t="Leads" sub="Every enquiry lands here: IndiaMART, Meta Ads, inbound enquiries, Excel uploads and events. Convert a lead to an opportunity once it is Interested."
      acts={<>
        <div className="rel" data-pop>
          <button type="button" className="btn s" onClick={() => togglePop('lg')}><I n="settings" />Actions</button>
          {pop === 'lg' && (
            <div className="odrop" style={{ top: 36, right: 0, minWidth: 220 }}>
              {canImp && <button type="button" className="omi" onClick={() => { setPop(null); setDlg({ k: 'import' }); }}><I n="upload" />Import records</button>}
              {canExp && <button type="button" className="omi" onClick={() => { setPop(null); exportAll(); }}><I n="download" />Export All</button>}
              <div className="osep" />
              <button type="button" className="omi" onClick={() => { setPop(null); navigate('/crm/masters'); }}><I n="database" />Masters</button>
            </div>
          )}
        </div>
        {canWrite && <Btn t="New" ic="plus" k="p" onClick={() => navigate('/crm/leads/new')} />}
      </>} />
  );

  const actBody = st.ga && actIds ? <ActivityGroups bySp={st.g === 'sp'} leadIds={actIds.leads} oppIds={actIds.opps} refresh={leads} toast={toast} onOpen={(r) => navigate(`/crm/${r.kind === 'opp' ? 'opps' : 'leads'}/${r.id}`)} /> : null;
  const card = <section className={`card ${v === 'list' || actBody ? 'fitcard' : ''}`} style={{ overflow: 'visible', position: 'relative' }}>{segRow}{actBody || (v === 'list' ? ldTable() : null)}{v === 'list' && !actBody && colPop}</section>;

  return (
    <div className="odoo fitroot">
      {hd}
      {v === 'list' || actBody ? card : <div className="fitbody" data-fs="">{card}<div className="mt">{body}</div></div>}

      {dlg?.k === 'sched' && <SchedDlg key={dlg.key || 0} lead={dlg.lead} type={dlg.type} onClose={() => setDlg(null)} onSave={async (b, mode) => {
        try { const l = await crmApi.addActivity(dlg.lead._id, b); putLead(l); toast(schedMsg(b, mode)); setDlg(mode === 'next' ? { k: 'sched', lead: l, key: Date.now() } : null); } catch (e) { if (!isQuietError(e)) toast(errMsg(e)); }
      }} />}
      {dlg?.k === 'assign' && <AssignDlg leads={dlg.leads} toast={toast} onClose={() => setDlg(null)} onSave={async (sp) => {
        const nm = (people('salesperson', sp).find((u) => u._id === sp) || {}).name || 'the salesperson';
        await each((l) => crmApi.updateLead(l._id, { salesperson: sp }), (k) => `${k} lead${k === 1 ? '' : 's'} assigned to ${nm}${k < dlg.leads.length ? `. ${dlg.leads.length - k} could not be changed` : ''}`);
        setDlg(null);
      }} />}
      {dlg?.k === 'lost' && <LostDlg toast={toast} onClose={() => setDlg(null)} onSave={async (b) => { const ls = dlg.leads; setDlg(null); let ok = 0; for (const l of ls) { try { putLead(await crmApi.markLost(l._id, b)); ok++; } catch (e) { if (!isQuietError(e)) toast(errMsg(e)); } } setSelIds([]); toast(ok > 1 ? `${ok} leads marked as lost` : 'Lead marked as lost'); }} />}
      {dlg?.k === 'merge' && <MergeDlg leads={dlg.leads} onClose={() => setDlg(null)} onMerge={async (b) => { try { const keep = await crmApi.mergeSelected(b); setDlg(null); setSelIds([]); await reloadLeads(); toast(`${b.ids.length} leads merged into ${keep.leadCode} (the oldest)`); } catch (e) { if (!isQuietError(e)) toast(errMsg(e)); } }} />}
      {dlg?.k === 'bmsg' && <BulkMsgDlg leads={dlg.leads} kind={dlg.kind} toast={toast} onClose={() => setDlg(null)} onSend={async (b, ls) => { let ok = 0; for (const l of ls) { try { putLead(await crmApi.addTimeline(l._id, b)); ok++; } catch (e) { if (!isQuietError(e)) toast(errMsg(e)); } } setDlg(null); setSelIds([]); toast(`${b.kind === 'mail' ? 'Email' : 'SMS'} saved to ${ok} lead${ok === 1 ? '' : 's'}`); }} />}
      {dlg?.k === 'import' && <ImportDlg toast={toast} onClose={() => setDlg(null)} onImport={async (rs) => {
        try {
          const r = await crmApi.importLeads(rs); await reloadLeads(); reloadProspects(); reloadMasters();
          if (!r.skipped) setDlg(null); // skipped rows stay listed in the window with the reason
          toast(`${r.created} lead${r.created === 1 ? '' : 's'} imported${r.prospects ? `, ${r.prospects} new compan${r.prospects === 1 ? 'y' : 'ies'} added to the Prospect master` : ''}${r.skipped ? `, ${r.skipped} skipped` : ''}`);
          return r;
        } catch (e) { if (!isQuietError(e)) toast(errMsg(e)); return null; }
      }} />}
    </div>
  );
};

export default CrmLeadsPage;
