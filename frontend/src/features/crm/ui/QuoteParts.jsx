// Buvvas CRM — shared parts for Quotations and Invoices: totals, status colours, the email panel and
// the Preview (printable document) used for a quotation, a pro-forma invoice and an invoice.
import { useRef, useState } from 'react';
import { I, Btn, Drawer, Dlg, OB, Ofr, Person, fdate, iso, TODAY } from './kit';
import { SchedDlg } from './LeadDialogs';
import { AICON } from './LeadParts';
import { useCrm } from '../store/CrmStore';
import { emailsOk, EMAIL_HINT } from '../crmApi';

export const QSTAGES = ['Draft', 'Quotation', 'Quotation Sent', 'Sales Order'];
export const QTONE = { Draft: '', Quotation: 'info', 'Quotation Sent': 'vio', 'Sales Order': 'good', Cancelled: 'bad' };
export const ITONE = { Draft: '', Posted: 'good', Paid: 'good', Cancelled: 'bad' };
export const PTONE = { 'Not Paid': 'bad', 'Partially Paid': 'warn', Paid: 'good' };
export const TERMS = ['Immediate', '15 days', '30 days', '45 days'];
export const GSTT = ['Registered Business - Regular', 'Registered Business - Composition', 'Unregistered Business', 'Consumer', 'Overseas', 'Special Economic Zone'];
export const GRADES = ['A', 'B', 'C', 'D'];
export const UOMS = ['Unit(s)', 'Nos', 'Licence', 'User', 'Month', 'Year', 'Hour', 'Day', 'Set', 'Kg'];

