// Buvvas CRM — Invoices list. An invoice is created only from a Sales Order (a confirmed CRM quotation).
// Search panel like the Leads list: Filters (Unpaid = Posted and Not Paid / Partially Paid), Group By, Favorites.
import { Fragment, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { I, Pill, Person, Btn, Head, Seg, fdate, iso, MON3, useToast, usePop } from '../ui/kit';
import { useCrmPage } from '../layout/CrmLayout';
import { crmApi, errMsg, isQuietError } from '../crmApi';
import { usePermission } from '../../../routes/ProtectedRoute';
import { useColFilter, FilterToggle, FilterRow, NoMatchRow } from '../ui/ColFilter';
import { ITONE, PTONE, money, overdue, dueRel, amountDue, ActsCell, ActsDlg } from '../ui/QuoteParts';

const PER = 20;
const ST = ['Draft', 'Posted', 'Cancelled'];
const pay = (x) => x.paymentStatus || 'Not Paid';
// the Unpaid rule: Status = Posted and Payment Status is in (Not Paid, Partially Paid)
const unpaid = (x) => x.status === 'Posted' && ['Not Paid', 'Partially Paid'].includes(pay(x));

const FILT = [
  ['my', 'My Invoices'], null,
  ['unpaid', 'Unpaid'], ['partial', 'Partially Paid'], ['paid', 'Paid'], ['overdue', 'Overdue'], null,
  ['draft', 'Draft'], ['posted', 'Posted'], ['cancelled', 'Cancelled'],
];
const FN = {
  unpaid, partial: (x) => x.status === 'Posted' && pay(x) === 'Partially Paid', paid: (x) => x.status === 'Posted' && pay(x) === 'Paid', overdue,
  draft: (x) => x.status === 'Draft', posted: (x) => x.status === 'Posted', cancelled: (x) => x.status === 'Cancelled',
};
const GRP = [['sp', 'Salesperson'], ['team', 'Sales Team'], ['city', 'City'], ['customer', 'Customer'], null, ['status', 'Status'], ['payment', 'Payment Status'], ['month', 'Invoice Date: Month']];
const gv = (x, g) => ({
  sp: x.salesperson?.name, team: x.invoiceBranch, city: x.city, customer: x.customerName, status: x.status, payment: x.status === 'Posted' ? pay(x) : '',
  month: x.invoiceDate ? `${MON3[new Date(x.invoiceDate).getMonth()]} ${new Date(x.invoiceDate).getFullYear()}` : '',
}[g] || 'None');
const FAV = [['unpaid', 'Unpaid invoices', unpaid], ['overdue', 'Overdue invoices', overdue], ['part', 'Part invoices', (x) => (x.share || 100) < 100]];

const CrmInvoicesPage = () => {
  useCrmPage('Invoices', 'l');
  const navigate = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const quote = sp.get('quote') || '';
  const myId = useSelector((s) => s.auth.user?._id || s.auth.user?.id) || '';
  const { hasPermission } = usePermission();
  const canWrite = hasPermission('crm:write');
  const [rows, setRows] = useState(null);
  const [f, setF] = useState('All');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [fl, setFl] = useState([]); // filters (OR inside the panel, like the Leads list)
  const [g, setG] = useState('');
  const [fav, setFav] = useState('');
  const [gc, setGc] = useState({});
  const [actRec, setActRec] = useState(null);
  const [pop, , togglePop] = usePop();
  const cf = useColFilter('invoices');

  useEffect(() => {
    setRows(null);
    crmApi.invoices(quote ? { quote } : undefined).then(setRows).catch((e) => { setRows([]); if (!isQuietError(e)) toast(errMsg(e)); });
  }, [quote, toast]);

  const all = rows || [];
  const list = useMemo(() => {
    let l = all.filter((x) => f === 'All' || (f === 'Overdue' ? overdue(x) : x.status === f));
    if (fl.includes('my')) l = l.filter((x) => String(x.salesperson?._id || x.salesperson || '') === String(myId));
    const rest = fl.filter((k) => k !== 'my');
    if (rest.length) l = l.filter((x) => rest.some((k) => FN[k](x)));
    if (fav) { const fx = FAV.find((x) => x[0] === fav); if (fx) l = l.filter(fx[2]); }
    if (q) { const qq = q.toLowerCase(); l = l.filter((x) => [x.number, x.quotationNumber, x.customerName, x.customerRef, x.salesperson?.name, x.city].join(' ').toLowerCase().includes(qq)); }
    l = cf.apply(l, (x, k) => ({ num: x.number, cust: x.customerName, grade: x.grade, ref: x.customerRef, idate: fdate(iso(x.invoiceDate)), due: x.dueDate ? `${fdate(iso(x.dueDate))} ${dueRel(x.dueDate)}` : '', so: x.quotationNumber, act: (x.activities || []).map((a) => `${a.type} ${a.summary}`).join(' '), sp: x.salesperson?.name, team: x.invoiceBranch, untaxed: x.untaxed, total: x.total, pay: x.status === 'Posted' ? pay(x) : '', status: x.status }[k]));
    if (g) l = [...l].sort((a, b) => String(gv(a, g)).localeCompare(String(gv(b, g))));
    return l;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, f, q, fl, fav, g, myId, cf.f]);
  const tot = list.length;
  const pages = Math.max(1, Math.ceil(tot / PER));
  const pg = Math.min(page, pages);
  const pageRows = list.slice((pg - 1) * PER, pg * PER);
  const from = tot ? (pg - 1) * PER + 1 : 0;
  const to = Math.min(pg * PER, tot);
  const live = list.filter((x) => x.status !== 'Cancelled');
  const sumUntaxed = live.reduce((a, x) => a + (x.untaxed || 0), 0);
  const sum = live.reduce((a, x) => a + (x.total || 0), 0);
  const due = list.filter(unpaid).reduce((a, x) => a + amountDue(x), 0);

  const flab = (k) => (FILT.find((x) => x && x[0] === k) || [k, k])[1];
  const togF = (k) => { setFl((x) => (x.includes(k) ? x.filter((y) => y !== k) : [...x, k])); setPage(1); };
  const fi = (on, l, onClick) => <button type="button" key={l} className={`oi ${on ? 'on' : ''}`} onClick={onClick}>{l}</button>;
  const actRun = async (fn) => {
    try {
      const d = await fn();
      const pend = (d.activities || []).filter((a) => !a.done).sort((a, b) => new Date(a.due) - new Date(b.due));
      setRows((rs) => (rs || []).map((r) => (r._id === d._id ? { ...r, activities: pend } : r)));
      setActRec((r) => (r ? { ...r, activities: pend } : r));
      return true;
    } catch (e) { if (!isQuietError(e)) toast(errMsg(e)); return false; }
  };

  const searchBox = (
    <div className="osb" data-pop>
      <I n="search" />
      {quote && <span className="ofac"><span style={{ color: 'var(--acc)', display: 'flex' }}><I n="filter" /></span>Sales Order{all[0]?.quotationNumber ? `: ${all[0].quotationNumber}` : ''}<button type="button" onClick={() => setSp({})} aria-label="Remove filter"><I n="x" /></button></span>}
      {fl.length > 0 && <span className="ofac"><span style={{ color: 'var(--acc)', display: 'flex' }}><I n="filter" /></span>{fl.map(flab).join(' or ')}<button type="button" onClick={() => setFl([])} aria-label="Remove filters"><I n="x" /></button></span>}
      {g && <span className="ofac"><span style={{ color: '#017e84', display: 'flex' }}><I n="layers" /></span>{(GRP.find((x) => x && x[0] === g) || [])[1]}<button type="button" onClick={() => setG('')} aria-label="Remove grouping"><I n="x" /></button></span>}
      {fav && <span className="ofac"><span style={{ color: '#e9a03b', display: 'flex' }}><I n="star" /></span>{(FAV.find((x) => x[0] === fav) || [])[1]}<button type="button" onClick={() => setFav('')} aria-label="Remove favourite"><I n="x" /></button></span>}
      <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search invoice, sales order, customer..." aria-label="Search invoices" />
      <button type="button" className="otog" onClick={() => togglePop('srch')} aria-label="Toggle search panel"><I n="chevron-down" /></button>
      {pop === 'srch' && (
        <div className="odrop osp">
          <div><h6><span style={{ color: 'var(--acc)', display: 'flex' }}><I n="filter" /></span>Filters</h6>
            {FILT.map((x, i) => (!x ? <div key={`s${i}`} className="osep" /> : fi(fl.includes(x[0]), x[1], () => togF(x[0]))))}
          </div>
          <div><h6><span style={{ color: '#017e84', display: 'flex' }}><I n="layers" /></span>Group By</h6>
            {GRP.map((x, i) => (!x ? <div key={`g${i}`} className="osep" /> : fi(g === x[0], x[1], () => { setG(g === x[0] ? '' : x[0]); setPage(1); })))}
          </div>
          <div><h6><span style={{ color: '#e9a03b', display: 'flex' }}><I n="star" /></span>Favorites</h6>
            {FAV.map(([k, l]) => fi(fav === k, l, () => { setFav(fav === k ? '' : k); setPage(1); }))}
            <div className="osep" /><div className="sm muted" style={{ padding: '4px 10px', maxWidth: 220 }}>Unpaid = Status is Posted and Payment is Not Paid or Partially Paid.</div>
          </div>
        </div>
      )}
    </div>
  );

  const COLS = 13;
  const body = [];
  let lastG = null;
  pageRows.forEach((x) => {
    if (g) {
      const k = gv(x, g);
      if (k !== lastG) {
        lastG = k;
        const it = list.filter((y) => gv(y, g) === k);
        body.push(<tr key={`g-${k}`} className="click" onClick={() => setGc((c) => ({ ...c, [k]: !c[k] }))}><td colSpan={COLS - 3} style={{ background: 'var(--fill)', fontWeight: 600 }}><I n={gc[k] ? 'chevron-right' : 'chevron-down'} /> {k} <span className="muted">({it.length})</span></td><td className="r num" style={{ background: 'var(--fill)', fontWeight: 600 }}>{money(it.filter((y) => y.status !== 'Cancelled').reduce((a, y) => a + (y.untaxed || 0), 0))}</td><td className="r num" style={{ background: 'var(--fill)', fontWeight: 600 }}>{money(it.filter((y) => y.status !== 'Cancelled').reduce((a, y) => a + (y.total || 0), 0))}</td><td colSpan={2} style={{ background: 'var(--fill)' }} /></tr>);
      }
      if (gc[k]) return;
    }
    const late = overdue(x);
    body.push(
      <tr key={x._id} className="click" onClick={() => navigate(`/crm/invoices/${x._id}`)}>
        <td><span className="mono b" style={{ color: 'var(--ink)' }}>{x.number}</span></td>
        <td><b style={{ color: 'var(--ink)' }}>{x.customerName}</b></td>
        <td>{x.grade || <span className="muted">—</span>}</td>
        <td>{x.customerRef || <span className="muted">—</span>}</td>
        <td style={{ whiteSpace: 'nowrap' }}>{fdate(iso(x.invoiceDate))}</td>
        <td style={{ whiteSpace: 'nowrap', color: late ? 'var(--bad)' : undefined }}>{x.status === 'Posted' && pay(x) !== 'Paid' && x.dueDate ? dueRel(x.dueDate) : (x.dueDate ? fdate(iso(x.dueDate)) : '—')}</td>
        <td><span className="mono">{x.quotationNumber}</span></td>
        <td onClick={(e) => e.stopPropagation()}><ActsCell acts={x.activities} onOpen={() => setActRec(x)} /></td>
        <td>{x.salesperson ? <Person n={x.salesperson.name} /> : <span className="muted">—</span>}</td>
        <td>{x.invoiceBranch || <span className="muted">—</span>}</td>
        <td className="r num">{money(x.untaxed)}</td>
        <td className="r num b">{money(x.total)}</td>
        <td>{x.status === 'Posted' ? <Pill t={pay(x)} tone={PTONE[pay(x)]} /> : <span className="muted">—</span>}</td>
        <td><Pill t={x.status} tone={ITONE[x.status]} /></td>
      </tr>,
    );
  });

  return (
    <div className="fitroot">
      <Head icon="receipt" t="Invoices" sub={<>Created from a <b>Sales Order</b> with Create Invoice. Draft → Posted, then Register Payment (Not Paid → Partially Paid → Paid).</>}
        acts={<Btn t="Quotations" ic="file-text" k="s" onClick={() => navigate('/crm/quotes')} />} />
      <section className="card fitcard" style={{ overflow: 'visible' }}>
        <div className="row wrap" style={{ padding: '12px 14px 0' }}>
          <Seg opts={[['All', 'All'], ...ST.map((s) => [`${s} · ${all.filter((x) => x.status === s).length}`, s]), [`Overdue · ${all.filter(overdue).length}`, 'Overdue']]} value={f} onChange={(v) => { setF(v); setPage(1); }} />
          <span className="sp" /><span className="sm muted">Outstanding <b className="num">{money(due)}</b></span>
        </div>
        <div className="ltool">
          <div className="ocpc">{searchBox}</div>
          <div className="ocpr"><FilterToggle on={cf.on} count={cf.count} onClick={() => { cf.setOn(!cf.on); setPage(1); }} /><div className="opg">
            <span className="rng">{from}-{to} / {tot}</span>
            <button type="button" className="oib" disabled={pg === 1} onClick={() => setPage(1)} aria-label="First page"><I n="chevrons-left" /></button>
            <button type="button" className="oib" disabled={pg === 1} onClick={() => setPage(pg - 1)} aria-label="Previous page"><I n="chevron-left" /></button>
            <button type="button" className="oib" disabled={pg === pages} onClick={() => setPage(pg + 1)} aria-label="Next page"><I n="chevron-right" /></button>
            <button type="button" className="oib" disabled={pg === pages} onClick={() => setPage(pages)} aria-label="Last page"><I n="chevrons-right" /></button>
          </div></div>
        </div>
        {pageRows.length || cf.active ? (
          <div className="tw" data-fs=""><table className="tbl">
            <thead><tr><th>Number</th><th>Customer</th><th>Grade</th><th>Reference</th><th>Invoice Date</th><th>Due Date</th><th>Sales Order</th><th>Activities</th><th>Salesperson</th><th>Sales Team</th><th className="r">Tax Excluded</th><th className="r">Total</th><th>Payment</th><th>Status</th></tr>
              {cf.on && <FilterRow cf={cf} onChange={() => setPage(1)} cols={[['num', 'Number'], ['cust', 'Customer'], ['grade', 'Grade'], ['ref', 'Reference'], ['idate', 'Invoice Date'], ['due', 'Due Date'], ['so', 'Sales Order'], ['act', 'Activities'], ['sp', 'Salesperson'], ['team', 'Sales Team'], ['untaxed', 'Tax Excluded'], ['total', 'Total'], ['pay', 'Payment'], ['status', 'Status']]} />}</thead>
            <tbody>{!pageRows.length && <NoMatchRow span={14} onClear={cf.clear} />}{body.map((r, i) => <Fragment key={r.key || i}>{r}</Fragment>)}</tbody>
            <tfoot><tr><td colSpan={10} /><td className="r num">{money(sumUntaxed)}</td><td className="r num">{money(sum)}</td><td colSpan={2} /></tr></tfoot>
          </table></div>
        ) : <div className="empty">{rows === null ? 'Loading…' : all.length ? 'No invoices in this view.' : <>No invoices yet. Confirm a quotation as a <b>Sales Order</b>, then click <b>Create Invoice</b>.</>}</div>}
      </section>
      {actRec && <ActsDlg rec={actRec} canWrite={canWrite} onClose={() => setActRec(null)}
        onSave={(b) => actRun(async () => { const d = await crmApi.invoiceActivity(actRec._id, b); toast(b.mode === 'plan' ? 'Activity scheduled' : 'Activity done'); return d; })}
        onDone={(aid) => actRun(async () => { const d = await crmApi.invoiceActivityDone(actRec._id, aid); toast('Activity done'); return d; })} />}
    </div>
  );
};

export default CrmInvoicesPage;
