// Buvvas CRM — Opportunities list (port of the mockup's V['crm-opps']).
import { useMemo, useState } from 'react';
import { useColFilter, FilterToggle, FilterRow, NoMatchRow } from '../ui/ColFilter';
import { useNavigate } from 'react-router-dom';
import { I, Pill, Person, Btn, Head, Seg, Drawer, Note, fdate, iso, useToast } from '../ui/kit';
import { useSelector } from 'react-redux';
import { useCrmAccess } from '../crmAccess';
import { useCrm } from '../store/CrmStore';
import { useCrmPage } from '../layout/CrmLayout';
import { crmApi, errMsg, isQuietError } from '../crmApi';
import { STG, STONE, inr } from '../store/leadModel';

const PER = 10;

const CrmOppsPage = () => {
  useCrmPage('Opportunities', 'l');
  const navigate = useNavigate();
  const toast = useToast();
  const { opps, oppsLoaded, putOpp, leads } = useCrm();
  const acc = useCrmAccess();
  const seeAll = acc.scope === 'all';
  // requirement doc: the list opens on "My Activities" (salespeople); managers start on everything
  const [myAct, setMyAct] = useState(!seeAll);
  const meName = useSelector((s) => s.auth.user?.name) || '';
  const [f, setF] = useState('All');
  const [q, setQ] = useState('');
  const myId = useSelector((s) => s.auth.user?._id) || '';
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState([]);
  const [msg, setMsg] = useState(null); // { ids, em }
  const cf = useColFilter('opps');

  const list = useMemo(() => {
    // Lost opportunities are kept: they show under the Lost filter (and can be restored from there)
    let l = opps.filter((o) => (f === 'Lost' ? o.stage === 'Lost' : o.stage !== 'Lost' && (f === 'All' || o.stage === f)));
    const rid = (v) => String((v && v._id) || v || '');
    // My Activities: mine (salesperson or presales), an activity assigned to me, tagged on it, or handed over to me
    if (myAct && myId) l = l.filter((o) => [o.salesperson, o.presales1, o.presales2].some((x) => rid(x) === String(myId)) || (o.activities || []).some((a) => rid(a.assignedTo) === String(myId)) || (o.followers || []).some((x) => rid(x) === String(myId)) || rid(o.handover?.to) === String(myId));
    if (q) { const qq = q.toLowerCase(); l = l.filter((o) => [o.name, o.contactName, o.email, o.phone, o.mobile, o.salesperson?.name, o.city, o.oppCode].join(' ').toLowerCase().includes(qq)); }
    return cf.apply(l, (o, k) => ({ sp: o.salesperson?.name || 'Unassigned', name: o.name, contact: o.contactName, email: o.locked ? '' : o.email, rev: o.expectedRevenue || 0, stage: o.stage, upd: o.lastUpdate || '', by: o.lastBy || 'System' }[k]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opps, f, q, myAct, myId, cf.f]);
  const tot = list.length;
  const pages = Math.max(1, Math.ceil(tot / PER));
  const pg = Math.min(page, pages);
  const rows = list.slice((pg - 1) * PER, pg * PER);
  const from = tot ? (pg - 1) * PER + 1 : 0;
  const to = Math.min(pg * PER, tot);
  const sum = list.reduce((a, o) => a + (o.expectedRevenue || 0), 0);
  const selIds = sel.filter((id) => list.some((o) => o._id === id));
  const all = rows.length > 0 && rows.every((o) => selIds.includes(o._id));
  const open = (o) => navigate(`/crm/opps/${o._id}`);

  // Merged tab: every lead that was merged into an existing opportunity, with the opportunity it went into
  const merged = useMemo(() => {
    const into = {};
    opps.forEach((o) => (o.mergedLeads || []).forEach((id) => { into[String((id && id._id) || id)] = o; }));
    let l = leads.filter((n) => into[String(n._id)]).map((n) => ({ n, o: into[String(n._id)] }));
    if (q) { const qq = q.toLowerCase(); l = l.filter(({ n, o }) => [n.name, n.leadCode, n.contactName, n.phone, o.name, o.oppCode].join(' ').toLowerCase().includes(qq)); }
    return l.sort((a, b) => new Date(b.n.closedDate || b.n.updatedAt || 0) - new Date(a.n.closedDate || a.n.updatedAt || 0));
  }, [opps, leads, q]);
  const mergedTable = merged.length ? (
    <div className="tw" data-fs=""><table className="tbl">
      <thead><tr><th>Merged on</th><th>Lead</th><th>Contact</th><th>Lead salesperson</th><th /><th>Merged into opportunity</th><th>Stage</th><th>Opportunity salesperson</th></tr></thead>
      <tbody>{merged.map(({ n, o }) => (
        <tr key={n._id} className="click" onClick={() => navigate(`/crm/leads/${n._id}`)} title={`Open lead ${n.leadCode}`}>
          <td>{n.closedDate ? fdate(iso(n.closedDate)) : '—'}</td>
          <td><b style={{ color: 'var(--ink)' }}>{n.name}</b><div className="mono">{n.leadCode}</div></td>
          <td>{n.contactName || <span className="muted">—</span>}{n.phone ? <div className="sm muted">{n.phone}</div> : null}</td>
          <td><Person n={n.salesperson?.name || 'Unassigned'} /></td>
          <td><I n="arrow-right" /></td>
          <td onClick={(e) => { e.stopPropagation(); open(o); }} title={`Open opportunity ${o.oppCode}`}><a style={{ cursor: 'pointer', color: 'var(--acc)' }}><b>{o.name}</b></a><div className="mono">{o.oppCode}</div></td>
          <td><Pill t={o.stage} tone={STONE[o.stage]} /></td>
          <td><Person n={o.salesperson?.name || 'Unassigned'} /></td>
        </tr>
      ))}</tbody>
    </table></div>
  ) : <div className="empty">{q ? 'No merged lead matches the search.' : 'No leads have been merged into an existing opportunity yet. Leads merged from Convert to Opportunity → Merge with an existing opportunity show here.'}</div>;

  const segRow = (
    <div className="row wrap" style={{ padding: '12px 14px 0' }}>
      <Seg opts={[['All', 'All'], ...[...STG, 'Lost'].map((s) => [`${s} · ${opps.filter((o) => o.stage === s).length}`, s]), [`Merged · ${merged.length}`, 'Merged']]} value={f} onChange={(v) => { setF(v); setPage(1); }} />
      <span className="sp" /><span className="sm muted">{f === 'Merged' ? `${merged.length} merged lead${merged.length === 1 ? '' : 's'}` : `${tot} opportunities`}</span>
    </div>
  );
  const exportSel = () => {
    const pick = list.filter((o) => selIds.includes(o._id));
    const H = ['Opportunity', 'ID', 'Salesperson', 'Contact Name', 'Email', 'Mobile 1', 'Mobile 2', 'Expected Revenue', 'Stage'];
    const csv = [H, ...pick.map((o) => [o.name, o.oppCode, o.salesperson?.name || '', o.contactName, o.email, o.phone, o.mobile, o.expectedRevenue || 0, o.stage])].map((r) => r.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = 'opportunities.csv'; document.body.appendChild(a); a.click(); a.remove();
    toast('Selected opportunities exported');
  };
  const left = selIds.length
    ? <div className="row wrap"><span className="pill info" style={{ height: 30, padding: '0 10px' }}>{selIds.length} selected</span><Btn t="Send email" ic="mail" k="s" onClick={() => setMsg({ ids: selIds, em: true })} /><Btn t="Export" ic="download" k="s" onClick={exportSel} /><Btn t="Clear" ic="x" k="g" onClick={() => setSel([])} /></div>
    : <div className="osb"><I n="search" />{myAct && <span className="ofac"><span style={{ color: 'var(--acc)', display: 'flex' }}><I n="filter" /></span>My Activities<button type="button" onClick={() => { setMyAct(false); setPage(1); }} aria-label="Remove filter"><I n="x" /></button></span>}<input id="op-q" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search opportunities, contacts, email, salesperson..." aria-label="Search opportunities" /></div>;
  const tool = (
    <div className="ltool">
      <div className="ocpc">{left}</div>
      <div className="ocpr">
        <div className="opg">
          <span className="rng">{from}-{to} / {tot}</span>
          <button type="button" className="oib" disabled={pg === 1} onClick={() => setPage(1)} aria-label="First page"><I n="chevrons-left" /></button>
          <button type="button" className="oib" disabled={pg === 1} onClick={() => setPage(pg - 1)} aria-label="Previous page"><I n="chevron-left" /></button>
          <button type="button" className="oib" disabled={pg === pages} onClick={() => setPage(pg + 1)} aria-label="Next page"><I n="chevron-right" /></button>
          <button type="button" className="oib" disabled={pg === pages} onClick={() => setPage(pages)} aria-label="Last page"><I n="chevrons-right" /></button>
        </div>
        <FilterToggle on={cf.on} count={cf.count} onClick={() => { cf.setOn(!cf.on); setPage(1); }} />
        <div className="ovs"><button type="button" className="on" title="List" aria-label="List view"><I n="list" /></button><button type="button" title="Kanban (Pipeline)" aria-label="Kanban view" onClick={() => navigate('/crm/pipeline')}><I n="layout-grid" /></button></div>
      </div>
    </div>
  );

  const toggle = (id, on) => setSel((s) => (on ? [...new Set([...s, id])] : s.filter((x) => x !== id)));
  const table = rows.length || cf.active ? (
    <div className="tw" data-fs=""><table className="tbl">
      <thead><tr>
        <th><input type="checkbox" id="op-all" checked={all} onChange={(e) => setSel((s) => (e.target.checked ? [...new Set([...s, ...rows.map((o) => o._id)])] : s.filter((x) => !rows.some((o) => o._id === x))))} aria-label="Select all" /></th>
        <th>Salesperson</th><th>Opportunity</th><th>Contact Name</th><th>Email</th><th className="r">Expected Revenue</th><th>Stage</th><th>Type</th><th>Last Stage Update</th><th>Messages</th><th>Last Updated by</th><th />
      </tr>
      {cf.on && <FilterRow cf={cf} lead={1} trail={1} onChange={() => setPage(1)} cols={[['sp', 'Salesperson'], ['name', 'Opportunity'], ['contact', 'Contact Name'], ['email', 'Email'], ['rev', 'Expected Revenue'], ['stage', 'Stage'], null, ['upd', 'Last Stage Update'], null, ['by', 'Last Updated by']]} />}
      </thead>
      <tbody>{!rows.length && <NoMatchRow span={12} onClear={cf.clear} />}{rows.map((o) => {
        const d = o.lastUpdate ? new Date(o.lastUpdate) : null;
        return (
          <tr key={o._id} className={`click ${o.locked ? 'lock' : ''}`} onClick={() => open(o)}>
            <td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={selIds.includes(o._id)} onChange={(e) => toggle(o._id, e.target.checked)} aria-label={`Select ${o.name}`} /></td>
            <td><Person n={o.salesperson?.name || 'Unassigned'} /></td>
            <td><b style={{ color: 'var(--ink)' }}>{o.name}</b><div className="mono">{o.oppCode}{o.phone ? ` · ${o.phone}` : ''}</div>{(o.mergedLeads || []).length > 0 && <div className="sm muted" title="Leads merged into this opportunity"><I n="merge" /> {o.mergedLeads.length} merged lead{o.mergedLeads.length > 1 ? 's' : ''}</div>}{o.stage === 'Lost' && o.lostReason && <div className="sm muted">Lost: {o.lostReason}</div>}</td>
            <td>{o.contactName}</td>
            <td>{o.locked ? <span className="row sm"><I n="lock" />Hidden</span> : (o.email || <span className="muted">—</span>)}</td>
            <td className="r num">{o.locked ? '—' : inr(o.expectedRevenue || 0)}</td>
            <td><Pill t={o.stage} tone={STONE[o.stage]} /></td>
            <td>Opportunity</td>
            <td>{d && <><span style={{ whiteSpace: 'nowrap' }}>{fdate(iso(d))}</span><div className="sm muted" style={{ whiteSpace: 'nowrap' }}>{d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toUpperCase()}</div></>}</td>
            <td>{o.messages || 1} records</td>
            <td>{!o.lastBy || o.lastBy === 'System' ? 'System' : <Person n={o.lastBy} />}</td>
            <td onClick={(e) => e.stopPropagation()}><span className="row" style={{ gap: 2 }}><Btn t="Email" ic="mail" k="g xs" onClick={() => setMsg({ ids: [o._id], em: true })} /><Btn t="SMS" ic="message-square" k="g xs" onClick={() => setMsg({ ids: [o._id], em: false })} />{!o.locked && <Btn t="Snooze 7d" ic="alarm-clock" k="g xs" onClick={async () => { try { putOpp(await crmApi.oppSnooze(o._id)); toast('Snoozed 7 days. The next activity moved a week out'); } catch (e) { if (!isQuietError(e)) toast(errMsg(e)); } }} />}</span></td>
          </tr>
        );
      })}</tbody>
      <tfoot><tr><td colSpan={5} /><td className="r num">{inr(sum)}</td><td colSpan={6} /></tr></tfoot>
    </table></div>
  ) : <div className="empty">{!oppsLoaded ? 'Loading…' : myAct && opps.some((o) => o.stage !== 'Lost') && f !== 'Lost' ? <>No opportunities with your activities. <button type="button" className="btn g xs" onClick={() => setMyAct(false)}>Show all opportunities</button></> : 'No opportunities in this view.'}</div>;

  return (
    <div className="fitroot">
      <Head icon="target" t="Opportunities" sub={<>Qualified leads. A lead lands here when it reaches <b>Interested</b> and someone clicks <b>Convert to Opportunity</b>.</>}
        acts={<><Btn t="Pipeline view" ic="columns-3" k="s" onClick={() => navigate('/crm/pipeline')} />{acc.can('leads', 'write') && <Btn t="New" ic="plus" k="p" onClick={() => { navigate('/crm/leads/new'); toast('An opportunity starts as a lead: fill the lead, move it to Interested, then click Convert to Opportunity'); }} />}</>} />
      {!seeAll && <><Note tone="info" ic="eye-off">You are viewing as <b>{meName}</b>. Opportunities owned by {acc.scope === 'team' ? 'people outside your sales team' : 'others'} show only the name, last four digits of the phone, salesperson and stage.</Note><div className="mt" /></>}
      <section className="card fitcard" style={{ overflow: 'visible' }}>{segRow}{tool}<div className="oplist" style={{ display: 'contents' }}>{f === 'Merged' ? mergedTable : table}</div></section>
      {msg && <OppMsg ids={msg.ids} em={msg.em} opps={opps} onClose={() => setMsg(null)} toast={toast} onDone={(o) => putOpp(o)} clear={() => setSel([])} />}
    </div>
  );
};

/* Send email / SMS from the list (mockup opMsgPanel) */
const OppMsg = ({ ids, em, opps, onClose, toast, onDone, clear }) => {
  const ls = ids.map((id) => opps.find((o) => o._id === id)).filter(Boolean);
  const [s, setS] = useState('Your enquiry with Buvvas');
  const [b, setB] = useState('');
  const send = async () => {
    if (!b.trim()) { toast('Write a message first'); return; }
    try {
      for (const o of ls) { if (em && !o.email) continue; onDone(await crmApi.oppTimeline(o._id, em ? { kind: 'mail', subject: s, text: b } : { kind: 'sms', text: b })); }
      clear(); onClose(); toast(em ? 'Email saved to the opportunity' : 'SMS saved to the opportunity');
    } catch (e) { if (!isQuietError(e)) toast(errMsg(e)); }
  };
  return (
    <Drawer title={em ? 'Send email' : 'Send SMS Text Message'} sub={`To ${ls.map((o) => `${o.contactName} · ${em ? (o.email || 'no email on record') : o.phone}`).join(', ')}`} onClose={onClose}
      foot={<><Btn t="Cancel" k="s" onClick={onClose} /><Btn t={em ? 'Send email' : 'Send SMS'} ic="send" k="p" onClick={send} /></>}>
      {em && <><label className="f"><span>Subject</span><input className="field" value={s} onChange={(e) => setS(e.target.value)} /></label><div style={{ height: 12 }} /></>}
      <label className="f"><span>Message</span><textarea className="field" rows={em ? 7 : 4} maxLength={em ? undefined : 160} placeholder={em ? 'Write to the customer…' : 'Up to 160 characters'} value={b} onChange={(e) => setB(e.target.value)} /></label>
    </Drawer>
  );
};

export default CrmOppsPage;
