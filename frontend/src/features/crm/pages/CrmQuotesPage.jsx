// Buvvas CRM — Quotations (requirement document, Chapter 3): list view and kanban view.
// Kanban card: company name, quotation number, time stamp, status and value.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { I, Pill, Person, Btn, Head, Seg, Note, fdate, ftime, iso, useToast } from '../ui/kit';
import { useCrmPage } from '../layout/CrmLayout';
import { crmApi, errMsg, isQuietError } from '../crmApi';
import { QSTAGES, QTONE, money, ActsCell, ActsDlg } from '../ui/QuoteParts';
import { useColFilter, FilterToggle, FilterRow, NoMatchRow } from '../ui/ColFilter';
import { useCrmAccess } from '../crmAccess';

const PER = 20;
const stamp = (d) => (d ? `${fdate(iso(d))} ${ftime(d)}` : '');

const CrmQuotesPage = () => {
  useCrmPage('Quotations', 'l');
  const navigate = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const opp = sp.get('opp') || '';
  const [rows, setRows] = useState(null);
  const [view, setView] = useState('list');
  const [f, setF] = useState('All');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [mine, setMine] = useState(() => !sp.get('opp')); // the list opens on My Quotations (remove the facet to see all)
  const [actRec, setActRec] = useState(null);
  const cf = useColFilter('quotes');
  const myId = useSelector((s) => s.auth.user?._id || s.auth.user?.id) || '';
  const isSA = [].concat(useSelector((s) => s.auth.user?.role) || []).includes('super-admin');
  const acc = useCrmAccess();
  const canWrite = acc.can('quotes', 'write');

  useEffect(() => {
    setRows(null);
    crmApi.quotes(opp ? { opp } : undefined).then(setRows).catch((e) => { setRows([]); if (!isQuietError(e)) toast(errMsg(e)); });
  }, [opp, toast]);

  const all = rows || [];
  const pend = (x) => x.approval?.status === 'Pending'; // discounts above the limit, and Sales Order cancellations
  const nPend = all.filter(pend).length;
  const isMgr = acc.scope === 'all' || acc.scope === 'team';
  const nMine = all.filter((x) => pend(x) && (x.approval.kind !== 'cancel' || isSA)).length; // cancellations are decided by the super admin only
  const list = useMemo(() => {
    // Awaiting approval: every pending request (discount above the limit), whoever the salesperson is
    let l = f === 'Approval' ? all.filter(pend)
      : all.filter((x) => (f === 'All' || x.stage === f) && (!mine || !myId || String(x.salesperson?._id || x.salesperson || '') === String(myId)));
    if (q) { const qq = q.toLowerCase(); l = l.filter((x) => [x.number, x.customerName, x.attention, x.salesperson?.name, x.opportunity?.name].join(' ').toLowerCase().includes(qq)); }
    return cf.apply(l, (x, k) => ({ num: x.number, date: x.createdAt, cust: x.customerName, opp: x.opportunity?.name, sp: x.salesperson?.name, act: (x.activities || []).filter((a) => !a.done).map((a) => a.summary || a.type).join(', '), tax: x.taxType, total: x.total, status: x.stage, inv: (x.invoices || []).map((i) => i.number).join(', ') }[k]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, f, q, mine, myId, cf.f]);
  const tot = list.length;
  const pages = Math.max(1, Math.ceil(tot / PER));
  const pg = Math.min(page, pages);
  const pageRows = list.slice((pg - 1) * PER, pg * PER);
  const from = tot ? (pg - 1) * PER + 1 : 0;
  const to = Math.min(pg * PER, tot);
  const sum = list.filter((x) => x.stage !== 'Cancelled').reduce((a, x) => a + (x.total || 0), 0);
  const oppName = opp && all[0]?.opportunity?.name;
  const open = (x) => navigate(`/crm/quotes/${x._id}`);
  // after scheduling / finishing an activity, keep the row and the open window in step with the server
  const actRun = async (fn) => {
    try {
      const d = await fn();
      const pend = (d.activities || []).filter((a) => !a.done).sort((a, b) => new Date(a.due) - new Date(b.due));
      setRows((rs) => (rs || []).map((r) => (r._id === d._id ? { ...r, activities: pend } : r)));
      setActRec((r) => (r ? { ...r, activities: pend } : r));
      return true;
    } catch (e) { if (!isQuietError(e)) toast(errMsg(e)); return false; }
  };

  const segRow = (
    <div className="row wrap" style={{ padding: '12px 14px 0' }}>
      <Seg opts={[['All', 'All'], ...[...QSTAGES, 'Cancelled'].map((s) => [`${s} · ${all.filter((x) => x.stage === s).length}`, s]), [`${isMgr ? 'Awaiting approval' : 'My requests'} · ${nPend}`, 'Approval']]} value={f} onChange={(v) => { setF(v); setPage(1); }} />
      <span className="sp" />{!mine && <a className="sm" style={{ color: 'var(--acc)', cursor: 'pointer', marginRight: 10 }} onClick={() => { setMine(true); setPage(1); }}>My Quotations</a>}<span className="sm muted">{f === 'Approval' ? `${tot} waiting for approval` : `${tot} quotations`}</span>
    </div>
  );
  const tool = (
    <div className="ltool">
      <div className="ocpc">
        <div className="osb"><I n="search" />
          {mine && <span className="ofac"><span style={{ color: 'var(--acc)', display: 'flex' }}><I n="filter" /></span>My Quotations<button type="button" onClick={() => { setMine(false); setPage(1); }} aria-label="Remove My Quotations filter"><I n="x" /></button></span>}
          {opp && <span className="ofac"><span style={{ color: 'var(--acc)', display: 'flex' }}><I n="filter" /></span>Opportunity{oppName ? `: ${oppName}` : ''}<button type="button" onClick={() => setSp({})} aria-label="Remove filter"><I n="x" /></button></span>}
          <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search number, customer, salesperson..." aria-label="Search quotations" />
        </div>
      </div>
      <div className="ocpr">
        {view === 'list' && (
          <div className="opg">
            <span className="rng">{from}-{to} / {tot}</span>
            <button type="button" className="oib" disabled={pg === 1} onClick={() => setPage(1)} aria-label="First page"><I n="chevrons-left" /></button>
            <button type="button" className="oib" disabled={pg === 1} onClick={() => setPage(pg - 1)} aria-label="Previous page"><I n="chevron-left" /></button>
            <button type="button" className="oib" disabled={pg === pages} onClick={() => setPage(pg + 1)} aria-label="Next page"><I n="chevron-right" /></button>
            <button type="button" className="oib" disabled={pg === pages} onClick={() => setPage(pages)} aria-label="Last page"><I n="chevrons-right" /></button>
          </div>
        )}
        {view === 'list' && <FilterToggle on={cf.on} count={cf.count} onClick={() => { cf.setOn(!cf.on); setPage(1); }} />}
        <div className="ovs">
          <button type="button" className={view === 'list' ? 'on' : ''} title="List" aria-label="List view" onClick={() => setView('list')}><I n="list" /></button>
          <button type="button" className={view === 'kanban' ? 'on' : ''} title="Kanban" aria-label="Kanban view" onClick={() => setView('kanban')}><I n="layout-grid" /></button>
        </div>
      </div>
    </div>
  );

  const empty = <div className="empty">{rows === null ? 'Loading…' : all.length ? 'No quotations in this view.' : <>No quotations yet. Open an opportunity and click <b>New quotation</b>.</>}</div>;
  const table = pageRows.length || cf.active ? (
    <div className="tw" data-fs=""><table className="tbl">
      <thead><tr><th>Number</th><th>Creation Date</th><th>Customer</th><th>Opportunity</th><th>Salesperson</th><th>Activities</th><th>Tax</th><th className="r">Total</th><th>Status</th><th>Invoice</th></tr>
        {cf.on && <FilterRow cf={cf} onChange={() => setPage(1)} cols={[['num', 'Number'], ['date', 'Creation Date'], ['cust', 'Customer'], ['opp', 'Opportunity'], ['sp', 'Salesperson'], ['act', 'Activities'], ['tax', 'Tax'], ['total', 'Total'], ['status', 'Status'], ['inv', 'Invoice']]} />}</thead>
      <tbody>{!pageRows.length && <NoMatchRow span={10} onClear={cf.clear} />}{pageRows.map((x) => (
        <tr key={x._id} className="click" onClick={() => open(x)}>
          <td><span className="mono b" style={{ color: 'var(--ink)' }}>{x.number}</span>{x.revision ? <span className="sm muted"> · R{x.revision}</span> : null}</td>
          <td style={{ whiteSpace: 'nowrap' }}>{fdate(iso(x.createdAt))}<div className="sm muted">{ftime(x.createdAt)}</div></td>
          <td><b style={{ color: 'var(--ink)' }}>{x.customerName}</b>{x.attention && <div className="sm muted">Attn: {x.attention}</div>}</td>
          <td>{x.opportunity ? <><span>{x.opportunity.name}</span><div className="mono">{x.opportunity.oppCode}</div></> : <span className="muted">—</span>}</td>
          <td>{x.salesperson ? <Person n={x.salesperson.name} /> : <span className="muted">—</span>}</td>
          <td onClick={(e) => e.stopPropagation()}><ActsCell acts={x.activities} onOpen={() => setActRec(x)} /></td>
          <td>{x.taxType}</td>
          <td className="r num b">{money(x.total)}</td>
          <td><Pill t={x.stage} tone={QTONE[x.stage]} />{pend(x) && <div style={{ marginTop: 3 }} title={x.approval.reason ? `Reason: ${x.approval.reason}` : undefined}><Pill t={x.approval.kind === 'cancel' ? 'Cancel requested' : `Discount ${x.approval.maxDisc || ''}% approval`} tone="warn" />{f === 'Approval' && <div className="sm muted" style={{ marginTop: 2, maxWidth: 220, whiteSpace: 'normal' }}>by {x.approval.byName || 'sales rep'}{x.approval.at ? ` · ${fdate(iso(x.approval.at))}` : ''}{x.approval.reason ? ` · “${x.approval.reason}”` : ''}</div>}</div>}{!['Sales Order', 'Cancelled'].includes(x.stage) && x.expiry && iso(x.expiry) < iso(new Date()) && <div style={{ marginTop: 3 }}><Pill t="Expired" tone="bad" /></div>}</td>
          <td>{(x.invoices || []).length ? x.invoices.map((i) => <div key={i._id} className="mono">{i.number}</div>) : <span className="muted">—</span>}</td>
        </tr>
      ))}</tbody>
      <tfoot><tr><td colSpan={7} /><td className="r num">{money(sum)}</td><td colSpan={2} /></tr></tfoot>
    </table></div>
  ) : empty;

  const kanban = list.length ? (
    <div data-fs="" style={{ overflow: 'auto', padding: 14 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(270px,1fr))', gap: 10 }}>
        {list.map((x) => (
          <button type="button" key={x._id} className="card" onClick={() => open(x)} style={{ textAlign: 'left', padding: '12px 14px', cursor: 'pointer', display: 'block' }}>
            <div className="row" style={{ alignItems: 'flex-start', gap: 8 }}><b style={{ flex: 1, minWidth: 0, color: 'var(--ink)' }}>{x.customerName}</b><b className="num" style={{ whiteSpace: 'nowrap' }}>{money(x.total)}</b></div>
            <div className="row" style={{ marginTop: 8, gap: 6 }}>
              <span className="mono" style={{ whiteSpace: 'nowrap' }}>{x.number}</span><span className="sm muted" style={{ whiteSpace: 'nowrap' }}>{stamp(x.createdAt)}</span><span className="sp" />
              <Pill t={x.stage} tone={QTONE[x.stage]} />
            </div>
          </button>
        ))}
      </div>
    </div>
  ) : empty;

  return (
    <div className="fitroot">
      <Head icon="file-text" t="Quotations" sub={<>A quotation is raised from an opportunity. Draft → Quotation → Quotation Sent → <b>Sales Order</b>. Only a Sales Order can be invoiced.</>}
        acts={<>{acc.can('invoices') && <Btn t="Invoices" ic="receipt" k="s" onClick={() => navigate('/crm/invoices')} />}{canWrite && <Btn t="New" ic="plus" k="p" onClick={() => navigate(opp ? `/crm/quotes/new?opp=${opp}` : '/crm/quotes/new')} />}</>} />
      {isMgr && nMine > 0 && f !== 'Approval' && <div style={{ marginBottom: 12 }}><Note tone="warn" ic="bell-ring">
        <b>{nMine} request{nMine > 1 ? 's' : ''} waiting for your approval</b> ({[[all.filter((x) => isSA && pend(x) && x.approval.kind === 'cancel').length, 'cancellation'], [all.filter((x) => pend(x) && x.approval.kind === 'discount').length, 'discount']].filter(([n]) => n).map(([n, w]) => `${n} ${w}${n > 1 ? 's' : ''}`).join(', ')}).
        <button type="button" className="btn p xs" style={{ marginLeft: 8 }} onClick={() => { setF('Approval'); setPage(1); }}>View requests</button>
      </Note></div>}
      <section className="card fitcard" style={{ overflow: 'visible' }}>{segRow}{tool}{view === 'list' ? table : kanban}</section>
      {actRec && <ActsDlg rec={actRec} canWrite={canWrite} onClose={() => setActRec(null)}
        onSave={(b) => actRun(async () => { const d = await crmApi.quoteActivity(actRec._id, b); toast(b.mode === 'plan' || !b.mode ? 'Activity scheduled' : 'Activity done'); return d; })}
        onDone={(aid) => actRun(async () => { const d = await crmApi.quoteActivityDone(actRec._id, aid); toast('Activity done'); return d; })} />}
    </div>
  );
};

export default CrmQuotesPage;