export const money = (n) => `₹${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const lineAmt = (l) => r2((Number(l.qty) || 0) * (Number(l.price) || 0) * (1 - (Number(l.disc) || 0) / 100));
// same rule as the server: Local = CGST + SGST (half each), Interstate = IGST
export const calc = (lines) => {
  let untaxed = 0; let tax = 0;
  (lines || []).filter((l) => (l.kind || 'product') === 'product').forEach((l) => { const b = lineAmt(l); untaxed += b; tax += (b * (Number(l.gst) || 0)) / 100; });
  return { untaxed: r2(untaxed), tax: r2(tax), total: r2(untaxed + tax) };
};
// price of a product on a price list: its special price, else the list price less the list's discount
export const priceFor = (p, pl) => {
  if (!p) return 0;
  if (!pl) return Number(p.price) || 0;
  const it = (pl.items || []).find((x) => String(x.product?._id || x.product) === String(p._id));
  return it ? Number(it.price) || 0 : r2((Number(p.price) || 0) * (1 - (Number(pl.discount) || 0) / 100));
};
export const overdue = (inv) => inv.status === 'Posted' && inv.paymentStatus !== 'Paid' && inv.dueDate && iso(inv.dueDate) < iso(new Date());
export const amountDue = (inv) => r2((Number(inv.total) || 0) - (Number(inv.amountPaid) || 0));
// "In 26 days" / "Today" / "4 days ago" (the due-date column of the invoices list)
export const dueRel = (d) => {
  if (!d) return '';
  const days = Math.round((new Date(`${iso(d)}T00:00:00`) - new Date(`${TODAY()}T00:00:00`)) / 864e5);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  return days > 0 ? `In ${days} days` : `${-days} days ago`;
};

/* ── activities: the clock in the list (Activities column) and the window it opens ── */
const actTone = (a) => { const d = iso(a.due); const T = TODAY(); return d < T ? 'var(--bad)' : d === T ? '#d9822b' : 'var(--good, #2e9d5b)'; };
export const ActsCell = ({ acts = [], onOpen }) => {
  const a = acts[0];
  return (
    <button type="button" className="oib" style={{ width: 'auto', maxWidth: 200, gap: 5, padding: '0 4px', display: 'inline-flex', flexDirection: 'row', alignItems: 'center', whiteSpace: 'nowrap', color: a ? actTone(a) : 'var(--muted)' }} onClick={(e) => { e.stopPropagation(); onOpen(); }} title={a ? `${a.type}: ${a.summary || ''} · due ${fdate(iso(a.due))}` : 'Schedule an activity'} aria-label="Activities">
      <I n={a ? (AICON[a.type] || 'clock') : 'clock'} />{a && <span className="sm" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.summary || a.type}{acts.length > 1 ? ` +${acts.length - 1}` : ''}</span>}
    </button>
  );
};
// rec: the quotation / invoice; onSave(body) schedules; onDone(aid) marks done. Opens straight on Schedule Activity when nothing is planned.
export const ActsDlg = ({ rec, canWrite, onClose, onSave, onDone }) => {
  const acts = (rec.activities || []).filter((a) => !a.done);
  const [sched, setSched] = useState(!acts.length); const [no, setNo] = useState(0); // no: a new number opens an empty form (Done & Schedule Next)
  if (sched) {
    return <SchedDlg key={no} lead={rec} onClose={acts.length ? () => setSched(false) : onClose} onSave={async (b, mode) => { const ok = await onSave(b); if (ok && mode === 'next') setNo((x) => x + 1); else if (ok) onClose(); }} />;
  }
  return (
    <Dlg title={`Activities · ${rec.number || ''}`} size="sm" nofocus onClose={onClose} foot={<>{canWrite && <OB t="Schedule an activity" cls="p" onClick={() => setSched(true)} />}<OB t="Close" onClick={onClose} /></>}>
      {acts.map((a) => (
        <div key={a._id} className="row" style={{ gap: 10, padding: '8px 0', borderBottom: '1px solid var(--line)', alignItems: 'flex-start' }}>
          <span style={{ color: actTone(a), display: 'flex', marginTop: 2 }}><I n={AICON[a.type] || 'clock'} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <b>{a.type}</b>{a.summary && a.summary !== a.type ? `: ${a.summary}` : ''}
            <div className="sm muted">Due {fdate(iso(a.due))}{a.assignedTo?.name ? ` · ${a.assignedTo.name}` : ''}</div>
            {a.note && <div className="sm" style={{ whiteSpace: 'pre-line', marginTop: 2 }}>{a.note}</div>}
          </div>
          {canWrite && <OB t="Mark Done" onClick={() => onDone(a._id)} />}
        </div>
      ))}
    </Dlg>
  );
};

/* ── Add Follower: people who can see and follow this quotation / invoice ── */
export const FollowersDlg = ({ rec, onClose, onSet }) => {
  const { users } = useCrm();
  const [pick, setPick] = useState('');
  const fl = rec.followers || [];
  const ids = fl.map((f) => f._id || f);
  return (
    <Dlg title="Add Follower" size="sm" nofocus onClose={onClose} foot={<><OB t="Add" cls="p" onClick={async () => { if (!pick) return; if (await onSet(pick, true)) setPick(''); }} /><OB t="Close" onClick={onClose} /></>}>
      <Ofr label="Follower" id="fol"><select className="oin" id="od-fol" value={pick} onChange={(e) => setPick(e.target.value)}><option value="" />{users.filter((u) => u.crm !== false && !ids.includes(u._id)).map((u) => <option key={u._id} value={u._id}>{u.name}</option>)}</select></Ofr>
      <p className="ohint" style={{ margin: '6px 0 10px' }}>A follower can open this record and see its timeline.</p>
      {fl.length ? fl.map((f) => <div key={f._id || f} className="row" style={{ padding: '5px 0' }}><Person n={f.name || 'User'} /><span className="sp" /><button type="button" className="oib" onClick={() => onSet(f._id || f, false)} aria-label={`Remove ${f.name}`}><I n="x" /></button></div>) : <div className="sm muted">No followers yet.</div>}
    </Dlg>
  );
};

/* Indian amount in words, e.g. "Rupees One Lakh Twenty Thousand Only" */
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`);
const three = (n) => `${n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ' ' : ''}` : ''}${n % 100 ? two(n % 100) : ''}`;
const words = (n) => {
  if (!n) return 'Zero';
  const parts = []; const cr = Math.floor(n / 1e7); n %= 1e7; const lk = Math.floor(n / 1e5); n %= 1e5; const th = Math.floor(n / 1e3); n %= 1e3;
  if (cr) parts.push(`${words(cr)} Crore`); if (lk) parts.push(`${two(lk)} Lakh`); if (th) parts.push(`${two(th)} Thousand`); if (n) parts.push(three(n));
  return parts.join(' ');
};
export const inWords = (amt) => { const a = Math.round((Number(amt) || 0) * 100); const r = Math.floor(a / 100); const p = a % 100; return `Rupees ${words(r)}${p ? ` and ${two(p)} Paise` : ''} Only`; };

/* ── the printable document (plain inline styles so it prints the same outside the app) ── */
const C = { ink: '#1d1f23', mute: '#6b7280', line: '#e5e7eb', fill: '#f5f6f8', acc: '#1b5bd0' };
const th = { textAlign: 'left', padding: '8px 8px', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.04em', color: C.mute, borderBottom: `1px solid ${C.line}`, background: C.fill };
const td = { padding: '8px 8px', fontSize: 12.5, borderBottom: `1px solid ${C.line}`, verticalAlign: 'top' };
const r = { textAlign: 'right', whiteSpace: 'nowrap' };

export const DocPaper = ({ doc, kind }) => {
  // kind: 'quote' | 'order' | 'proforma' | 'invoice'. Layout of the meeting's document: title + number, order date,
  // customer address (GSTIN, place of supply) with "Prepared by" and our company opposite, Attention, invoices,
  // About customer, lines (list price / offer price / taxes / amount), untaxed + tax + total, terms, signature.
  const T = { quote: 'Quotation', order: 'Sales Order', proforma: 'Pro-forma Invoice', invoice: doc.status === 'Draft' ? 'Draft Invoice' : 'Tax Invoice' }[kind];
  const t = calc(doc.lines);
  const local = doc.taxType !== 'Interstate';
  const date = kind === 'invoice' ? doc.invoiceDate : (doc.orderDate || doc.createdAt);
  const lines = doc.lines || [];
  const about = doc.customer?.about || '';
  const invs = kind !== 'invoice' ? (doc.invoices || []).filter((i) => i.status !== 'Cancelled') : [];
  const lbl = { fontSize: 11, textTransform: 'uppercase', color: C.mute, letterSpacing: '.04em' };
  const sec = (title, body) => <div style={{ marginTop: 18 }}><div style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>{title}</div>{body}</div>;
  const paid = Number(doc.amountPaid) || 0;
  return (
    <div style={{ fontFamily: 'Inter, Segoe UI, Arial, sans-serif', color: C.ink, background: '#fff', width: '100%', maxWidth: 820, margin: '0 auto', padding: '36px 40px', boxSizing: 'border-box' }}>
      <div style={{ borderBottom: `1px solid ${C.ink}`, paddingBottom: 10 }}>
        <div style={{ fontSize: 22, fontWeight: 700, color: C.acc }}>Buvvas</div>
      </div>
      <div style={{ fontSize: 26, marginTop: 16 }}>{T} <i style={{ fontWeight: 600 }}>{doc.number || 'New'}{kind !== 'invoice' && doc.revision ? `-R${doc.revision}` : ''}</i></div>
      <div style={{ fontSize: 13, marginTop: 6 }}><b>{kind === 'invoice' ? 'Invoice Date' : 'Order Date'}:</b> {fdate(iso(date || new Date()))}
        {kind === 'invoice' && <> &nbsp; <b>Due Date:</b> {doc.dueDate ? fdate(iso(doc.dueDate)) : '—'}</>}
        {(kind === 'quote' || kind === 'proforma') && doc.expiry && <> &nbsp; <b>Valid Until:</b> {fdate(iso(doc.expiry))}</>}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, marginTop: 18 }}>
        <div style={{ flex: 1, fontSize: 12.5, lineHeight: 1.5 }}>
          <div style={{ fontWeight: 700 }}>{kind === 'invoice' || kind === 'proforma' ? 'Bill To' : 'Customer Address'}</div>
          <div>{doc.customerName}</div>
          <div style={{ whiteSpace: 'pre-line' }}>{doc.address}</div>
          {doc.gstin && <div>GSTIN: {doc.gstin}</div>}
          {doc.state && <div>Place of Supply: {doc.state}</div>}
          {doc.attention && <div style={{ marginTop: 10 }}>Attention: {doc.customerName}{doc.attention ? `, ${doc.attention}` : ''}</div>}
        </div>
        <div style={{ textAlign: 'right', fontSize: 12.5, lineHeight: 1.5 }}>
          <div><b>Prepared by:</b> {doc.salesperson?.name || ''}</div>
          <div style={{ fontWeight: 700 }}>Buvvas</div>
          {doc.invoiceBranch && <div>Branch: {doc.invoiceBranch}</div>}
          <table style={{ borderCollapse: 'collapse', marginLeft: 'auto', marginTop: 6 }}><tbody>
            {[
              kind === 'invoice' ? ['Sales Order', doc.quotationNumber || doc.quotation?.number || ''] : ['Customer Reference', doc.customerRef],
              ['Payment Terms', doc.paymentTerms],
              ['Tax Type', local ? 'Local (CGST + SGST)' : 'Interstate (IGST)'],
            ].filter(([, b]) => b).map(([a, b]) => <tr key={a}><td style={{ padding: '1px 10px 1px 0', color: C.mute, textAlign: 'right' }}>{a}</td><td style={{ padding: '1px 0', fontWeight: 600, textAlign: 'right' }}>{b}</td></tr>)}
          </tbody></table>
        </div>
      </div>

      {invs.length > 0 && sec('Invoices', <div style={{ fontSize: 12.5, lineHeight: 1.6 }}>{invs.map((i) => <div key={i._id}><span style={{ color: C.acc }}>{i.number}</span> <span style={{ color: C.mute }}>Date: {fdate(iso(i.invoiceDate))} · {money(i.total)}</span></div>)}</div>)}
      {about && kind !== 'invoice' && sec(`About ${doc.customerName}`, <div style={{ fontSize: 12.5, lineHeight: 1.6, whiteSpace: 'pre-line' }}>{about}</div>)}

      {sec(kind === 'invoice' ? 'Invoice Lines' : 'Requirements and Rates', (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Product</th><th style={{ ...th, ...r }}>Quantity</th><th style={{ ...th, ...r }}>List Price</th><th style={{ ...th, ...r }}>Offer Price</th><th style={{ ...th, ...r }}>Taxes</th><th style={{ ...th, ...r }}>Amount</th></tr></thead>
          <tbody>
            {lines.length ? lines.map((l, i) => {
              if (l.kind === 'section') return <tr key={i}><td colSpan={6} style={{ ...td, fontWeight: 700, background: C.fill }}>{l.description}</td></tr>;
              if (l.kind === 'note') return <tr key={i}><td colSpan={6} style={{ ...td, fontStyle: 'italic', color: C.mute, whiteSpace: 'pre-line' }}>{l.description}</td></tr>;
              const offer = (Number(l.price) || 0) * (1 - (Number(l.disc) || 0) / 100);
              return (
                <tr key={i}>
                  <td style={td}><b>{l.name || l.product?.name || ''}</b>{l.description && l.description !== l.name && <div style={{ color: C.mute, marginTop: 2, whiteSpace: 'pre-line' }}>{l.description}</div>}</td>
                  <td style={{ ...td, ...r }}>{Number(l.qty) || 0} {l.uom}</td>
                  <td style={{ ...td, ...r }}>{money(l.price)}</td>
                  <td style={{ ...td, ...r }}>{money(offer)}</td>
                  <td style={{ ...td, ...r }}>{local ? `GST ${Number(l.gst) || 0}%` : `IGST ${Number(l.gst) || 0}%`}</td>
                  <td style={{ ...td, ...r, fontWeight: 600 }}>{money(lineAmt(l))}</td>
                </tr>
              );
            }) : <tr><td colSpan={6} style={{ ...td, color: C.mute }}>No lines.</td></tr>}
          </tbody>
        </table>
      ))}

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, marginTop: 16 }}>
        <div style={{ flex: 1, fontSize: 12, color: C.mute }}>
          <div style={lbl}>Amount in words</div>
          <div style={{ color: C.ink, fontWeight: 600, marginTop: 3 }}>{inWords(t.total)}</div>
        </div>
        <table style={{ borderCollapse: 'collapse', fontSize: 13, minWidth: 260 }}><tbody>
          <tr><td style={{ padding: '4px 0', color: C.mute }}>Untaxed Amount</td><td style={{ padding: '4px 0', ...r }}>{money(t.untaxed)}</td></tr>
          {local
            ? <><tr><td style={{ padding: '4px 0', color: C.mute }}>SGST</td><td style={{ padding: '4px 0', ...r }}>{money(t.tax / 2)}</td></tr><tr><td style={{ padding: '4px 0', color: C.mute }}>CGST</td><td style={{ padding: '4px 0', ...r }}>{money(t.tax / 2)}</td></tr></>
            : <tr><td style={{ padding: '4px 0', color: C.mute }}>IGST</td><td style={{ padding: '4px 0', ...r }}>{money(t.tax)}</td></tr>}
          <tr><td style={{ padding: '8px 0 0', fontWeight: 700, borderTop: `1px solid ${C.line}` }}>Total</td><td style={{ padding: '8px 0 0', ...r, fontWeight: 700, fontSize: 16, borderTop: `1px solid ${C.line}` }}>{money(t.total)}</td></tr>
          {kind === 'invoice' && paid > 0 && <>
            <tr><td style={{ padding: '4px 0', color: C.mute }}>Paid</td><td style={{ padding: '4px 0', ...r }}>{money(paid)}</td></tr>
            <tr><td style={{ padding: '4px 0', fontWeight: 700 }}>Amount Due</td><td style={{ padding: '4px 0', ...r, fontWeight: 700 }}>{money(t.total - paid)}</td></tr>
          </>}
        </tbody></table>
      </div>

      {doc.narration && kind === 'invoice' && sec('Narration', <div style={{ fontSize: 12, lineHeight: 1.6, whiteSpace: 'pre-line' }}>{doc.narration}</div>)}
      {doc.terms && sec('Terms and Conditions', <div style={{ fontSize: 12, lineHeight: 1.6, whiteSpace: 'pre-line' }}>{doc.terms}</div>)}
      <div style={{ marginTop: 36, display: 'flex', justifyContent: 'flex-end' }}>
        <div style={{ textAlign: 'center', fontSize: 12, color: C.mute }}><div style={{ height: 40 }} /><div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 6, minWidth: 180 }}>For Buvvas · Authorised signatory</div></div>
      </div>
      {kind === 'proforma' && <div style={{ marginTop: 18, fontSize: 11.5, color: C.mute, textAlign: 'center' }}>This is a pro-forma invoice for advance payment. It is not a tax invoice.</div>}
    </div>
  );
};

/* full-screen preview with Print (the browser's print window can also save it as PDF) */
export const DocPreview = ({ doc, kind, onClose, onSend }) => {
  const box = useRef(null);
  const title = { quote: 'Quotation', order: 'Sales Order', proforma: 'Pro-forma Invoice', invoice: 'Invoice' }[kind];
  const print = () => {
    const w = window.open('', '_blank', 'width=900,height=1000');
    if (!w) return;
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title} ${doc.number || ''}</title><style>@page{size:A4;margin:12mm}body{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}</style></head><body>${box.current.innerHTML}</body></html>`);
    w.document.close(); w.focus();
    setTimeout(() => { w.print(); }, 250);
  };
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 120, background: 'rgba(0,0,0,.5)', display: 'flex', flexDirection: 'column' }} role="dialog" aria-label={`${title} preview`}>
      <div className="row" style={{ background: 'var(--surface)', padding: '10px 16px', boxShadow: '0 1px 0 var(--line)', gap: 8 }}>
        <b style={{ fontSize: 14 }}>{title} preview</b><span className="mono">{doc.number}</span>
        <span className="sp" />
        {onSend && <Btn t="Send by Email" ic="mail" k="s" onClick={onSend} />}
        <Btn t="Print / Save as PDF" ic="printer" k="p" onClick={print} />
        <button type="button" className="ib" onClick={onClose} aria-label="Close preview"><I n="x" /></button>
      </div>
      <div style={{ flex: 1, overflow: 'auto', padding: '24px 16px' }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div ref={box} style={{ boxShadow: '0 10px 40px rgba(0,0,0,.25)', maxWidth: 820, margin: '0 auto', background: '#fff' }}><DocPaper doc={doc} kind={kind} /></div>
      </div>
    </div>
  );
};

