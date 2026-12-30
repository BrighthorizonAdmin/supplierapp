// Buvvas CRM — one quotation (requirement document, Chapter 3). Same layout as the opportunity screen.
// Customer, address and salesperson flow in from the opportunity. Template, Pricelist, Tax Type (Local / Interstate),
// Attention. Stages Draft > Quotation > Quotation Sent > Sales Order. Only a Sales Order can be invoiced.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { I, Pill, Av, Btn, Card, Note, Dlg, OB, Ofr, fdate, iso, useToast } from '../ui/kit';
import { Lin, Lsel, Lrow, Feed } from '../ui/LeadParts';
import { useCrm } from '../store/CrmStore';
import { useCrmPage } from '../layout/CrmLayout';
import { crmApi, errMsg, isQuietError, gstOk, emailsOk, GST_HINT, EMAIL_HINT } from '../crmApi';
import { useCrmAccess } from '../crmAccess';
import { QSTAGES, QTONE, ITONE, PTONE, TERMS, UOMS, GSTT, GRADES, money, lineAmt, calc, priceFor, DocPreview, SendDrawer, sortTl, ActsDlg, FollowersDlg } from '../ui/QuoteParts';

const Sec = ({ ic, t, c, children }) => <section className="sec" style={{ '--ch': `var(${c})` }}><h4><span className="sico"><I n={ic} /></span>{t}</h4>{children}</section>;
const idOf = (v) => (v && typeof v === 'object' ? v._id : v || '');
const addrOf = (p) => (p ? [p.street, p.street2, [p.city, p.pin].filter(Boolean).join(' '), p.state, p.country].filter(Boolean).join(', ') : '');
const LOCKED = ['Sales Order', 'Cancelled'];
const num = (x) => Number(x) || 0;

