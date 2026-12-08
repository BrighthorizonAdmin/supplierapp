// Buvvas CRM — one invoice (created from a Sales Order). Draft → Posted → Paid; Preview / Print; Send by Email.
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { I, Pill, Av, Btn, Card, Note, Dlg, OB, Ofr, fdate, iso, useToast } from '../ui/kit';
import { Lin, Lsel, Lrow, Feed } from '../ui/LeadParts';
import { useCrmPage } from '../layout/CrmLayout';
import { crmApi, errMsg, isQuietError } from '../crmApi';
import { usePermission } from '../../../routes/ProtectedRoute';
import { ITONE, PTONE, TERMS, money, lineAmt, calc, overdue, amountDue, DocPreview, SendDrawer, sortTl, ActsDlg, FollowersDlg } from '../ui/QuoteParts';

const Sec = ({ ic, t, c, children }) => <section className="sec" style={{ '--ch': `var(${c})` }}><h4><span className="sico"><I n={ic} /></span>{t}</h4>{children}</section>;
const ISTEPS = ['Draft', 'Posted'];

const CrmInvoicePage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { hasPermission } = usePermission();
  const canWrite = hasPermission('crm:write');
  const meName = useSelector((s) => s.auth.user?.name) || '';
  const [v, setV] = useState(null);
  const [dlg, setDlg] = useState(null);
  const [note, setNote] = useState('');
  const [pay, setPay] = useState({ ref: '', date: iso(new Date()), amount: '' });
  useCrmPage('Invoice', 'f');
  const fail = (e) => { if (!isQuietError(e)) toast(errMsg(e)); };

  useEffect(() => { setV(null); crmApi.invoice(id).then(setV).catch((e) => { fail(e); navigate('/crm/invoices'); }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);
  if (!v) return <div className="empty">Loading…</div>;

  const draft = v.status === 'Draft';
  const ro = !canWrite || !draft;
  const t = calc(v.lines);
  const local = v.taxType !== 'Interstate';
  const run = async (fn, msg) => { try { const d = await fn(); setV(d); if (msg) toast(msg); return d; } catch (e) { fail(e); return null; } };
  const save = (patch) => { setV((x) => ({ ...x, ...patch })); run(() => crmApi.updateInvoice(v._id, patch)); };
  const act = (a, body, msg) => run(() => crmApi.invoiceAction(v._id, a, body), msg);
  const qid = v.quotation?._id || v.quotation;
  const oppId = v.opportunity?._id;
  const late = overdue(v);
  const pst = v.paymentStatus || 'Not Paid';
  const due = amountDue(v);
  const paidAny = (Number(v.amountPaid) || 0) > 0;
  const pend = (v.activities || []).filter((a) => !a.done).sort((a, b) => new Date(a.due) - new Date(b.due));

  const acts = canWrite && <>
    {v.status === 'Draft' && <Btn t="Post" ic="check" k="p" onClick={() => act('post', null, 'Invoice posted')} />}
    {v.status === 'Posted' && pst !== 'Paid' && <Btn t="Register Payment" ic="credit-card" k="p" onClick={() => { setPay({ ref: '', date: iso(new Date()), amount: String(due) }); setDlg({ k: 'pay' }); }} />}
    {v.status !== 'Cancelled' && <Btn t="Send by Email" ic="mail" k="s" onClick={() => setDlg({ k: 'send' })} />}
    <Btn t="Preview" ic="eye" k="s" onClick={() => setDlg({ k: 'preview' })} />
    {['Posted', 'Cancelled'].includes(v.status) && !paidAny && <Btn t="Reset to Draft" ic="rotate-ccw" k="s" onClick={() => act('draft', null, 'Reset to draft')} />}
    {['Draft', 'Posted'].includes(v.status) && !paidAny && <Btn t="Cancel" ic="ban" k="s" onClick={() => setDlg({ k: 'cancel' })} />}
    <Btn t="Add Follower" ic="user-plus" k="s" onClick={() => setDlg({ k: 'followers' })} />
  </>;
  const cur = ISTEPS.indexOf(v.status);

  const top = (
    <div className="row wrap" style={{ gap: 12, marginBottom: 12 }}>
      <div style={{ lineHeight: 1.25, minWidth: 0 }}>
        <a className="sm" style={{ color: 'var(--acc)', cursor: 'pointer' }} onClick={() => navigate('/crm/invoices')}>Invoices</a>
        <div className="b">{v.number}</div>
      </div>
      <div className="sp" style={{ display: 'flex', justifyContent: 'center' }}>
        <div className="smart">
          {qid && <button type="button" onClick={() => navigate(`/crm/quotes/${qid}`)}><span className="sico" style={{ '--ch': 'var(--ch-note)' }}><I n="file-text" /></span><span><span className="sm" style={{ fontWeight: 500 }}>Sales Order</span><b className="mono">{v.quotationNumber}</b></span></button>}
          {oppId && <button type="button" onClick={() => navigate(`/crm/opps/${oppId}`)}><span className="sico" style={{ '--ch': 'var(--c-crm)' }}><I n="target" /></span><span><span className="sm" style={{ fontWeight: 500 }}>Opportunity</span><b style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block' }}>{v.opportunity.name}</b></span></button>}
        </div>
      </div>
    </div>
  );

  const main = (
    <div className="card" data-fs="">
      <div className="row wrap" style={{ padding: 12, borderBottom: '1px solid var(--line)' }}>
        {acts}<span className="sp" />
        <div className="stagebar" role="group" aria-label="Invoice status">{ISTEPS.map((s, i) => <button type="button" key={s} disabled className={i === cur ? 'on' : i < cur ? 'done' : ''} aria-pressed={i === cur}>{s}</button>)}</div>
      </div>
      {v.status === 'Cancelled' && <div style={{ margin: '16px 20px 0' }}><Note tone="bad" ic="ban"><b>Cancelled.</b> Reset it to draft to use it again, or create a new invoice from the Sales Order.</Note></div>}
      {v.status === 'Posted' && pst === 'Paid' && <div style={{ margin: '16px 20px 0' }}><Note tone="good" ic="circle-check"><b>Paid</b>{v.paidAt ? ` on ${fdate(iso(v.paidAt))}` : ''}{v.paymentRef ? ` · Ref ${v.paymentRef}` : ''}</Note></div>}
      {v.status === 'Posted' && pst === 'Partially Paid' && <div style={{ margin: '16px 20px 0' }}><Note tone="warn" ic="credit-card"><b>Partially Paid</b> · received {money(v.amountPaid)} · amount due <b>{money(due)}</b></Note></div>}
      {(v.share || 100) < 100 && <div style={{ margin: '16px 20px 0' }}><Note tone="info" ic="receipt"><b>Part invoice</b> · {v.share}% of Sales Order {v.quotationNumber}.</Note></div>}
      {late && <div style={{ margin: '16px 20px 0' }}><Note tone="bad" ic="alarm-clock"><b>Overdue</b> since {fdate(iso(v.dueDate))}.</Note></div>}
      <div className="hero">
        <div className="row wrap" style={{ gap: 8, marginBottom: 6 }}><span className="mono">{v.number}</span><Pill t={v.status} tone={ITONE[v.status]} />{v.status === 'Posted' && <Pill t={pst} tone={PTONE[pst]} />}{late && <Pill t="Overdue" tone="bad" />}</div>
        <div className="title-in" style={{ fontSize: 26, fontWeight: 600, padding: '2px 0 8px' }}>{v.customerName}</div>
        <div className="hstats">
          <div className="hstat" style={{ '--ch': 'var(--ch-call)' }}><span className="lb">Total</span><div className="hv num">{money(t.total)}</div></div>
          <div className="hstat" style={{ '--ch': 'var(--c-crm)' }}><span className="lb">Amount due</span><div className="hv num">{money(v.status === 'Cancelled' ? 0 : due)}</div></div>
          <div className="hstat" style={{ '--ch': 'var(--ch-note)' }}><span className="lb">{local ? 'CGST + SGST' : 'IGST'}</span><div className="hv num">{money(t.tax)}</div></div>
          <div className="hstat" style={{ '--ch': 'var(--c-svc)' }}><span className="lb">Salesperson</span><div className="row" style={{ gap: 7, height: 28 }}><Av n={v.salesperson?.name || 'Unassigned'} /><b style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.salesperson?.name || 'Unassigned'}</b></div></div>
          <div className="hstat" style={{ '--ch': 'var(--ch-act)' }}><span className="lb">Due date</span><div className="hv" style={{ fontSize: 15, color: late ? 'var(--bad)' : undefined }}>{v.dueDate ? fdate(iso(v.dueDate)) : '—'}</div></div>
        </div>
      </div>
      <div className="secs">
        <Sec ic="building-2" t="Customer" c="--c-crm">
          <Lrow label="Customer"><span className="clip">{v.customerName}</span></Lrow>
          <Lrow label="Address" cls="laddr"><span>{v.address || <span className="muted">—</span>}</span></Lrow>
          <Lrow label="GSTIN"><span className="mono">{v.gstin || '—'}</span></Lrow>
          <Lrow label="Grade of customer"><span>{v.grade || '—'}</span></Lrow>
          <Lrow label="Attention" id="att"><Lin id="att" v={v.attention} disabled={ro} onSave={(x) => save({ attention: x })} /></Lrow>
          <Lrow label="GST Treatment"><span>{v.gstTreatment || '—'}</span></Lrow>
          <Lrow label="Customer Reference" id="cref"><Lin id="cref" v={v.customerRef} disabled={ro} onSave={(x) => save({ customerRef: x })} /></Lrow>
        </Sec>
        <Sec ic="receipt" t="Invoice" c="--ch-note">
          <Lrow label="Invoice Date" id="idate"><Lin id="idate" type="date" v={iso(v.invoiceDate)} disabled={ro} onSave={(x) => save({ invoiceDate: x })} /></Lrow>
          <Lrow label="Payment Terms" id="pt"><Lsel id="pt" v={v.paymentTerms} opts={TERMS} disabled={ro} onSave={(x) => save({ paymentTerms: x })} /></Lrow>
          <Lrow label="Due Date" id="ddate"><Lin id="ddate" type="date" v={iso(v.dueDate)} disabled={ro} onSave={(x) => save({ dueDate: x })} /></Lrow>
          <Lrow label="Tax Type"><span>{local ? 'Local (CGST + SGST)' : 'Interstate (IGST)'}</span></Lrow>
          <Lrow label="Invoice Branch"><span>{v.invoiceBranch || '—'}</span></Lrow>
          <Lrow label="Sales Order">{qid ? <a style={{ color: 'var(--acc)', cursor: 'pointer' }} onClick={() => navigate(`/crm/quotes/${qid}`)}>{v.quotationNumber}</a> : '—'}</Lrow>
          <Lrow label="Salesperson"><span>{v.salesperson?.name || '—'}</span></Lrow>
        </Sec>
      </div>
      <div style={{ borderTop: '1px solid var(--line)', marginTop: 8, padding: '12px 16px 16px' }}>
        <div className="row" style={{ gap: 4, marginBottom: 8 }}><span className="lf-tab on">Invoice Lines</span></div>
        <div className="tw"><table className="tbl">
          <thead><tr><th>Product</th><th>Description</th><th className="r">Quantity</th><th>UoM</th><th className="r">Unit Price</th><th className="r">Taxes</th><th className="r">Disc.%</th><th className="r">Tax excl.</th></tr></thead>
          <tbody>{(v.lines || []).map((l, i) => (l.kind !== 'product'
            ? <tr key={l._id || i}><td colSpan={8} style={l.kind === 'section' ? { fontWeight: 700 } : { fontStyle: 'italic', color: 'var(--muted)', whiteSpace: 'pre-line' }}>{l.description}</td></tr>
            : <tr key={l._id || i}><td><b>{l.name}</b></td><td className="sm" style={{ whiteSpace: 'pre-line' }}>{l.description}</td><td className="r num">{l.qty}</td><td>{l.uom}</td><td className="r num">{money(l.price)}</td><td className="r"><Pill t={`GST ${l.gst}%`} /></td><td className="r num">{l.disc || 0}</td><td className="r num b">{money(lineAmt(l))}</td></tr>))}</tbody>
        </table></div>
        <p className="sm muted" style={{ margin: '8px 0 0' }}>Lines come from the Sales Order. To change them, cancel this invoice, change the quotation, then invoice again.</p>
        <div className="row" style={{ alignItems: 'flex-start', gap: 24, marginTop: 14 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <label className="sm muted" htmlFor="i-narr">Narration</label>
            <textarea id="i-narr" className="lf-in" rows={2} style={{ height: 'auto', lineHeight: 1.6, resize: 'vertical', margin: '4px 0 12px' }} key={`n${(v.narration || '').length}`} defaultValue={v.narration || ''} disabled={ro} placeholder="Any remark for this invoice" onBlur={(e) => e.target.value !== (v.narration || '') && save({ narration: e.target.value })} />
            <label className="sm muted" htmlFor="i-terms">Terms and conditions</label>
            <textarea id="i-terms" className="lf-in" rows={5} style={{ height: 'auto', lineHeight: 1.6, resize: 'vertical', marginTop: 4 }} key={`t${(v.terms || '').length}`} defaultValue={v.terms || ''} disabled={ro} onBlur={(e) => e.target.value !== (v.terms || '') && save({ terms: e.target.value })} />
          </div>
          <div style={{ minWidth: 260 }}>
            {[['Untaxed Amount', t.untaxed], ...(local ? [['SGST', t.tax / 2], ['CGST', t.tax / 2]] : [['IGST', t.tax]])].map(([a, b]) => <div key={a} className="row" style={{ justifyContent: 'space-between', padding: '3px 0' }}><span className="muted">{a}:</span><span className="num">{money(b)}</span></div>)}
            <div className="row" style={{ justifyContent: 'space-between', padding: '8px 0 0', borderTop: '1px solid var(--line)', marginTop: 4 }}><b>Total:</b><b className="num" style={{ fontSize: 17 }}>{money(t.total)}</b></div>
            {paidAny && <div className="row" style={{ justifyContent: 'space-between', padding: '4px 0' }}><span className="muted">Paid:</span><span className="num">{money(v.amountPaid)}</span></div>}
            {v.status === 'Posted' && <div className="row" style={{ justifyContent: 'space-between', padding: '4px 0' }}><span className="muted">Amount due:</span><b className="num">{money(due)}</b></div>}
          </div>
        </div>
      </div>
    </div>
  );

  const side = (
    <>
    {(v.payments || []).length > 0 && (
      <Card t="Payments" sub={`Received ${money(v.amountPaid)} · due ${money(due)}`}>
        {v.payments.map((p) => <div key={p._id} className="row" style={{ padding: '5px 0', gap: 8 }}><I n="credit-card" /><span>{fdate(iso(p.date))}</span>{p.ref && <span className="sm muted">Ref {p.ref}</span>}<span className="sp" /><b className="num">{money(p.amount)}</b></div>)}
      </Card>
    )}
    {(v.followers || []).length > 0 && (
      <Card t="Followers" act={canWrite && <button type="button" className="oib" onClick={() => setDlg({ k: 'followers' })} aria-label="Add follower"><I n="user-plus" /></button>}>
        <div className="row wrap" style={{ gap: 10 }}>{v.followers.map((x) => <span key={x._id} className="row" style={{ gap: 6 }}><Av n={x.name || ''} />{x.name}</span>)}</div>
      </Card>
    )}
    <Card t="Activities" act={canWrite && <Btn t="Schedule" ic="clock" k="s" onClick={() => setDlg({ k: 'acts' })} />}>
      {pend.length ? pend.map((a) => (
        <div key={a._id} className="row" style={{ gap: 8, padding: '5px 0', alignItems: 'flex-start' }}>
          <span style={{ color: iso(a.due) < iso(new Date()) ? 'var(--bad)' : 'var(--muted)', display: 'flex', marginTop: 2 }}><I n="clock" /></span>
          <div style={{ flex: 1, minWidth: 0 }}><b>{a.type}</b>{a.summary && a.summary !== a.type ? `: ${a.summary}` : ''}<div className="sm muted">Due {fdate(iso(a.due))}{a.assignedTo?.name ? ` · ${a.assignedTo.name}` : ''}</div></div>
          {canWrite && <button type="button" className="oib" title="Mark Done" onClick={() => run(() => crmApi.invoiceActivityDone(v._id, a._id), 'Activity done')} aria-label="Mark done"><I n="check" /></button>}
        </div>)) : <p className="sm muted" style={{ margin: 0 }}>No planned activities.</p>}
    </Card>
    <Card t="Timeline">
      {canWrite && (
        <div style={{ marginBottom: 10 }}>
          <textarea className="field" rows={2} placeholder="Log an internal note…" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Internal note" />
          <div className="row" style={{ marginTop: 6 }}><span className="sp" /><Btn t="Log note" ic="sticky-note" k="s" onClick={async () => { if (!note.trim()) { toast('Write the note first'); return; } if (await run(() => crmApi.invoiceNote(v._id, note), 'Note saved')) setNote(''); }} /></div>
        </div>
      )}
      <Feed acts={sortTl(v.timeline)} />
    </Card>
    </>
  );

  return (
    <div className="fitroot">
      {top}
      <div className="grid g12" style={{ gridTemplateColumns: 'minmax(0,1fr) 380px', alignItems: 'start' }}>
        {main}
        <div className="grid lside" data-fs="" style={{ alignContent: 'start' }}>{side}</div>
      </div>
      {dlg?.k === 'preview' && <DocPreview doc={v} kind="invoice" onClose={() => setDlg(null)} onSend={canWrite && v.status !== 'Cancelled' ? () => setDlg({ k: 'send' }) : undefined} />}
      {dlg?.k === 'send' && <SendDrawer title="Send invoice by email" to0="" subject0={`Invoice ${v.number} from Buvvas`}
        body0={`Dear ${v.attention || 'Sir / Madam'},\n\nPlease find attached invoice ${v.number} for ${money(t.total)}${v.dueDate ? `, due on ${fdate(iso(v.dueDate))}` : ''}.\n\nRegards,\n${meName}\nBuvvas`}
        onClose={() => setDlg(null)} onSend={async (b) => { const d = await run(() => crmApi.sendInvoice(v._id, b), 'Saved on the timeline'); if (d) setDlg(null); return !!d; }} />}
      {dlg?.k === 'pay' && (
        <Dlg title="Register Payment" size="sm" onClose={() => setDlg(null)} foot={<><OB t="Create Payment" cls="p" onClick={async () => { const d = await act('pay', { amount: pay.amount, paymentRef: pay.ref, paidAt: pay.date }); if (d) { toast(d.paymentStatus === 'Paid' ? 'Payment registered. Invoice paid' : `Payment registered. Amount due ${money(amountDue(d))}`); setDlg(null); } }} /><OB t="Cancel" onClick={() => setDlg(null)} /></>}>
          <Ofr label="Amount Due"><span className="oro num">{money(due)}</span></Ofr>
          <Ofr label="Amount" id="pamt"><input className="oin num" type="number" min="0" step="any" id="od-pamt" value={pay.amount} onChange={(e) => setPay((x) => ({ ...x, amount: e.target.value }))} /></Ofr>
          <Ofr label="Payment Date" id="pdate"><input className="oin" type="date" id="od-pdate" value={pay.date} onChange={(e) => setPay((x) => ({ ...x, date: e.target.value }))} /></Ofr>
          <Ofr label="Memo / Reference" id="pref"><input className="oin" id="od-pref" value={pay.ref} placeholder="e.g. UTR or cheque number" onChange={(e) => setPay((x) => ({ ...x, ref: e.target.value }))} /></Ofr>
        </Dlg>
      )}
      {dlg?.k === 'cancel' && (
        <Dlg title="Cancel invoice" size="sm" nofocus onClose={() => setDlg(null)} foot={<><OB t="Cancel invoice" cls="p" onClick={async () => { if (await act('cancel', null, 'Invoice cancelled')) setDlg(null); }} /><OB t="Keep it" onClick={() => setDlg(null)} /></>}>
          <p style={{ margin: 0 }}>Cancel <b>{v.number}</b>? Its amount goes back to the balance of the Sales Order.</p>
        </Dlg>
      )}
      {dlg?.k === 'followers' && <FollowersDlg rec={v} onClose={() => setDlg(null)} onSet={(uid, add) => run(() => crmApi.invoiceFollower(v._id, uid, add), add ? 'Follower added' : 'Follower removed')} />}
      {dlg?.k === 'acts' && <ActsDlg rec={{ ...v, activities: [] }} canWrite={canWrite} onClose={() => setDlg(null)} onSave={(b) => run(() => crmApi.invoiceActivity(v._id, b), b.mode === 'plan' ? 'Activity scheduled' : 'Activity done')} onDone={(aid) => run(() => crmApi.invoiceActivityDone(v._id, aid), 'Activity done')} />}
    </div>
  );
};

export default CrmInvoicePage;
