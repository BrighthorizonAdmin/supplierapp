import { useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { Download, Plus, Trash2, X, XCircle } from 'lucide-react';
import api from '../../../services/api';
import Modal from '../../../components/ui/Modal';
import StatusBadge from '../../../components/ui/StatusBadge';
import InvoiceDocument from '../../payments/components/InvoiceDocument';
import { downloadInvoicePdf } from '../../payments/printInvoices';
import { usePermission } from '../../../routes/ProtectedRoute';
import { isTopAdmin } from '../../../utils/roles';
import { derivedGstRate, GST_RATES } from '../../../utils/gst';
import ProductPicker from './ProductPicker';

const num = (v) => Number(v) || 0;
const day = (d) => (d ? String(d).split('T')[0] : '');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const inr = (n) => `₹${num(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const HEADER = ['partyName', 'partyGST', 'partyPhone', 'partyAddress', 'shippingAddress', 'invoiceDate', 'dueDate',
  'warrantyPeriod', 'salesmanName', 'termsAndConditions', 'amountPaid'];
const CHARGES = ['additionalCharges', 'additionalLabel', 'discountAmt'];
const LINE_DETAILS = ['productName', 'description', 'hsnCode', 'unitPrice', 'discountType', 'discountValue', 'taxRate'];

// What the screen edits, starting from what the printed invoice shows
const toDraft = (inv) => {
  const dealer = inv.dealerId && typeof inv.dealerId === 'object' ? inv.dealerId : {};
  const dealerAddress = (dealer.address && typeof dealer.address === 'object'
    ? [dealer.address.street, dealer.address.city, dealer.address.state, dealer.address.pincode]
    : [dealer.address, dealer.city, dealer.state, dealer.pinCode || dealer.pincode]).filter(Boolean).join(', ');
  const ship = inv.shippingAddress || {};
  const items = inv.lineItems || [];
  // Order invoices can hold GST for the whole invoice with 0% on each line; a new total needs it on the lines
  const lineRate = items.every((li) => !num(li.taxRate)) ? derivedGstRate(inv.subtotal, inv.taxAmount) : null;
  return {
    partyName: inv.partyName || dealer.businessName || dealer.name || '',
    partyGST: inv.partyGST || dealer.gstin || dealer.gstNumber || '',
    partyPhone: inv.partyPhone || dealer.phone || '',
    partyAddress: inv.partyAddress || dealerAddress,
    shippingAddress: { label: ship.label || '', street: ship.street || '', city: ship.city || '', state: ship.state || '', pincode: ship.pincode || '' },
    invoiceDate: day(inv.invoiceDate),
    dueDate: day(inv.dueDate),
    warrantyPeriod: inv.warrantyPeriod || '',
    salesmanName: inv.salesmanName || '',
    termsAndConditions: inv.termsAndConditions || '',
    amountPaid: num(inv.amountPaid),
    additionalCharges: num(inv.additionalCharges),
    additionalLabel: inv.additionalLabel || 'Additional Charges',
    discountAmt: num(inv.discountAmt),
    lines: items.map((li, index) => ({
      ...li,
      _key: `saved-${index}`, index, // index: its place on the saved invoice (new lines have none)
      description: li.description || '', hsnCode: li.hsnCode || '',
      discountType: li.discountType || '%', discountValue: num(li.discountValue ?? li.discount),
      taxRate: lineRate ?? num(li.taxRate),
      serialNumbers: li.serialNumbers || [],
    })),
  };
};

// Same sums as the server makes when it saves (calcTotals in invoice.service.js)
const withTotals = (inv, draft) => {
  let subtotal = 0, taxAmount = 0;
  const lineItems = draft.lines.map((li) => {
    const base = num(li.quantity) * num(li.unitPrice);
    const value = Math.max(num(li.discountValue), 0);
    const taxable = Math.max(0, base - (li.discountType === '₹' ? Math.min(value, base) : base * (Math.min(value, 100) / 100)));
    const tax = taxable * (num(li.taxRate) / 100);
    subtotal += taxable; taxAmount += tax;
    return { ...li, taxAmount: +tax.toFixed(2), lineTotal: +(taxable + tax).toFixed(2) };
  });
  const total = +(subtotal + taxAmount + num(draft.additionalCharges) - num(draft.discountAmt)).toFixed(2);
  return { lineItems, subtotal: +subtotal.toFixed(2), taxAmount: +taxAmount.toFixed(2), totalAmount: inv.roundOff ? Math.round(total) : total };
};

const box = 'rounded border border-blue-200 bg-blue-50/50 px-1.5 py-0.5 text-inherit outline-none focus:border-blue-500 focus:bg-white';
const Field = ({ label, onChange, className = 'w-full', rows, ...rest }) => {
  const props = { 'aria-label': label, title: label, className: `${box} ${className}`, onChange: (e) => onChange(e.target.value), ...rest };
  return rows ? <textarea rows={rows} {...props} /> : <input {...props} />;
};

/** One invoice shown as its printed template, with the values editable in place. */
export default function ManageInvoice({ id }) {
  const user = useSelector((s) => s.auth.user);
  const { hasPermission } = usePermission();
  const [inv, setInv] = useState(null);
  const [draft, setDraft] = useState(null);
  const [settings, setSettings] = useState({});
  const [stock, setStock] = useState({}); // productId -> serials in stock
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(''); // 'save' | 'cancel'
  const [picking, setPicking] = useState(false); // the "Add product" popup
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadStock = useCallback((productId) => api.get('/dispatched-units/in-stock', { params: { productId } })
    .then((r) => (r.data.data || []).map((u) => u.serialNumber)).catch(() => [])
    .then((serials) => setStock((p) => ({ ...p, [productId]: serials }))), []);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/invoices/${id}`);
      const invoice = data.data;
      setInv(invoice); setDraft(toDraft(invoice)); setError('');
      [...new Set((invoice.lineItems || []).map((li) => li.productId).filter(Boolean))].forEach(loadStock);
      api.get('/invoices/history', { params: { invoiceId: id, limit: 20 } }).then((r) => setHistory(r.data.data || [])).catch(() => {});
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load the invoice');
    }
  }, [id, loadStock]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.get('/settings').then(({ data }) => setSettings(data.data || {})).catch(() => {}); }, []);

  if (error || !inv) return <div className="p-10 text-center text-slate-500">{error || 'Loading invoice…'}</div>;

  // ── What may be changed ───────────────────────────────────────────────────
  const locked = inv.status === 'cancelled' || Boolean(inv.dbeInvoiceId);
  const hasReceipts = (inv.receipts || []).some((r) => !r.reversedAt);
  const topAdmin = isTopAdmin(user) && hasPermission('invoices:write');
  // Others with this screen (Serial Manager) change serials and take units off, nothing else
  const canEditAll = !locked && topAdmin && !hasReceipts && inv.invoiceType !== 'retail';

  // ── What was changed ──────────────────────────────────────────────────────
  const saved = toDraft(inv);
  const { lines } = draft;
  const headerChanged = HEADER.filter((k) => !same(draft[k], saved[k]));
  const chargesChanged = CHARGES.filter((k) => !same(draft[k], saved[k]));
  const linesChanged = !same(lines, saved.lines);
  const priced = (l) => l.map((li) => [li.index, num(li.quantity), num(li.unitPrice), li.discountType, num(li.discountValue), num(li.taxRate)]);
  const moneyChanged = chargesChanged.some((k) => k !== 'additionalLabel') || !same(priced(lines), priced(saved.lines));
  const changed = headerChanged.length > 0 || chargesChanged.length > 0 || linesChanged;
  // Serial swaps and fewer units have their own save, which also works on paid invoices
  const onlyUnits = !headerChanged.length && !chargesChanged.length && lines.every((li) => {
    const old = saved.lines[li.index];
    return old && num(li.quantity) <= old.quantity && LINE_DETAILS.every((k) => same(li[k], old[k]));
  });

  const chosen = new Set(lines.flatMap((li) => li.serialNumbers));
  const oldSerials = saved.lines.flatMap((li) => li.serialNumbers);
  const released = oldSerials.filter((sn) => !chosen.has(sn));
  const assigned = [...chosen].filter((sn) => !oldSerials.includes(sn));
  const freeFor = (productId) => [
    ...saved.lines.filter((li) => li.productId === productId).flatMap((li) => li.serialNumbers),
    ...(stock[productId] || []),
  ].filter((sn, i, all) => !chosen.has(sn) && all.indexOf(sn) === i);

  const totals = withTotals(inv, draft);
  // Until an amount changes, show the invoice's own saved figures
  const shown = {
    ...inv, ...draft, chargeLines: inv.chargeLines,
    lineItems: moneyChanged ? totals.lineItems : lines.map((li) => {
      const old = inv.lineItems[li.index];
      return { ...li, taxRate: old.taxRate, taxAmount: old.taxAmount, lineTotal: old.lineTotal };
    }),
    ...(moneyChanged ? { subtotal: totals.subtotal, taxAmount: totals.taxAmount, totalAmount: totals.totalAmount } : {}),
  };
  const newTotal = shown.totalAmount;

  // ── Changing it ───────────────────────────────────────────────────────────
  const set = (key) => (value) => setDraft((p) => ({ ...p, [key]: value }));
  const setLine = (i, change) => setDraft((p) => ({ ...p, lines: p.lines.map((li, k) => (k === i ? { ...li, ...change } : li)) }));
  const replaceSerial = (i, n, sn) => setLine(i, { serialNumbers: lines[i].serialNumbers.map((s, k) => (k === n ? sn : s)) });
  const removeSerial = (i, n) => {
    const li = lines[i];
    const complete = li.serialNumbers.length >= num(li.quantity); // then the unit goes with it
    setLine(i, { serialNumbers: li.serialNumbers.filter((_, k) => k !== n), quantity: complete ? num(li.quantity) - 1 : li.quantity });
  };
  const assignSerial = (i, sn) => {
    const li = lines[i];
    const serialNumbers = [...li.serialNumbers, sn];
    setLine(i, { serialNumbers, quantity: Math.max(num(li.quantity), serialNumbers.length) });
  };
  const removeLine = (i) => setDraft((p) => ({ ...p, lines: p.lines.filter((_, k) => k !== i) }));
  const addProduct = () => {
    setDraft((p) => ({ ...p, lines: [...p.lines, {
      _key: `new-${Date.now()}`, productId: picked._id, productName: picked.name, productCode: picked.sku || '', description: '',
      hsnCode: picked.hsnCode || '', quantity: 1, unit: (picked.unit || 'PCS').toUpperCase(), unitPrice: num(picked.basePrice),
      discountType: '%', discountValue: 0, taxRate: num(picked.taxRate), serialNumbers: [],
    }] }));
    loadStock(picked._id);
    setPicking(false); setPicked(null);
  };

  const problem = () => {
    if (!draft.partyName.trim() && saved.partyName) return 'Enter the customer name';
    if (!draft.invoiceDate) return 'Enter the invoice date';
    for (const li of lines) {
      const name = li.productName.trim();
      const qty = Number(li.quantity);
      const old = saved.lines[li.index];
      if (!name) return 'Every item needs a name';
      if (!Number.isInteger(qty) || qty < 1) return `${name}: quantity must be a whole number, 1 or more`;
      if (num(li.unitPrice) < 0 || num(li.discountValue) < 0) return `${name}: rate and discount can't be negative`;
      const wasIncomplete = old?.serialNumbers.length > 0 && old.serialNumbers.length < old.quantity && qty === old.quantity;
      if (li.serialNumbers.length !== qty && (li.serialNumbers.length || old?.serialNumbers.length) && !wasIncomplete) {
        return `${name}: ${plural(qty, 'serial number')} needed, ${li.serialNumbers.length} chosen`;
      }
    }
    if (num(draft.additionalCharges) < 0 || num(draft.discountAmt) < 0 || num(draft.amountPaid) < 0) return "Amounts can't be negative";
    if (newTotal < 0) return "The discount can't be more than the invoice total";
    return '';
  };
  const askSave = () => { const p = problem(); if (p) toast.error(p); else setConfirm('save'); };

  const run = async (action) => {
    setBusy(true);
    try {
      if (action === 'cancel') {
        await api.patch(`/invoices/${id}/cancel`);
        toast.success('Invoice cancelled. Its serial numbers are back in stock.');
      } else {
        if (onlyUnits) {
          await api.put(`/invoices/${id}/manage/lines`, {
            updatedAt: inv.updatedAt,
            lines: lines.map((li) => ({ index: li.index, quantity: num(li.quantity), serialNumbers: li.serialNumbers })),
          });
        } else {
          const body = { updatedAt: inv.updatedAt };
          headerChanged.forEach((k) => { body[k] = k === 'amountPaid' ? num(draft[k]) : draft[k]; });
          if (body.dueDate === '') body.dueDate = null;
          if (linesChanged || chargesChanged.length) {
            // The server works the totals out again from the lines, so they always go together
            body.lineItems = lines.map(({ _key, index, ...li }) => ({
              ...li, productName: li.productName.trim(), quantity: num(li.quantity), unitPrice: num(li.unitPrice), discountValue: num(li.discountValue), taxRate: num(li.taxRate),
            }));
            body.additionalCharges = num(draft.additionalCharges);
            body.additionalLabel = draft.additionalLabel.trim() || 'Additional Charges';
            body.invoiceDiscount = num(draft.discountAmt);
          }
          await api.put(`/invoices/${id}/manage`, body);
        }
        toast.success(released.length ? `Invoice updated. ${plural(released.length, 'serial number')} back in stock.` : 'Invoice updated');
      }
      setConfirm('');
      await load();
    } catch (err) {
      setConfirm('');
      // api.js already shows a message for server errors, but not the reason for these
      if ([400, 404, 409].includes(err.response?.status)) toast.error(err.response.data?.message || 'Could not save the change');
      if (err.response?.status === 409) load();
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    try {
      await downloadInvoicePdf({ inv, settings });
    } catch (err) {
      toast.error(err.message || 'Could not create the PDF');
    }
  };

  // ── Inputs placed in the template ─────────────────────────────────────────
  const setShip = (k) => (v) => setDraft((p) => ({ ...p, shippingAddress: { ...p.shippingAddress, [k]: v } }));
  const lineInputs = lines.map((li, i) => {
    const free = freeFor(li.productId);
    const missing = Math.max(0, num(li.quantity) - li.serialNumbers.length);
    const canAssign = free.length > 0 && (canEditAll || (missing > 0 && li.serialNumbers.length > 0));
    const serialNumbers = (
      <div className="mt-1.5 space-y-1" data-line={i}>
        {li.serialNumbers.map((sn, n) => (
          <div key={sn} className="flex items-center gap-1" data-serial={sn}>
            <select className={`${box} min-w-0 flex-1 font-mono text-[11px] font-semibold text-blue-800`} aria-label={`Serial ${sn}`} title="Pick another serial to replace this one"
              value={sn} onChange={(e) => replaceSerial(i, n, e.target.value)}>
              <option value={sn}>{sn}</option>
              {free.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <button type="button" onClick={() => removeSerial(i, n)} disabled={num(li.quantity) <= 1} aria-label={`Remove serial ${sn}`}
              title={num(li.quantity) <= 1 ? 'The only unit: replace its serial, or remove the product' : 'Take this unit off the invoice'}
              className="rounded p-0.5 text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"><X size={13} /></button>
          </div>
        ))}
        {canAssign && (
          <select className={`${box} w-full text-[11px]`} aria-label={`Add a serial to ${li.productName}`} value="" onChange={(e) => assignSerial(i, e.target.value)}>
            <option value="">{missing ? `Add serial (${plural(missing, 'unit')} without one)…` : 'Add one more unit…'}</option>
            {free.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        )}
        {lines.length > 1 && (
          <button type="button" onClick={() => removeLine(i)} className="flex items-center gap-1 text-[11px] font-medium text-red-600 hover:underline"><Trash2 size={11} /> Remove product</button>
        )}
      </div>
    );
    if (!canEditAll) return { serialNumbers };
    const line = (k) => (v) => setLine(i, { [k]: v });
    return {
      serialNumbers,
      productName: <Field label="Item name" value={li.productName} onChange={line('productName')} />,
      description: <Field label="Description" placeholder="Description" value={li.description} onChange={line('description')} className="mt-1 w-full" />,
      hsnCode: <Field label="HSN" value={li.hsnCode} onChange={line('hsnCode')} className="w-full text-center" />,
      quantity: li.serialNumbers.length && li.serialNumbers.length === num(li.quantity)
        ? null // follows its serial numbers
        : <Field label="Quantity" type="number" min="1" value={li.quantity} onChange={line('quantity')} className="w-full text-center" />,
      unitPrice: (
        <div className="space-y-1">
          <Field label="Rate" type="number" min="0" step="any" value={li.unitPrice} onChange={line('unitPrice')} className="w-full text-right" />
          <div className="text-left text-[10px] text-slate-500">Discount</div>
          <div className="flex items-center gap-1 text-[10px]">
            <Field label="Item discount" type="number" min="0" step="any" value={li.discountValue} onChange={line('discountValue')} className="w-0 min-w-0 flex-1 text-right" />
            <select aria-label="Discount type" className="rounded border border-blue-200 bg-blue-50/50 py-0.5" value={li.discountType} onChange={(e) => setLine(i, { discountType: e.target.value })}><option>%</option><option>₹</option></select>
          </div>
        </div>
      ),
      taxRate: (
        <select aria-label="GST rate" className={`${box} mt-1`} value={num(li.taxRate)} onChange={(e) => setLine(i, { taxRate: num(e.target.value) })}>
          {[...new Set([...GST_RATES, num(li.taxRate)])].map((r) => <option key={r} value={r}>{r}%</option>)}
        </select>
      ),
    };
  });

  const { shippingAddress: ship } = draft;
  const edit = locked ? null : {
    lines: lineInputs,
    ...(canEditAll && {
      partyName: <Field label="Customer name" value={draft.partyName} onChange={set('partyName')} />,
      partyGST: <Field label="Customer GSTIN" value={draft.partyGST} onChange={set('partyGST')} className="w-36" />,
      partyPhone: <Field label="Customer mobile" value={draft.partyPhone} onChange={set('partyPhone')} className="mt-1 w-32" />,
      partyAddress: <Field label="Billing address" rows={3} value={draft.partyAddress} onChange={set('partyAddress')} className="mt-1 w-full" />,
      shippingAddress: (
        <div className="space-y-1 text-[11px]">
          <Field label="Ship to name" placeholder="Name" value={ship.label} onChange={setShip('label')} />
          <Field label="Shipping street" placeholder="Same as Bill To" rows={2} value={ship.street} onChange={setShip('street')} />
          <Field label="Shipping city" placeholder="City" value={ship.city} onChange={setShip('city')} />
          <div className="flex gap-1">
            <Field label="Shipping state" placeholder="State" value={ship.state} onChange={setShip('state')} className="w-1/2" />
            <Field label="Shipping PIN code" placeholder="PIN code" value={ship.pincode} onChange={setShip('pincode')} className="w-1/2" />
          </div>
        </div>
      ),
      invoiceDate: <Field label="Invoice date" type="date" value={draft.invoiceDate} onChange={set('invoiceDate')} className="w-32" />,
      dueDate: <Field label="Due date" type="date" value={draft.dueDate} onChange={set('dueDate')} className="w-32" />,
      warrantyPeriod: <Field label="Warranty period" value={draft.warrantyPeriod} onChange={set('warrantyPeriod')} />,
      salesmanName: <Field label="Salesman" value={draft.salesmanName} onChange={set('salesmanName')} />,
      addLine: (
        <button type="button" onClick={() => setPicking(true)} className="flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"><Plus size={13} /> Add product</button>
      ),
      additionalCharges: (
        <tr>
          <td className="py-1 pr-2"><Field label="Name of the additional charges" value={draft.additionalLabel} onChange={set('additionalLabel')} /></td>
          <td className="py-1 text-right">₹<Field label="Additional charges" type="number" min="0" step="any" value={draft.additionalCharges} onChange={set('additionalCharges')} className="w-20 text-right" /></td>
        </tr>
      ),
      discountAmt: <Field label="Invoice discount" type="number" min="0" step="any" value={draft.discountAmt} onChange={set('discountAmt')} className="w-20 text-right" />,
      // Money received on an order is recorded against the order, not here
      amountPaid: inv.orderId ? null : <Field label="Received amount" type="number" min="0" step="any" value={draft.amountPaid} onChange={set('amountPaid')} className="w-24 text-right" />,
      termsAndConditions: <Field label="Terms and conditions" rows={4} value={draft.termsAndConditions} onChange={set('termsAndConditions')} />,
    }),
  };

  const paid = num(inv.amountPaid);
  const cancelBlocked = inv.status === 'paid' ? 'A paid invoice cannot be cancelled' : '';
  const dialogs = {
    save: { title: `Save changes to invoice ${inv.invoiceNumber}?`, button: 'Save changes', cls: 'btn-primary' },
    cancel: { title: `Cancel invoice ${inv.invoiceNumber}?`, button: 'Cancel invoice', cls: 'btn-danger' },
  };
  const dialog = dialogs[confirm];

  return (
    <>
      <div className="mx-auto max-w-[900px] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="font-mono text-xl font-bold text-slate-900">{inv.invoiceNumber}</h2>
            <StatusBadge status={inv.status} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {cancelBlocked && !locked && <span className="text-xs text-slate-500">{cancelBlocked}</span>}
            <button type="button" onClick={download} className="btn-secondary flex items-center gap-1.5"><Download size={14} /> Download PDF</button>
            {!locked && (
              <button type="button" onClick={() => setConfirm('cancel')} disabled={Boolean(cancelBlocked)}
                className="btn-secondary flex items-center gap-1.5 border-red-200 text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50">
                <XCircle size={14} /> Cancel invoice
              </button>
            )}
          </div>
        </div>

        {inv.dbeInvoiceId && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">This invoice was created in the dealer app, so it can only be changed there.</div>
        )}
        {inv.status === 'cancelled' && (
          <div className="rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-sm text-slate-700">This invoice is cancelled. Its serial numbers went back to stock.</div>
        )}
        {!locked && topAdmin && hasReceipts && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">A payment is recorded on this invoice, so only its serial numbers can be replaced.</div>
        )}

        <div className="overflow-x-auto"><div className="min-w-[820px]"><InvoiceDocument inv={shown} settingsData={settings} edit={edit} /></div></div>

        {!locked && (
          <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-5 py-3 shadow">
            <p className="text-sm text-slate-600">{changed ? `Unsaved changes · New total ${inr(newTotal)}` : 'Click any highlighted value to change it.'}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setDraft(saved)} disabled={!changed} className="btn-secondary disabled:opacity-50">Undo changes</button>
              <button type="button" onClick={askSave} disabled={!changed} className="btn-primary disabled:opacity-50">Save changes</button>
            </div>
          </div>
        )}

        {history.length > 0 && (
          <div className="card p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-700">Changes to this invoice</h2>
            <ul className="space-y-3 text-sm">
              {history.map((h) => (
                <li key={h._id} className="border-l-2 border-slate-200 pl-3">
                  <div className="text-xs text-slate-500">{format(new Date(h.createdAt), 'dd MMM yyyy, hh:mm a')} · {h.performedBy?.name || 'Unknown user'} · {h.source || h.action}</div>
                  {(h.changes || []).filter((c) => !c.auto).map((c, k) => (
                    <div key={k} className="break-words text-slate-700">{c.label}: <span className="text-red-700">{c.from || '—'}</span> → <span className="text-green-700">{c.to || '—'}</span></div>
                  ))}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <Modal isOpen={Boolean(dialog)} onClose={() => !busy && setConfirm('')} title={dialog?.title}>
        <div className="space-y-3 text-sm text-slate-700">
          {confirm === 'save' && (
            <>
              {num(newTotal) !== num(inv.totalAmount) && <p>The total changes from {inr(inv.totalAmount)} to {inr(newTotal)}.</p>}
              {assigned.length > 0 && <p>Put on this invoice: <span className="font-mono">{assigned.join(', ')}</span></p>}
              {released.length > 0 && <p>Back in stock: <span className="font-mono">{released.join(', ')}</span></p>}
              {num(newTotal) === num(inv.totalAmount) && !assigned.length && !released.length && <p>The total and the serial numbers stay the same.</p>}
              {num(draft.amountPaid) > newTotal && (
                <p className="rounded-lg bg-amber-50 p-3 text-amber-800">The received amount of {inr(draft.amountPaid)} is more than the new total. It drops to the new total, and any difference has to be refunded to the customer.</p>
              )}
            </>
          )}
          {confirm === 'cancel' && <p>The invoice stays on record as cancelled, and its serial numbers go back to stock. This can&apos;t be undone.</p>}
          {confirm === 'cancel' && paid > 0 && (
            <p className="rounded-lg bg-amber-50 p-3 text-amber-800">{inr(paid)} was already received on this invoice. Refunds are not made automatically.</p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setConfirm('')} disabled={busy} className="btn-secondary">Go back</button>
            <button type="button" onClick={() => run(confirm)} disabled={busy} className={`${dialog?.cls} disabled:opacity-60`}>{busy ? 'Working…' : dialog?.button}</button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={picking} onClose={() => { setPicking(false); setPicked(null); }} title="Add product to the invoice">
        <div className="space-y-4">
          <ProductPicker product={picked} onChange={setPicked} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={addProduct} disabled={!picked} className="btn-primary disabled:opacity-50">Add</button>
            <button type="button" onClick={() => { setPicking(false); setPicked(null); }} className="btn-secondary">Cancel</button>
          </div>
        </div>
      </Modal>
    </>
  );
}
