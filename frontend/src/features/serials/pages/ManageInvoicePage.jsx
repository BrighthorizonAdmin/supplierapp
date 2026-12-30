import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { ArrowLeft, Download, Trash2, Undo2, XCircle } from 'lucide-react';
import api from '../../../services/api';
import Modal from '../../../components/ui/Modal';
import StatusBadge from '../../../components/ui/StatusBadge';
import { downloadInvoicePdf } from '../../payments/printInvoices';

const fmtDate = (d) => (d ? format(new Date(d), 'dd MMM yyyy') : '—');
const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// What the screen edits: each line's units. A unit is one serial: `from` is the serial on
// the saved invoice, `to` the one it becomes, `removed` takes that unit off the invoice.
const toDraft = (inv) => (inv.lineItems || []).map((li) => ({
  removed: false,
  units: (li.serialNumbers || []).map((sn) => ({ from: sn, to: sn, removed: false })),
}));

export default function ManageInvoicePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [inv, setInv] = useState(null);
  const [draft, setDraft] = useState([]);
  const [stock, setStock] = useState({}); // productId -> serials in stock
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(''); // 'save' | 'cancel' | 'delete'
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/invoices/${id}`);
      const invoice = data.data;
      setInv(invoice); setDraft(toDraft(invoice)); setError('');
      const productIds = [...new Set((invoice.lineItems || []).map((li) => li.productId).filter(Boolean))];
      const [lists, hist] = await Promise.all([
        Promise.all(productIds.map((productId) => api.get('/dispatched-units/in-stock', { params: { productId } })
          .then((r) => [productId, (r.data.data || []).map((u) => u.serialNumber)]).catch(() => [productId, []]))),
        api.get('/invoices/history', { params: { invoiceId: id, limit: 20 } }).then((r) => r.data.data || []).catch(() => []),
      ]);
      setStock(Object.fromEntries(lists));
      setHistory(hist);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load the invoice');
    }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const back = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/serial-management'));

  if (error || !inv) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={back} className="flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"><ArrowLeft size={16} /> Back</button>
        <div className="p-10 text-center text-slate-500">{error || 'Loading invoice…'}</div>
      </div>
    );
  }

  const items = inv.lineItems || [];
  const locked = inv.status === 'cancelled' || Boolean(inv.dbeInvoiceId);
  const setLine = (i, change) => setDraft((p) => p.map((l, k) => (k === i ? { ...l, ...change } : l)));
  const setUnit = (i, u, change) => setDraft((p) => p.map((l, k) => (k === i ? { ...l, units: l.units.map((x, n) => (n === u ? { ...x, ...change } : x)) } : l)));

  const qtyOf = (i) => {
    if (draft[i].removed) return 0;
    return items[i].quantity - draft[i].units.filter((u) => u.removed).length;
  };
  const keptUnits = items.reduce((s, _, i) => s + qtyOf(i), 0);
  const chosen = new Set(draft.flatMap((l) => (l.removed ? [] : l.units.filter((u) => !u.removed).map((u) => u.to))));

  const swaps = draft.flatMap((l) => (l.removed ? [] : l.units.filter((u) => !u.removed && u.to !== u.from)));
  const removedUnits = items.reduce((s, li, i) => s + li.quantity - qtyOf(i), 0);
  const released = draft.flatMap((l) => l.units.filter((u) => l.removed || u.removed || u.to !== u.from).map((u) => u.from))
    .filter((sn) => !chosen.has(sn));
  const changed = swaps.length > 0 || removedUnits > 0;

  const run = async (action) => {
    setBusy(true);
    try {
      if (action === 'save') {
        const lines = items.map((_, index) => ({
          index, quantity: qtyOf(index),
          serialNumbers: draft[index].units.filter((u) => !u.removed).map((u) => u.to),
        })).filter((l) => l.quantity > 0);
        await api.put(`/invoices/${id}/manage/lines`, { updatedAt: inv.updatedAt, lines });
        toast.success(released.length ? `Invoice updated. ${plural(released.length, 'serial number')} back in stock.` : 'Invoice updated');
      } else if (action === 'cancel') {
        await api.patch(`/invoices/${id}/cancel`);
        toast.success('Invoice cancelled. Its serial numbers are back in stock.');
      } else {
        await api.delete(`/invoices/${id}/manage`);
        toast.success('Invoice deleted. Its serial numbers are back in stock.');
        setConfirm('');
        back();
        return;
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
      const settings = await api.get('/settings').then(({ data }) => data.data || {});
      await downloadInvoicePdf({ inv, settings });
    } catch (err) {
      toast.error(err.message || 'Could not create the PDF');
    }
  };

  const paid = Number(inv.amountPaid) || 0;
  const cancelBlocked = inv.status === 'paid' ? 'A paid invoice cannot be cancelled' : '';
  const deleteBlocked = inv.orderId ? 'An invoice made from an order cannot be deleted. Cancel it instead.' : '';

  const dialogs = {
    save: { title: 'Save changes to this invoice?', button: 'Save changes', cls: 'btn-primary' },
    cancel: { title: `Cancel invoice ${inv.invoiceNumber}?`, button: 'Cancel invoice', cls: 'btn-danger' },
    delete: { title: `Delete invoice ${inv.invoiceNumber}?`, button: 'Delete invoice', cls: 'btn-danger' },
  };
  const dialog = dialogs[confirm];

  return (
    <>
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={back} className="flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900">
          <ArrowLeft size={16} /> Back to Serials & Invoices
        </button>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={download} className="btn-secondary flex items-center gap-1.5"><Download size={14} /> Download PDF</button>
          {!locked && inv.status !== 'draft' && (
            <button type="button" onClick={() => setConfirm('cancel')} disabled={Boolean(cancelBlocked)} title={cancelBlocked || undefined}
              className="btn-secondary flex items-center gap-1.5 border-red-200 text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50">
              <XCircle size={14} /> Cancel invoice
            </button>
          )}
          {!inv.dbeInvoiceId && (
            <button type="button" onClick={() => setConfirm('delete')} disabled={Boolean(deleteBlocked)} title={deleteBlocked || undefined}
              className="btn-secondary flex items-center gap-1.5 border-red-200 text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50">
              <Trash2 size={14} /> Delete invoice
            </button>
          )}
        </div>
      </div>

      <div className="card p-5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-mono text-xl font-bold text-slate-900">{inv.invoiceNumber}</h1>
          <StatusBadge status={inv.status} />
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
          {[
            ['Customer / Dealer', inv.partyName || inv.dealerId?.businessName || '—'],
            ['Phone', inv.partyPhone || inv.dealerId?.phone || '—'],
            ['Invoice date', fmtDate(inv.invoiceDate)],
            ['Made from', [inv.quoteNumber && `Quote ${inv.quoteNumber}`, inv.orderId?.orderNumber && `Order ${inv.orderId.orderNumber}`].filter(Boolean).join(', ') || 'Direct invoice'],
            ['Total', inr(inv.totalAmount)],
            ['Received', inr(paid)],
            ['Balance', inr(inv.balance)],
            ['Salesman', inv.salesmanName || '—'],
          ].map(([label, value]) => (
            <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="font-medium text-slate-800">{value}</dd></div>
          ))}
        </dl>
      </div>

      {inv.dbeInvoiceId && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">This invoice was created in the dealer app, so it can only be changed there.</div>
      )}
      {inv.status === 'cancelled' && (
        <div className="rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-sm text-slate-700">This invoice is cancelled. Its serial numbers went back to stock.</div>
      )}

      <div className="card overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3 text-sm font-semibold text-slate-700">Products and serial numbers</div>
        {items.map((li, i) => {
          const line = draft[i];
          const qty = qtyOf(i);
          const free = (stock[li.productId] || []).filter((sn) => !chosen.has(sn));
          return (
            <div key={i} className={`border-b border-slate-100 px-5 py-4 last:border-0 ${line.removed ? 'bg-red-50/50' : ''}`} data-line={i}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className={`font-medium text-slate-800 ${line.removed ? 'line-through' : ''}`}>{li.productName}</div>
                  <div className="text-xs text-slate-500">
                    Qty {qty !== li.quantity && !line.removed ? <><s>{li.quantity}</s> {qty}</> : li.quantity} × {inr(li.unitPrice)} · Line total {inr(li.lineTotal)}
                  </div>
                </div>
                {!locked && items.length > 1 && (line.removed ? (
                  <button type="button" onClick={() => setLine(i, { removed: false })} className="flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"><Undo2 size={13} /> Keep product</button>
                ) : (
                  <button type="button" onClick={() => setLine(i, { removed: true })} disabled={keptUnits - qty < 1}
                    title={keptUnits - qty < 1 ? 'An invoice needs at least one product' : undefined}
                    className="flex items-center gap-1 text-xs font-medium text-red-600 hover:underline disabled:cursor-not-allowed disabled:opacity-50"><Trash2 size={13} /> Remove product</button>
                ))}
              </div>

              {!line.units.length && <p className="mt-2 text-xs text-slate-500">No serial numbers on this product.</p>}
              {!line.removed && line.units.map((u, n) => (
                <div key={u.from} className="mt-2 flex flex-wrap items-center gap-2 text-sm" data-serial={u.from}>
                  <span className={`w-44 truncate font-mono text-xs ${u.removed || u.to !== u.from ? 'text-slate-400 line-through' : 'font-semibold text-slate-800'}`} title={u.from}>{u.from}</span>
                  {!locked && !u.removed && (
                    <select className="input w-60 py-1 text-xs" aria-label={`Replace serial ${u.from}`} value={u.to === u.from ? '' : u.to}
                      disabled={!free.length && u.to === u.from}
                      onChange={(e) => setUnit(i, n, { to: e.target.value || u.from })}>
                      <option value="">{free.length || u.to !== u.from ? 'Replace with…' : 'No other serials in stock'}</option>
                      {u.to !== u.from && <option value={u.to}>{u.to}</option>}
                      {free.map((sn) => <option key={sn} value={sn}>{sn}</option>)}
                    </select>
                  )}
                  {!locked && li.quantity > 1 && (u.removed ? (
                    <button type="button" onClick={() => setUnit(i, n, { removed: false })} className="text-xs font-medium text-blue-600 hover:underline">Keep unit</button>
                  ) : (
                    <button type="button" onClick={() => setUnit(i, n, { removed: true, to: u.from })} disabled={qty <= 1} className="text-xs font-medium text-red-600 hover:underline disabled:cursor-not-allowed disabled:opacity-50">Remove unit</button>
                  ))}
                </div>
              ))}
            </div>
          );
        })}
        {!locked && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3">
            <p className="text-sm text-slate-600">
              {changed
                ? [swaps.length && `${plural(swaps.length, 'serial')} replaced`, removedUnits && `${plural(removedUnits, 'unit')} removed`].filter(Boolean).join(', ')
                : 'Replaced and removed serial numbers go back to stock when you save.'}
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setDraft(toDraft(inv))} disabled={!changed} className="btn-secondary disabled:opacity-50">Undo changes</button>
              <button type="button" onClick={() => setConfirm('save')} disabled={!changed} className="btn-primary disabled:opacity-50">Save changes</button>
            </div>
          </div>
        )}
      </div>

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
              {swaps.map((u) => <p key={u.from}><span className="font-mono">{u.from}</span> will be replaced by <span className="font-mono">{u.to}</span>.</p>)}
              {removedUnits > 0 && <p>{plural(removedUnits, 'unit')} will be taken off, and the invoice total will be recalculated.</p>}
              {released.length > 0 && <p>Back in stock: <span className="font-mono">{released.join(', ')}</span></p>}
              {removedUnits > 0 && paid > 0 && (
                <p className="rounded-lg bg-amber-50 p-3 text-amber-800">{inr(paid)} was already received. If the new total is lower than that, the received amount drops to the new total, and the difference has to be refunded to the customer.</p>
              )}
            </>
          )}
          {confirm === 'cancel' && <p>The invoice stays on record as cancelled, and its serial numbers go back to stock. This can&apos;t be undone.</p>}
          {confirm === 'delete' && <p>The invoice is removed completely, and its serial numbers go back to stock. This can&apos;t be undone.</p>}
          {['cancel', 'delete'].includes(confirm) && paid > 0 && inv.status !== 'cancelled' && (
            <p className="rounded-lg bg-amber-50 p-3 text-amber-800">{inr(paid)} was already received on this invoice. Refunds are not made automatically.</p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setConfirm('')} disabled={busy} className="btn-secondary">Go back</button>
            <button type="button" onClick={() => run(confirm)} disabled={busy} className={`${dialog?.cls} disabled:opacity-60`}>{busy ? 'Working…' : dialog?.button}</button>
          </div>
        </div>
      </Modal>
    </>
  );
}