const CrmQuotePage = () => {
  const { id } = useParams();
  const isNew = id === 'new';
  const [sp] = useSearchParams();
  const oppParam = sp.get('opp') || '';
  const navigate = useNavigate();
  const toast = useToast();
  const acc = useCrmAccess();
  const canWrite = acc.can('quotes', 'write');
  const meName = useSelector((s) => s.auth.user?.name) || '';
  const { users, prospects, M, activePros, people, masters } = useCrm();
  const [q, setQ] = useState(null);
  const [lines, setLines] = useState([]);
  const linesRef = useRef([]);
  const [prods, setProds] = useState([]);
  const [pls, setPls] = useState([]);
  const [tpls, setTpls] = useState([]);
  const [tab, setTab] = useState('lines');
  const [dlg, setDlg] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [allQ, setAllQ] = useState([]); // for Parent Contract
  const [remark, setRemark] = useState('');
  const [invF, setInvF] = useState({ mode: 'balance', value: '' });
  const [attIn, setAttIn] = useState('');
  const [why, setWhy] = useState(''); // reason (cancel request) or manager's note (approve / reject)
  useCrmPage('Quotation', 'f');

  const fail = (e) => { if (!isQuietError(e)) toast(errMsg(e)); };
  const setL = (l) => { linesRef.current = l; setLines(l); };
  const load = (d) => { setQ(d); setL((d.lines || []).map((l) => ({ ...l, product: idOf(l.product) }))); };

  useEffect(() => {
    Promise.all([crmApi.products(), crmApi.priceLists(), crmApi.templates()]).then(([a, b, c]) => { setProds(a); setPls(b); setTpls(c); }).catch(() => {});
    crmApi.quotes().then(setAllQ).catch(() => {});
  }, []);
  useEffect(() => {
    setQ(null); setDlg(null);
    if (isNew) { crmApi.quoteDefaults(oppParam || undefined).then((d) => load({ ...d, draft: true, lines: [], terms: '' })).catch((e) => { fail(e); navigate('/crm/quotes'); }); return; }
    crmApi.quote(id).then(load).catch((e) => { fail(e); navigate('/crm/quotes'); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isNew, oppParam]);

  const pl = useMemo(() => pls.find((x) => x._id === idOf(q?.priceList)) || null, [pls, q]);
  if (!q) return <div className="empty">Loading…</div>;

  const locked = LOCKED.includes(q.stage);
  const sent = q.stage === 'Quotation Sent';
  // after sending, only Attention, Customer Reference and Valid Until can change; the rest needs a revision
  const roSoft = !canWrite || locked;
  const ro = roSoft || sent;
  const t = calc(lines);
  // tax type follows the place of supply: same state as the invoice branch = Local (CGST + SGST), another state = Interstate (IGST)
  const cs = masters.cityState || {};
  const homeOf = (br) => { const k = Object.keys(cs).find((c) => c.toLowerCase() === String(br || '').trim().toLowerCase()); return (k && cs[k]) || q.companyState || 'Telangana'; };
  const home = homeOf(q.invoiceBranch);
  const igst = ['Special Economic Zone', 'Overseas'].includes(q.gstTreatment); // always Interstate, whatever the state
  // sent, confirmed and cancelled documents keep the tax type they were saved with
  const autoTax = sent || locked ? null : igst ? 'Interstate' : String(q.state || '').trim() ? (q.state.trim().toLowerCase() === home.trim().toLowerCase() ? 'Local' : 'Interstate') : null;
  const taxType = autoTax || q.taxType || 'Local';
  const local = taxType !== 'Interstate';
  const isExpired = !q.draft && !locked && !!q.expiry && iso(q.expiry) < iso(new Date());
  const limit = q.rules?.maxDisc ?? 100;
  const overLimit = (d) => (Number(d) || 0) > limit && (Number(d) || 0) > (q.approvedDisc || 0) && !q.canApprove;
  const ap = q.approval || {};
  const apPending = ap.status === 'Pending';
  const canDecide = ap.kind === 'cancel' ? q.canCancel : q.canApprove; // cancelling a Sales Order: super admin or CRM admin
  const liveInv = (q.invoices || []).filter((i) => i.status !== 'Cancelled');
  const activeInv = liveInv[0];
  const balance = q.balance ?? t.total;
  const canInvoice = acc.can('invoices', 'write') && q.stage === 'Sales Order' && balance > 0.009 && (q.multiInvoice !== false || !liveInv.length);

  /* ── saving ── */
  const save = async (patch) => {
    if (q.draft) { setQ((x) => ({ ...x, ...patch })); return; }
    setQ((x) => ({ ...x, ...patch }));
    try { load(await crmApi.updateQuote(q._id, patch)); } catch (e) { fail(e); crmApi.quote(q._id).then(load).catch(() => {}); }
  };
  const commit = (l = linesRef.current) => { setL(l); if (!q.draft) save({ lines: l }); };
  const run = async (fn, msg) => { try { const d = await fn(); load(d); if (msg) toast(msg); return d; } catch (e) { fail(e); return null; } };

  // customer: an individual linked to a company is billed on the company (same rule as the server)
  const onCustomer = (cid) => {
    if (!q.draft) { save({ customer: cid || null }); return; }
    const p = prospects.find((x) => x._id === cid);
    if (!p) { setQ((x) => ({ ...x, customer: null })); return; }
    const co = p.type === 'Individual' && p.company ? (prospects.find((x) => x._id === idOf(p.company)) || p.company) : p;
    const c0 = p.type === 'Individual' ? { name: p.name, email: p.email || '' } : (co.contacts || []).find((c) => (c.kind || 'Contact') === 'Contact' && c.name);
    const atts = c0 ? [{ name: c0.name, email: c0.email || '' }] : [];
    const plx = co.priceList ? pls.find((x) => x.name === co.priceList) : null;
    // everything the prospect master knows flows in (same rule as the server)
    setQ((x) => ({ ...x, customer: co._id, customerName: co.name, address: addrOf(co) || addrOf(p), gstin: co.gstin || '', state: co.state || '', paymentTerms: x.paymentTerms || co.paymentTerms || '',
      grade: co.grade || '', gstTreatment: co.gstTreatment || '', contactSalesperson: idOf(co.salesperson) || null, invoiceBranch: x.invoiceBranch || co.invoiceBranch || '',
      priceList: idOf(x.priceList) || (plx ? plx._id : null),
      attentions: atts, attention: atts.map((a) => a.name).join(', '), attentionEmail: atts[0]?.email || co.email || '' }));
  };
  // Pricelist: changing it reprices the product lines straight away (no price list = each product's standard price)
  const onPriceList = (v) => {
    const npl = pls.find((x) => x._id === v) || null;
    const nl = linesRef.current.map((l) => { const p = prods.find((x) => x._id === idOf(l.product)); return l.kind === 'product' && p ? { ...l, price: priceFor(p, npl) } : l; });
    setL(nl);
    if (q.draft) setQ((x) => ({ ...x, priceList: v || null })); else save({ priceList: v || null, lines: nl });
    if (nl.some((l) => l.kind === 'product')) toast(`Prices updated from ${npl ? npl.name : 'the standard prices'}`);
  };
  // Parent Contract: take the details of an earlier quotation (for example a cancelled one) into this one
  const onParent = async (pid) => {
    if (!pid) { save({ parentContract: null }); return; }
    try {
      const pq = await crmApi.quote(pid);
      const patch = { parentContract: pid, template: idOf(pq.template) || null, priceList: idOf(pq.priceList) || null, taxType: pq.taxType || 'Local', paymentTerms: pq.paymentTerms || '', invoiceBranch: pq.invoiceBranch || '', terms: pq.terms || '', customerRef: pq.customerRef || '' };
      if (!q.customer) Object.assign(patch, { customer: idOf(pq.customer) || null, customerName: pq.customerName, address: pq.address, gstin: pq.gstin, state: pq.state, attentions: pq.attentions || [], attention: pq.attention, attentionEmail: pq.attentionEmail, grade: pq.grade, gstTreatment: pq.gstTreatment, contactSalesperson: idOf(pq.contactSalesperson) || null });
      const nl = (pq.lines || []).map(({ _id, ...l }) => ({ ...l, product: idOf(l.product) }));
      setL(nl);
      if (q.draft) setQ((x) => ({ ...x, ...patch, parentContract: { _id: pid, number: pq.number } })); else await save({ ...patch, lines: nl });
      toast(`Details and ${nl.length} lines taken from ${pq.number}`);
    } catch (e) { fail(e); }
  };
  const setAttentions = (atts) => save({ attentions: atts, attention: atts.map((a) => a.name).join(', '), attentionEmail: (q.attentionEmail && atts.length) ? q.attentionEmail : (atts.find((a) => a.email)?.email || '') });
  const onTemplate = (tid) => {
    const tp = tpls.find((x) => x._id === tid);
    if (!tp) { save({ template: null }); return; }
    const patch = { template: tid, terms: tp.terms || '', expiry: tp.validityDays ? new Date(Date.now() + tp.validityDays * 864e5).toISOString() : q.expiry };
    const add = (tp.lines || []).map((l) => (l.kind === 'product' && l.product
      ? { kind: 'product', product: l.product._id, name: l.product.name, description: l.description || l.product.description || '', qty: l.qty || 1, uom: l.product.uom || 'Unit(s)', price: priceFor(prods.find((p) => p._id === l.product._id) || l.product, pl), disc: 0, gst: l.product.gst ?? 18 }
      : { kind: l.kind, description: l.description }));
    const had = linesRef.current.length > 0; // existing lines are kept; default lines only fill an empty quotation
    const nl = had ? linesRef.current : add;
    setL(nl);
    if (q.draft) setQ((x) => ({ ...x, ...patch })); else save({ ...patch, lines: nl });
    toast(add.length && !had ? `Template ${tp.name}: terms and ${add.length} lines added` : `Template ${tp.name}: terms and validity applied`);
  };
  const saveDraft = async () => {
    if (!q.customer && !String(q.customerName || '').trim()) { toast('Choose the customer'); return; }
    if (!idOf(q.salesperson)) {
      toast('Quotation not created: select a Salesperson first. A quotation cannot be created without a salesperson');
      const el = document.getElementById('od-sp'); if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.focus(); }
      return;
    }
    if (!gstOk(q.gstin)) { toast(`GSTIN: ${GST_HINT}`); return; }
    if (!emailsOk(q.attentionEmail)) { toast(`Attention Email: ${EMAIL_HINT}`); return; }
    setBusy(true);
    try {
      const body = { ...q, taxType, lines: linesRef.current, opportunity: idOf(q.opportunity) || undefined, customer: idOf(q.customer) || undefined, salesperson: idOf(q.salesperson) || undefined, template: idOf(q.template) || undefined, priceList: idOf(q.priceList) || undefined, contactSalesperson: idOf(q.contactSalesperson) || undefined, parentContract: idOf(q.parentContract) || undefined };
      ['draft', '_id', 'stage', 'number', 'oppName', 'oppCode', 'timeline', 'invoices', 'invoiced', 'balance', 'multiInvoice', 'followers', 'activities', 'rules', 'canApprove', 'companyState', 'homeState', 'expired', 'approval', 'approvedDisc', 'revision', 'revisions'].forEach((k) => delete body[k]);
      const d = await crmApi.createQuote(body);
      toast(`Quotation ${d.number} saved`); navigate(`/crm/quotes/${d._id}`, { replace: true });
    } catch (e) { fail(e); setBusy(false); }
  };

  /* ── lines ── */
  const setLine = (i, patch) => setL(linesRef.current.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const pickProduct = (i, pid) => {
    const p = prods.find((x) => x._id === pid);
    if (!p) return;
    commit(linesRef.current.map((l, k) => (k === i ? { ...l, product: p._id, name: p.name, description: p.description || '', uom: p.uom || 'Unit(s)', price: priceFor(p, pl), gst: p.gst ?? 18 } : l)));
  };
  const addLine = (kind) => setL([...linesRef.current, kind === 'product' ? { kind, product: '', name: '', description: '', qty: 1, uom: 'Unit(s)', price: 0, disc: 0, gst: 18 } : { kind, description: '' }]);
  const delLine = (i) => commit(linesRef.current.filter((_, k) => k !== i));
  const repriced = () => { commit(linesRef.current.map((l) => { const p = prods.find((x) => x._id === idOf(l.product)); return l.kind === 'product' && p ? { ...l, price: priceFor(p, pl) } : l; })); toast(`Prices updated from ${pl ? pl.name : 'the product list prices'}`); };

  /* ── actions ── */
  const kind = q.stage === 'Sales Order' ? 'order' : 'quote';
  // why it cannot go to the customer yet ('' = fine); the server checks the same
  const notReady = () => {
    if (isExpired) return `This quotation expired on ${fdate(iso(q.expiry))}. Extend Valid Until (Other Info tab) after checking the prices with the customer`;
    if (apPending && ap.kind === 'discount') return `The ${ap.maxDisc}% discount is waiting for a manager's approval`;
    if (lines.some((l) => l.kind === 'product' && overLimit(l.disc))) return `Discounts above ${limit}% need a manager's approval. Save the lines to send the request`;
    return '';
  };
  const openConfirm = () => { const w = notReady(); if (w) { toast(w); return; } setRemark(''); setDlg({ k: 'confirm' }); };
  const openSend = (pro) => { const w = q.stage === 'Sales Order' ? '' : notReady(); if (w) { toast(w); return; } setDlg({ k: 'send', pro }); };
  const setStage = (s) => {
    if (q.draft || s === q.stage) return;
    if (s === 'Sales Order') { openConfirm(); return; }
    if (sent && QSTAGES.indexOf(s) < QSTAGES.indexOf('Quotation Sent')) { setDlg({ k: 'revise', to: s }); return; }
    if (s === 'Quotation Sent') { const w = notReady(); if (w) { toast(w); return; } }
    run(() => crmApi.quoteStage(q._id, s), `Stage saved: ${s}`);
  };
  const createInvoice = async (body) => {
    try { const inv = await crmApi.createInvoice(q._id, body); toast(`Invoice ${inv.number} created`); navigate(`/crm/invoices/${inv._id}`); return true; } catch (e) { fail(e); return false; }
  };
  // Create Invoice: the whole balance, or a part (percentage / fixed amount) when the order is billed in parts
  const openInvoice = () => { if (q.multiInvoice === false) { createInvoice({ mode: 'balance' }); return; } setInvF({ mode: 'balance', value: '' }); setDlg({ k: 'invoice' }); };
  const mailBody = (pro) => `Dear ${q.attention || 'Sir / Madam'},\n\nPlease find attached our ${pro ? 'pro-forma invoice' : kind === 'order' ? 'sales order' : 'quotation'} ${q.number} for ${money(t.total)}${q.expiry && !pro ? `, valid until ${fdate(iso(q.expiry))}` : ''}.\n\nRegards,\n${meName}\nBuvvas`;

  const B = (label, ic, k, onClick) => <Btn t={label} ic={ic} k={k} onClick={onClick} />;
  const acts = q.draft
    ? canWrite && <>{B('Save', 'check', 'p', saveDraft)}{B('Discard', 'x', 's', () => navigate(-1))}</>
    : canWrite && (q.stage === 'Cancelled'
      ? <>{B('Set to Draft', 'rotate-ccw', 'p', () => run(() => crmApi.draftQuote(q._id), 'Set back to draft'))}{B('Preview', 'eye', 's', () => setDlg({ k: 'preview', kind }))}</>
      : <>
        {q.stage === 'Sales Order'
          ? (canInvoice ? B('Create Invoice', 'receipt', 'p', openInvoice) : activeInv && B(`Invoice ${activeInv.number}`, 'receipt', 'p', () => navigate(`/crm/invoices/${activeInv._id}`)))
          : B('Confirm', 'file-check', 'p', openConfirm)}
        {sent && B('Revise', 'pencil', 's', () => setDlg({ k: 'revise', to: 'Quotation' }))}
        {B('Send by Email', 'mail', 's', () => openSend(false))}
        {B('Send PRO-FORMA Invoice', 'file-text', 's', () => openSend(true))}
        {B('Preview', 'eye', 's', () => setDlg({ k: 'preview', kind }))}
        {!(q.stage === 'Sales Order' && apPending && ap.kind === 'cancel') && B(q.stage === 'Sales Order' && !q.canCancel ? 'Request cancellation' : 'Cancel', 'ban', 's', () => { setWhy(''); setDlg({ k: 'cancel' }); })}
        {B('Add Follower', 'user-plus', 's', () => setDlg({ k: 'followers' }))}
      </>);
  const curI = QSTAGES.indexOf(q.stage);

  /* ── top strip ── */
  const oppId = idOf(q.opportunity);
  const oppName = q.opportunity?.name || q.oppName;
  const top = (
    <div className="row wrap" style={{ gap: 12, marginBottom: 12 }}>
      <div className="row" style={{ minWidth: 0 }}>
        {canWrite && !q.draft && <Btn t="New" ic="plus" k="s" onClick={() => navigate(oppId ? `/crm/quotes/new?opp=${oppId}` : '/crm/quotes/new')} />}
        <div style={{ lineHeight: 1.25, minWidth: 0 }}>
          <a className="sm" style={{ color: 'var(--acc)', cursor: 'pointer' }} onClick={() => navigate('/crm/quotes')}>Quotations</a>
          <div className="b">{q.draft ? 'New' : q.number}</div>
        </div>
      </div>
      <div className="sp" style={{ display: 'flex', justifyContent: 'center' }}>
        {!q.draft && <div className="smart">
          {oppId && <button type="button" onClick={() => navigate(`/crm/opps/${oppId}`)}><span className="sico" style={{ '--ch': 'var(--c-crm)' }}><I n="target" /></span><span><span className="sm" style={{ fontWeight: 500 }}>Opportunity</span><b style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block' }}>{oppName}</b></span></button>}
          <button type="button" onClick={() => ((q.invoices || []).length === 1 ? navigate(`/crm/invoices/${q.invoices[0]._id}`) : navigate(`/crm/invoices?quote=${q._id}`))}><span className="sico" style={{ '--ch': 'var(--ch-note)' }}><I n="receipt" /></span><span><span className="sm" style={{ fontWeight: 500 }}>Invoices</span><b className="num">{(q.invoices || []).length}</b></span></button>
        </div>}
      </div>
    </div>
  );

  /* ── fields ── */
  // the customer is fixed once saved, and on a new quotation raised from an opportunity that already has one
  const custFixed = ro || !q.draft || (!!oppParam && !!q.customer);
  const custOpts = activePros(q.customer).map((p) => [p._id, p.name + (p.type === 'Individual' && p.company ? ` (${p.company.name || ''})` : '') + (p.gstin ? ` – ${p.gstin}` : '')]);
  const custP = prospects.find((p) => p._id === idOf(q.customer));
  // Attention: the customer's contacts (prospect master contacts + individuals linked to the company); several can be tagged
  const contactList = [...(custP?.contacts || []).filter((c) => (c.kind || 'Contact') === 'Contact' && c.name).map((c) => ({ name: c.name, email: c.email || '', job: c.job || '' })),
    ...prospects.filter((p) => p.type === 'Individual' && idOf(p.company) === idOf(q.customer)).map((p) => ({ name: p.name, email: p.email || '', job: p.job || '' }))];
  const atts = q.attentions?.length ? q.attentions : (q.attention ? String(q.attention).split(',').map((n) => ({ name: n.trim(), email: '' })).filter((a) => a.name) : []);
  const addAtt = (v) => {
    const name = String(v || '').trim();
    if (!name || atts.some((a) => a.name.toLowerCase() === name.toLowerCase())) { setAttIn(''); return; }
    const c = contactList.find((x) => x.name === name);
    setAttIn('');
    setAttentions([...atts, { name, email: c?.email || '' }]);
  };
  const qOpts = allQ.filter((x) => x._id !== q._id).map((x) => [x._id, `${x.number} · ${x.customerName} · ${x.stage}`]);
  const parentId = idOf(q.parentContract);
  if (parentId && !qOpts.some((o) => o[0] === parentId)) qOpts.unshift([parentId, q.parentContract?.number || parentId]);
  const sections = (
    <div className="secs">
      <Sec ic="building-2" t="Customer" c="--c-crm">
        <Lrow label="Customer" id="cust"><Lsel id="cust" v={idOf(q.customer)} opts={custOpts} disabled={custFixed} ph={q.customer ? '' : (q.customerName || 'Choose the customer')} onSave={onCustomer} />{custFixed && canWrite && <span className="sm muted" title={q.draft ? 'The customer comes from the opportunity' : 'The customer cannot be changed on a saved quotation'} style={{ display: 'inline-flex' }}><I n="lock" /></span>}</Lrow>
        <Lrow label="Address" id="addr" cls="laddr"><Lin id="addr" v={q.address} disabled={ro} ph="Flows from the customer" onSave={(v) => save({ address: v })} /></Lrow>
        <Lrow label="Place of Supply" id="pos"><Lsel id="pos" v={q.state} opts={[...new Set([...M('State'), q.state].filter(Boolean))]} ph="Customer's state" disabled={ro} onSave={(v) => save({ state: v })} /></Lrow>
        <Lrow label="GSTIN" id="gstin"><Lin id="gstin" cls="mono" v={q.gstin} disabled={ro} ph="e.g. 36AAKCS1209L1Z4" filter={(x) => x.toUpperCase().replace(/\s/g, '').slice(0, 15)} check={(x) => (gstOk(x) ? '' : GST_HINT)} onBad={(m) => toast(`GSTIN: ${m}`)} onSave={(v) => save({ gstin: v.toUpperCase() })} /></Lrow>
        <Lrow label="Contact Sales Person" id="csp"><Lsel id="csp" v={idOf(q.contactSalesperson)} opts={people('salesperson', q.contactSalesperson).map((u) => [u._id, u.name])} disabled={ro} onSave={(v) => save({ contactSalesperson: v || null })} /></Lrow>
        <Lrow label="Grade of customer" id="grade"><Lsel id="grade" v={q.grade} opts={GRADES} disabled={ro} onSave={(v) => save({ grade: v })} /></Lrow>
        <Lrow label="Attention" id="att" cls="lwrap">
          {atts.map((a) => <span key={a.name} className="chip" title={a.email || ''}>{a.name}{!roSoft && <button type="button" onClick={() => setAttentions(atts.filter((x) => x.name !== a.name))} aria-label={`Remove ${a.name}`}><I n="x" /></button>}</span>)}
          {!roSoft && <>
            <input className="lf-in" id="od-att" list="q-att" style={{ minWidth: 120, flex: 1 }} value={attIn} placeholder={atts.length ? 'Add contact…' : 'Contacts this quotation is addressed to'} onChange={(e) => { const v = e.target.value; if (contactList.some((c) => c.name === v)) addAtt(v); else setAttIn(v); }} onBlur={() => attIn && addAtt(attIn)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addAtt(attIn); } }} />
            <datalist id="q-att">{contactList.filter((c) => !atts.some((a) => a.name === c.name)).map((c) => <option key={c.name} value={c.name}>{c.job || c.email}</option>)}</datalist>
          </>}
          {roSoft && !atts.length && <span className="muted">—</span>}
        </Lrow>
        <Lrow label="Attention Email" id="atte"><Lin id="atte" type="email" v={q.attentionEmail} disabled={roSoft} ph="Where the quotation is emailed" check={(x) => (emailsOk(x) ? '' : EMAIL_HINT)} onBad={(m) => toast(`Attention Email: ${m}`)} onSave={(v) => save({ attentionEmail: v.trim() })} /></Lrow>
        <Lrow label="GST Treatment" id="gstt"><Lsel id="gstt" v={q.gstTreatment} opts={GSTT} disabled={ro} onSave={(v) => save({ gstTreatment: v })} /></Lrow>
      </Sec>
      <Sec ic="file-text" t="Quotation" c="--ch-note">
        <Lrow label="Quotation Template" id="tpl"><Lsel id="tpl" v={idOf(q.template)} opts={tpls.map((x) => [x._id, x.name])} disabled={ro} onSave={onTemplate} /></Lrow>
        <Lrow label="Pricelist" id="pl"><Lsel id="pl" v={idOf(q.priceList)} opts={pls.filter((x) => x.active !== false).map((x) => [x._id, x.name])} ph="Default (standard price)" disabled={ro} onSave={onPriceList} /></Lrow>
        <Lrow label="Tax Type" id="tax">{autoTax
          ? <span id="od-tax" className="row" style={{ gap: 6, minWidth: 0 }}><b>{autoTax}</b><span className="sm muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={`Customer in ${q.state}, invoice branch in ${home}`}>· {igst ? q.gstTreatment : `customer in ${q.state}, branch in ${home}`}</span></span>
          : <Lsel id="tax" v={q.taxType} opts={['Local', 'Interstate']} disabled={ro} onSave={(v) => save({ taxType: v || 'Local' })} />}</Lrow>
        <Lrow label={<>Salesperson <span style={{ color: 'var(--bad)' }} title="Mandatory">*</span></>} id="sp"><Lsel id="sp" v={idOf(q.salesperson)} opts={people('salesperson', q.salesperson).map((u) => [u._id, u.name])} ph="Select salesperson (required)" disabled={ro || (!acc.canAssign && !!idOf(q.salesperson))}
          style={idOf(q.salesperson) ? undefined : { boxShadow: '0 0 0 1px var(--bad)', borderRadius: 6 }} onSave={(v) => (v ? save({ salesperson: v }) : toast('Salesperson is required. A quotation cannot exist without one'))} /></Lrow>
        <Lrow label="Invoice Branch" id="br"><Lsel id="br" v={q.invoiceBranch} opts={M('Sales Team')} disabled={ro} onSave={(v) => save({ invoiceBranch: v })} /></Lrow>
        <Lrow label="Order Date" id="odate"><Lin id="odate" type="date" v={iso(q.orderDate || q.createdAt)} disabled={ro} onSave={(v) => save({ orderDate: v || null })} /></Lrow>
        <Lrow label="Parent Contract" id="pc"><Lsel id="pc" v={parentId} opts={qOpts} ph="Take details from an earlier quotation" disabled={ro} onSave={onParent} /></Lrow>
      </Sec>
    </div>
  );

  /* ── order lines ── */
  const prodOpts = prods.filter((p) => p.active !== false);
  const cell = { padding: '6px 8px', verticalAlign: 'top' };
  const linesTab = (
    <>
      <div className="tw"><table className="tbl">
        <thead><tr><th style={{ minWidth: 200 }}>Product</th><th style={{ minWidth: 180 }}>Description</th><th className="r">Quantity</th><th>UoM</th><th className="r">Unit Price</th><th className="r">Taxes</th><th className="r">Disc.%</th><th className="r">Tax excl.</th><th /></tr></thead>
        <tbody>
          {lines.length ? lines.map((l, i) => {
            if (l.kind !== 'product') {
              return (
                <tr key={l._id || `n${i}`}>
                  <td colSpan={8} style={cell}>
                    {ro ? <span style={l.kind === 'section' ? { fontWeight: 700 } : { fontStyle: 'italic', color: 'var(--muted)', whiteSpace: 'pre-line' }}>{l.description}</span>
                      : <input className="field" style={l.kind === 'section' ? { fontWeight: 700 } : { fontStyle: 'italic' }} value={l.description} placeholder={l.kind === 'section' ? 'Section name, e.g. License Fees' : 'Note shown on the quotation'} onChange={(e) => setLine(i, { description: e.target.value })} onBlur={() => commit()} aria-label={l.kind === 'section' ? 'Section' : 'Note'} />}
                  </td>
                  <td style={cell}>{!ro && <button type="button" className="ib" style={{ width: 26, height: 26 }} onClick={() => delLine(i)} aria-label="Remove line"><I n="trash-2" /></button>}</td>
                </tr>
              );
            }
            const pid = idOf(l.product);
            return (
              <tr key={l._id || `p${i}`}>
                <td style={cell}>{ro ? <b>{l.name}</b> : (
                  <select className="field" value={pid} onChange={(e) => pickProduct(i, e.target.value)} aria-label="Product">
                    <option value="">{l.name || 'Choose a product'}</option>
                    {prodOpts.map((p) => <option key={p._id} value={p._id}>{p.code ? `[${p.code}] ` : ''}{p.name}</option>)}
                  </select>)}</td>
                <td style={cell}>{ro ? <span className="sm" style={{ whiteSpace: 'pre-line' }}>{l.description}</span> : <textarea className="field" rows={2} style={{ minHeight: 44, resize: 'vertical', lineHeight: 1.4 }} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} onBlur={() => commit()} aria-label="Description" />}</td>
                <td style={cell} className="r">{ro ? <span className="num">{l.qty}</span> : <input className="field num" type="number" min="0" step="any" style={{ width: 80 }} value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} onBlur={() => commit()} aria-label="Quantity" />}</td>
                <td style={cell}>{ro ? l.uom : <select className="field" style={{ width: 96 }} value={l.uom} onChange={(e) => commit(linesRef.current.map((x, k) => (k === i ? { ...x, uom: e.target.value } : x)))} aria-label="Unit of measure">{[...new Set([...UOMS, l.uom].filter(Boolean))].map((u) => <option key={u}>{u}</option>)}</select>}</td>
                <td style={cell} className="r">{ro ? <span className="num">{money(l.price)}</span> : <input className="field num" type="number" min="0" step="any" style={{ width: 110 }} value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} onBlur={() => commit()} aria-label="Unit price" />}</td>
                <td style={cell} className="r">{ro ? <Pill t={`GST ${l.gst}%`} /> : <select className="field" style={{ width: 92 }} value={l.gst} onChange={(e) => commit(linesRef.current.map((x, k) => (k === i ? { ...x, gst: Number(e.target.value) } : x)))} aria-label="GST">{[0, 5, 12, 18, 28].map((g) => <option key={g} value={g}>GST {g}%</option>)}</select>}</td>
                <td style={cell} className="r">{ro ? <span className="num">{l.disc || 0}</span> : <input className="field num" type="number" min="0" max="100" step="any" style={{ width: 70, ...(overLimit(l.disc) ? { boxShadow: 'inset 0 -2px 0 var(--bad)' } : {}) }} title={overLimit(l.disc) ? `Above the ${limit}% limit: needs a manager's approval` : ''} value={l.disc} onChange={(e) => setLine(i, { disc: e.target.value })} onBlur={() => commit()} aria-label="Discount percent" />}</td>
                <td style={cell} className="r num b">{money(lineAmt(l))}</td>
                <td style={cell}>{!ro && <button type="button" className="ib" style={{ width: 26, height: 26 }} onClick={() => delLine(i)} aria-label="Remove line"><I n="trash-2" /></button>}</td>
              </tr>
            );
          }) : <tr><td colSpan={9} className="muted" style={{ padding: 14 }}>No lines yet. {!ro && 'Add a product to start.'}</td></tr>}
        </tbody>
      </table></div>
      {!ro && (
        <div className="row wrap" style={{ gap: 14, padding: '10px 4px', borderBottom: '1px solid var(--line)' }}>
          <a style={{ color: 'var(--acc)', cursor: 'pointer' }} onClick={() => addLine('product')}>Add a product</a>
          <a style={{ color: 'var(--acc)', cursor: 'pointer' }} onClick={() => addLine('section')}>Add a section</a>
          <a style={{ color: 'var(--acc)', cursor: 'pointer' }} onClick={() => addLine('note')}>Add a note</a>
          <span className="sp" />
          {lines.some((l) => l.kind === 'product') && <a style={{ color: 'var(--acc)', cursor: 'pointer' }} onClick={repriced}>Update prices</a>}
          {!prodOpts.length && <span className="sm muted">No products yet. Add them in Masters → Products.</span>}
          {!q.canApprove && limit < 100 && <span className="sm muted">Discounts above {limit}% need a manager&apos;s approval.</span>}
        </div>
      )}
      <div className="row" style={{ alignItems: 'flex-start', gap: 24, marginTop: 14 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <label className="sm muted" htmlFor="q-terms">Terms and conditions</label>
          <textarea id="q-terms" className="lf-in" rows={6} style={{ height: 'auto', lineHeight: 1.6, resize: 'vertical', marginTop: 4 }} key={`t${q._id || 'new'}${q.template || ''}${(q.terms || '').length}`} defaultValue={q.terms || ''} disabled={ro} placeholder="Terms of the agreement, payment, validity, bank details…" onBlur={(e) => e.target.value !== (q.terms || '') && save({ terms: e.target.value })} />
        </div>
        <div style={{ minWidth: 260 }}>
          {[['Untaxed Amount', t.untaxed], ...(local ? [['SGST', t.tax / 2], ['CGST', t.tax / 2]] : [['IGST', t.tax]])].map(([a, b]) => <div key={a} className="row" style={{ justifyContent: 'space-between', padding: '3px 0' }}><span className="muted">{a}:</span><span className="num">{money(b)}</span></div>)}
          <div className="row" style={{ justifyContent: 'space-between', padding: '8px 0 0', borderTop: '1px solid var(--line)', marginTop: 4 }}><b>Total:</b><b className="num" style={{ fontSize: 17 }}>{money(t.total)}</b></div>
        </div>
      </div>
    </>
  );
  const otherTab = (
    <div className="grid g2" style={{ gap: '0 32px' }}>
      <div>
        <Lrow label="Payment Terms" id="pt"><Lsel id="pt" v={q.paymentTerms} opts={TERMS} disabled={ro} onSave={(v) => save({ paymentTerms: v })} /></Lrow>
        <Lrow label="Customer Reference" id="cref"><Lin id="cref" v={q.customerRef} disabled={roSoft} ph="e.g. their PO or enquiry number" onSave={(v) => save({ customerRef: v })} /></Lrow>
        <Lrow label="Valid Until" id="exp"><Lin id="exp" type="date" v={iso(q.expiry)} disabled={roSoft} onSave={(v) => save({ expiry: v || null })} /></Lrow>
        <Lrow label="Revision">{q.revision ? <b>R{q.revision}</b> : <span className="muted">Original</span>}</Lrow>
        {(q.revisions || []).length > 0 && <Lrow label="Sent versions" cls="lwrap"><div id="od-revs" style={{ display: 'grid', gap: 2 }}>{[...q.revisions].reverse().map((r) => <span key={r._id || r.rev} className="sm">{r.rev ? `R${r.rev}` : 'Original'} · <b className="num">{money(r.total)}</b> · {r.taxType}{r.sentAt ? ` · sent ${fdate(iso(r.sentAt))}` : ''} · revised {fdate(iso(r.at))}{r.byName ? ` by ${r.byName}` : ''}</span>)}</div></Lrow>}
      </div>
      <div>
        <Lrow label="Opportunity">{oppId ? <a style={{ color: 'var(--acc)', cursor: 'pointer' }} onClick={() => navigate(`/crm/opps/${oppId}`)}>{oppName}</a> : <span className="muted">—</span>}</Lrow>
        <Lrow label="Created">{q.createdAt ? fdate(iso(q.createdAt)) : 'Today'}{q.createdBy?.name ? ` by ${q.createdBy.name}` : ''}</Lrow>
        <Lrow label="Confirmed">{q.confirmedAt ? fdate(iso(q.confirmedAt)) : <span className="muted">When it becomes a Sales Order</span>}</Lrow>
      </div>
    </div>
  );

  const main = (
    <div className="card" data-fs="">
      <div className="row wrap" style={{ padding: 12, borderBottom: '1px solid var(--line)' }}>
        {acts}<span className="sp" />
        <div className="stagebar" role="group" aria-label="Quotation stage">{QSTAGES.map((s, i) => <button type="button" key={s} disabled={!canWrite || q.draft || q.stage === 'Cancelled' || (q.stage === 'Sales Order' && (!!activeInv || !q.canCancel))} onClick={() => setStage(s)} className={i === curI ? 'on' : i < curI ? 'done' : ''} aria-pressed={i === curI}>{s}</button>)}</div>
      </div>
      {q.stage === 'Cancelled' && <div style={{ margin: '16px 20px 0' }}><Note tone="bad" ic="ban"><b>Cancelled.</b> Use Set to Draft to work on it again.</Note></div>}
      {sent && <div style={{ margin: '16px 20px 0' }} id="q-sentnote"><Note tone="info" ic="mail"><b>Sent to the customer{q.sentAt ? ` on ${fdate(iso(q.sentAt))}` : ''}.</b> Prices, discounts, taxes and lines are locked so the CRM always matches what the customer has. Click <b>Revise</b> to change them; the sent version is kept in the revision history.</Note></div>}
      {isExpired && <div style={{ margin: '16px 20px 0' }} id="q-expired"><Note tone="bad" ic="triangle-alert"><b>Expired on {fdate(iso(q.expiry))}.</b> It cannot be sent or confirmed. Check the prices with the customer, then extend <b>Valid Until</b> in the Other Info tab.</Note></div>}
      {ap.status && (ap.status === 'Pending' || (ap.status === 'Rejected') || (ap.status === 'Approved' && ap.kind === 'discount')) && (
        <div style={{ margin: '16px 20px 0' }} id="q-approval"><Note tone={ap.status === 'Approved' ? 'good' : ap.status === 'Rejected' ? 'bad' : 'warn'} ic={ap.kind === 'cancel' ? 'ban' : 'lock'}>
          {ap.kind === 'cancel'
            ? <><b>Cancellation {ap.status === 'Pending' ? 'requested' : ap.status.toLowerCase()}</b>{ap.byName ? <> · asked by {ap.byName}</> : null}{ap.at ? <> on {fdate(iso(ap.at))}</> : null}{ap.reason ? <> · Reason: <i>{ap.reason}</i></> : null}</>
            : <><b>Discount {num(ap.maxDisc)}% {ap.status === 'Pending' ? `is above the ${num(ap.limit)}% limit · waiting for a manager's approval` : ap.status === 'Approved' ? 'approved' : 'rejected'}</b>{ap.byName && ap.status === 'Pending' ? <> · asked by {ap.byName}</> : null}</>}
          {ap.status !== 'Pending' && ap.decidedByName ? <> · by {ap.decidedByName} on {fdate(iso(ap.decidedAt))}{ap.note ? <> · <i>{ap.note}</i></> : null}</> : null}
          {ap.status === 'Pending' && canDecide && <span className="row" style={{ gap: 6, marginTop: 6 }}><Btn t="Approve" ic="check" k="p xs" onClick={() => { setWhy(''); setDlg({ k: 'decide', approve: true }); }} /><Btn t="Reject" ic="x" k="s xs" onClick={() => { setWhy(''); setDlg({ k: 'decide', approve: false }); }} /></span>}
        </Note></div>
      )}
      {q.stage === 'Sales Order' && <div style={{ margin: '16px 20px 0' }}><Note tone="good" ic="file-check"><b>Sales Order</b>{q.confirmedAt ? ` · confirmed ${fdate(iso(q.confirmedAt))}` : ''}. It is locked.{q.confirmRemark ? <> Remark: <i>{q.confirmRemark}</i>.</> : ''} {liveInv.length ? <>Invoiced <b>{money(q.invoiced)}</b> on {liveInv.length} invoice{liveInv.length === 1 ? '' : 's'} · balance <b>{money(balance)}</b>.</> : 'Click Create Invoice to bill it.'}</Note></div>}
      <div className="hero">
        <div className="row wrap" style={{ gap: 8, marginBottom: 6 }}><span className="mono">{q.number || 'New'}{q.revision ? ` · R${q.revision}` : ''}</span><Pill t={q.draft ? 'Draft' : q.stage} tone={QTONE[q.stage]} />{isExpired && <Pill t="Expired" tone="bad" />}{apPending && <Pill t="Approval pending" tone="warn" />}{oppId && <span className="sm muted">· {q.opportunity?.oppCode || q.oppCode}</span>}</div>
        <div className="title-in" style={{ fontSize: 26, fontWeight: 600, padding: '2px 0 8px' }}>{q.customerName || <span className="muted">Choose the customer</span>}</div>
        <div className="hstats">
          <div className="hstat" style={{ '--ch': 'var(--ch-call)' }}><span className="lb">Total</span><div className="hv num">{money(t.total)}</div></div>
          <div className="hstat" style={{ '--ch': 'var(--c-crm)' }}><span className="lb">Untaxed</span><div className="hv num">{money(t.untaxed)}</div></div>
          <div className="hstat" style={{ '--ch': 'var(--ch-note)' }}><span className="lb">{local ? 'CGST + SGST' : 'IGST'}</span><div className="hv num">{money(t.tax)}</div></div>
          <div className="hstat" style={{ '--ch': 'var(--c-svc)' }}><span className="lb">Salesperson</span><div className="row" style={{ gap: 7, height: 28 }}>{(() => { const n = users.find((u) => u._id === idOf(q.salesperson))?.name || q.salesperson?.name || 'Unassigned'; return <><Av n={n} /><b style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{n}</b></>; })()}</div></div>
          <div className="hstat" style={{ '--ch': 'var(--ch-act)' }}><span className="lb">Valid until</span><div className="hv" style={{ fontSize: 15, color: isExpired ? 'var(--bad)' : undefined }}>{q.expiry ? fdate(iso(q.expiry)) : '—'}</div></div>
        </div>
      </div>
      {sections}
      <div style={{ borderTop: '1px solid var(--line)', marginTop: 8 }}>
        <div className="row" style={{ gap: 4, padding: '8px 16px 0', overflowX: 'auto' }} role="tablist">{[['lines', 'Order Lines'], ['other', 'Other Info']].map(([k, l]) => <button type="button" key={k} className={`lf-tab ${k === tab ? 'on' : ''}`} onClick={() => setTab(k)} role="tab">{l}</button>)}</div>
        <div style={{ padding: '12px 16px 16px' }}>{tab === 'lines' ? linesTab : otherTab}</div>
      </div>
    </div>
  );

  const side = q.draft
    ? <Card t="Timeline"><p className="sm muted">Save the quotation first. Emails, notes and stage changes are then saved here.</p></Card>
    : <>
      {(q.invoices || []).length > 0 && (
        <Card t="Invoices" sub={q.stage === 'Sales Order' ? `Invoiced ${money(q.invoiced)} · balance ${money(balance)}` : undefined}>
          {q.invoices.map((i) => <button type="button" key={i._id} className="row" style={{ width: '100%', padding: '6px 0', textAlign: 'left', gap: 6 }} onClick={() => navigate(`/crm/invoices/${i._id}`)}><span className="mono b" style={{ color: 'var(--acc)' }}>{i.number}</span><span className="sp" /><span className="num">{money(i.total)}</span><Pill t={i.status} tone={ITONE[i.status]} />{i.status === 'Posted' && <Pill t={i.paymentStatus || 'Not Paid'} tone={PTONE[i.paymentStatus || 'Not Paid']} />}</button>)}
        </Card>
      )}
      {(q.followers || []).length > 0 && (
        <Card t="Followers" act={canWrite && <button type="button" className="oib" onClick={() => setDlg({ k: 'followers' })} aria-label="Add follower"><I n="user-plus" /></button>}>
          <div className="row wrap" style={{ gap: 10 }}>{q.followers.map((f) => <span key={f._id} className="row" style={{ gap: 6 }}><Av n={f.name || ''} />{f.name}</span>)}</div>
        </Card>
      )}
      <Card t="Activities" act={canWrite && <Btn t="Schedule" ic="clock" k="s" onClick={() => setDlg({ k: 'acts' })} />}>
        {(q.activities || []).filter((a) => !a.done).length
          ? (q.activities || []).filter((a) => !a.done).sort((a, b) => new Date(a.due) - new Date(b.due)).map((a) => (
            <div key={a._id} className="row" style={{ gap: 8, padding: '5px 0', alignItems: 'flex-start' }}>
              <span style={{ color: iso(a.due) < iso(new Date()) ? 'var(--bad)' : 'var(--muted)', display: 'flex', marginTop: 2 }}><I n="clock" /></span>
              <div style={{ flex: 1, minWidth: 0 }}><b>{a.type}</b>{a.summary && a.summary !== a.type ? `: ${a.summary}` : ''}<div className="sm muted">Due {fdate(iso(a.due))}{a.assignedTo?.name ? ` · ${a.assignedTo.name}` : ''}</div></div>
              {canWrite && <button type="button" className="oib" title="Mark Done" onClick={() => run(() => crmApi.quoteActivityDone(q._id, a._id), 'Activity done')} aria-label="Mark done"><I n="check" /></button>}
            </div>))
          : <p className="sm muted" style={{ margin: 0 }}>No planned activities.</p>}
      </Card>
      <Card t="Timeline">
        {canWrite && (
          <div style={{ marginBottom: 10 }}>
            <textarea className="field" rows={2} placeholder="Log an internal note…" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Internal note" />
            <div className="row" style={{ marginTop: 6 }}><span className="sp" /><Btn t="Log note" ic="sticky-note" k="s" onClick={async () => { if (!note.trim()) { toast('Write the note first'); return; } if (await run(() => crmApi.quoteNote(q._id, note), 'Note saved')) setNote(''); }} /></div>
          </div>
        )}
        <Feed acts={sortTl(q.timeline)} />
      </Card>
    </>;

  const docNow = { ...q, taxType, lines, salesperson: users.find((u) => u._id === idOf(q.salesperson)) || q.salesperson };
  return (
    <div className="fitroot">
      {top}
      <div className="grid g12" style={{ gridTemplateColumns: 'minmax(0,1fr) 380px', alignItems: 'start' }}>
        {main}
        <div className="grid lside" data-fs="" style={{ alignContent: 'start' }}>{side}</div>
      </div>

      {dlg?.k === 'preview' && <DocPreview doc={docNow} kind={dlg.kind} onClose={() => setDlg(null)} onSend={canWrite && q.stage !== 'Cancelled' ? () => setDlg({ k: 'send', pro: dlg.kind === 'proforma' }) : undefined} />}
      {dlg?.k === 'send' && <SendDrawer title={dlg.pro ? 'Send PRO-FORMA Invoice' : 'Send by Email'} to0={q.attentionEmail || ''} subject0={`${dlg.pro ? 'Pro-forma invoice' : kind === 'order' ? 'Sales order' : 'Quotation'} ${q.number} from Buvvas`} body0={mailBody(dlg.pro)}
        onClose={() => setDlg(null)}
        onSend={async (b) => { const d = await run(() => crmApi.sendQuote(q._id, { ...b, proforma: dlg.pro }), dlg.pro ? 'Pro-forma invoice saved on the timeline' : `Saved on the timeline${['Draft', 'Quotation'].includes(q.stage) ? '. Stage moved to Quotation Sent' : ''}`); if (d) setDlg(dlg.pro ? { k: 'preview', kind: 'proforma' } : null); return !!d; }} />}
      {dlg?.k === 'confirm' && (
        <Dlg title="Confirm as Sales Order" size="sm" onClose={() => setDlg(null)} foot={<><OB t="Confirm" cls="p" onClick={async () => { if (!remark.trim()) { toast('Write the remark: how the customer accepted'); document.getElementById('od-rem')?.focus(); return; } if (await run(() => crmApi.quoteStage(q._id, 'Sales Order', remark.trim()), 'Confirmed. It is now a Sales Order and can be invoiced')) setDlg(null); }} /><OB t="Cancel" onClick={() => setDlg(null)} /></>}>
          <p style={{ margin: '0 0 8px' }}>The customer has accepted <b>{q.number}</b> for <b>{money(t.total)}</b>.</p>
          {q.expiry && <p className="ohint" style={{ margin: '0 0 8px' }}>Valid until {fdate(iso(q.expiry))}.</p>}
          {q.opportunity && <p className="ohint" style={{ margin: '0 0 8px' }}>The opportunity moves to <b>Won</b> when the Sales Order is confirmed.</p>}
          <Ofr label="Remark" id="rem"><textarea className="oin" id="od-rem" rows={3} value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="e.g. Customer accepted the quotation on mail" style={{ boxShadow: remark.trim() ? undefined : 'inset 0 0 0 1px var(--bad)' }} /></Ofr>
          <p className="ohint" style={{ margin: '6px 0 0' }}>The remark is required. It is saved on the timeline. A Sales Order is locked and can then be invoiced.</p>
        </Dlg>
      )}
      {dlg?.k === 'invoice' && (() => {
        const amt = invF.mode === 'balance' ? balance : invF.mode === 'percent' ? Math.round(t.total * (Number(invF.value) || 0)) / 100 : Number(invF.value) || 0;
        return (
          <Dlg title="Create Invoice" size="sm" onClose={() => setDlg(null)} foot={<><OB t="Create Invoice" cls="p" onClick={async () => { if (await createInvoice({ mode: invF.mode, value: invF.value })) setDlg(null); }} /><OB t="Cancel" onClick={() => setDlg(null)} /></>}>
            <Ofr label="Sales Order"><span className="oro">{q.number} · {money(t.total)}</span></Ofr>
            <Ofr label="Already invoiced"><span className="oro num">{money(q.invoiced || 0)}</span></Ofr>
            <Ofr label="Balance"><span className="oro num b">{money(balance)}</span></Ofr>
            <Ofr label="Create">
              <div style={{ display: 'grid', gap: 6, paddingTop: 4 }}>
                {[['balance', 'Invoice the balance'], ['percent', 'Part invoice: percentage of the order'], ['fixed', 'Part invoice: fixed amount (incl. tax)']].map(([k, l]) => <label key={k} className="row" style={{ gap: 6, cursor: 'pointer' }}><input type="radio" name="invmode" checked={invF.mode === k} onChange={() => setInvF({ mode: k, value: '' })} />{l}</label>)}
              </div>
            </Ofr>
            {invF.mode !== 'balance' && <Ofr label={invF.mode === 'percent' ? 'Percentage' : 'Amount'} id="iv"><input className="oin num" type="number" min="0" step="any" id="od-iv" value={invF.value} onChange={(e) => setInvF((x) => ({ ...x, value: e.target.value }))} placeholder={invF.mode === 'percent' ? 'e.g. 25' : 'e.g. 1000000'} /></Ofr>}
            <p className="ohint" style={{ margin: '8px 0 0' }}>This invoice: <b>{money(amt)}</b>. Each line is billed in the same share, so GST stays correct. More invoices can be raised until the balance is zero.</p>
          </Dlg>
        );
      })()}
      {dlg?.k === 'followers' && <FollowersDlg rec={q} onClose={() => setDlg(null)} onSet={(uid, add) => run(() => crmApi.quoteFollower(q._id, uid, add), add ? 'Follower added' : 'Follower removed')} />}
      {dlg?.k === 'acts' && <ActsDlg rec={{ ...q, activities: [] }} canWrite={canWrite} onClose={() => setDlg(null)} onSave={(b) => run(() => crmApi.quoteActivity(q._id, b), b.mode === 'plan' ? 'Activity scheduled' : 'Activity done')} onDone={(aid) => run(() => crmApi.quoteActivityDone(q._id, aid), 'Activity done')} />}
      {dlg?.k === 'cancel' && (() => {
        const so = q.stage === 'Sales Order';
        const go = async () => {
          if (so && !why.trim()) { toast('Write the reason'); document.getElementById('od-cwhy')?.focus(); return; }
          const d = await run(() => crmApi.cancelQuote(q._id, { reason: why.trim() }), so ? (q.canCancel ? 'Sales Order cancelled' : 'Cancellation request sent to the super admin and CRM admin') : 'Quotation cancelled');
          if (d) setDlg(null);
        };
        return (
          <Dlg title={so ? (q.canCancel ? 'Cancel Sales Order' : 'Request cancellation') : 'Cancel quotation'} size="sm" onClose={() => setDlg(null)} foot={<><OB t={so ? (q.canCancel ? 'Cancel Sales Order' : 'Send request') : 'Cancel quotation'} cls="p" onClick={go} /><OB t="Keep it" onClick={() => setDlg(null)} /></>}>
            <p style={{ margin: '0 0 8px' }}>{so && !q.canCancel ? <>Only the super admin or a CRM admin can cancel a confirmed Sales Order. Your request for <b>{q.number}</b> ({money(q.total)}) is sent to them with the reason below.</> : so ? <>Cancel confirmed Sales Order <b>{q.number}</b> ({money(q.total)})? The opportunity goes back to its earlier stage. You can set the quotation back to draft later.</> : <>Cancel <b>{q.number}</b>? You can set it back to draft later.</>}</p>
            <Ofr label={so ? 'Reason *' : 'Reason'} id="cwhy"><textarea className="oin" id="od-cwhy" rows={3} value={why} onChange={(e) => setWhy(e.target.value)} placeholder={so ? 'Required: why the order is cancelled' : 'Optional'} /></Ofr>
          </Dlg>
        );
      })()}
      {dlg?.k === 'decide' && (
        <Dlg title={dlg.approve ? 'Approve' : 'Reject'} size="sm" onClose={() => setDlg(null)} foot={<><OB t={dlg.approve ? 'Approve' : 'Reject'} cls="p" onClick={async () => { if (await run(() => crmApi.quoteApproval(q._id, dlg.approve, why.trim()), dlg.approve ? 'Approved. The sales rep has been told' : 'Rejected. The sales rep has been told')) setDlg(null); }} /><OB t="Cancel" onClick={() => setDlg(null)} /></>}>
          <p style={{ margin: '0 0 8px' }}>{ap.kind === 'cancel' ? <>Cancellation of Sales Order <b>{q.number}</b> ({money(q.total)}). Reason: <i>{ap.reason}</i></> : <>A <b>{num(ap.maxDisc)}%</b> discount on <b>{q.number}</b> (limit {num(ap.limit)}%), total {money(q.total)}.</>}</p>
          <Ofr label="Note" id="dwhy"><textarea className="oin" id="od-dwhy" rows={3} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Optional note to the sales rep" /></Ofr>
        </Dlg>
      )}
      {dlg?.k === 'revise' && (
        <Dlg title="Revise quotation" size="sm" nofocus onClose={() => setDlg(null)} foot={<><OB t="Revise" cls="p" onClick={async () => { if (await run(() => (dlg.to && dlg.to !== 'Quotation' ? crmApi.quoteStage(q._id, dlg.to) : crmApi.reviseQuote(q._id)), `Revision R${(q.revision || 0) + 1} started. Make the changes, then send it again`)) setDlg(null); }} /><OB t="Cancel" onClick={() => setDlg(null)} /></>}>
          <p style={{ margin: 0 }}><b>{q.number}</b> was sent to the customer. Revising keeps the sent version ({money(q.total)}) in the revision history and opens the quotation for changes as <b>R{(q.revision || 0) + 1}</b>. Send it to the customer again afterwards.</p>
        </Dlg>
      )}
    </div>
  );
};

export default CrmQuotePage;