/* Send by Email (saved to the timeline; email sending is not connected yet) */
export const SendDrawer = ({ title, to0 = '', subject0 = '', body0 = '', onClose, onSend }) => {
  const [to, setTo] = useState(to0);
  const [cc, setCc] = useState('');
  const [s, setS] = useState(subject0);
  const [b, setB] = useState(body0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // a wrong address is refused here and on the server: the timeline never says "sent" for it
  const go = async () => {
    if (!to.trim()) { setErr('Enter the email address'); return; }
    if (!emailsOk(to)) { setErr(`To: ${EMAIL_HINT}`); return; }
    if (!emailsOk(cc)) { setErr(`Cc: ${EMAIL_HINT}`); return; }
    setErr(''); setBusy(true); const ok = await onSend({ to: to.trim(), cc: cc.trim(), subject: s, message: b }); if (!ok) setBusy(false);
  };
  return (
    <Drawer title={title} sub="Saved on the timeline with the document attached. Sending from the app needs the email service connected." onClose={onClose}
      foot={<><Btn t="Cancel" k="s" onClick={onClose} /><Btn t="Send" ic="send" k="p" disabled={busy} onClick={go} /></>}>
      <label className="f"><span>To</span><input className="field" type="email" id="snd-to" value={to} onChange={(e) => { setTo(e.target.value); setErr(''); }} placeholder="customer@example.com" aria-invalid={!emailsOk(to) || undefined} style={emailsOk(to) ? undefined : { boxShadow: 'inset 0 -2px 0 var(--bad)' }} /></label>
      <div style={{ height: 12 }} />
      <label className="f"><span>Cc</span><input className="field" id="snd-cc" value={cc} onChange={(e) => { setCc(e.target.value); setErr(''); }} placeholder="Optional" style={emailsOk(cc) ? undefined : { boxShadow: 'inset 0 -2px 0 var(--bad)' }} /></label>
      {err && <div id="snd-err" className="sm" style={{ color: 'var(--bad)', marginTop: 6 }}>{err}</div>}
      <div style={{ height: 12 }} />
      <label className="f"><span>Subject</span><input className="field" value={s} onChange={(e) => setS(e.target.value)} /></label>
      <div style={{ height: 12 }} />
      <label className="f"><span>Message</span><textarea className="field" rows={8} value={b} onChange={(e) => setB(e.target.value)} /></label>
    </Drawer>
  );
};

/* timeline card with a note box, newest first (same look as the lead timeline) */
export const sortTl = (tl) => [...(tl || [])].sort((a, b) => new Date(b.at) - new Date(a.at));
