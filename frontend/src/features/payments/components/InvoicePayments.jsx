// Receive Payment (payment adjustment), payment history and Send on WhatsApp for a
// Sales Invoice. Used only by InvoiceDetailPage; nothing else depends on it.
import { useState } from 'react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { IndianRupee, X, Undo2, MessageCircle } from 'lucide-react';
import api from '../../../services/api';
import { renderInvoicePdf } from '../printInvoices';

export const PAY_METHODS = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'NEFT', 'RTGS', 'Card', 'Other'];
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtD = (d) => { try { return format(new Date(d), 'dd MMM yyyy'); } catch (_) { return '—'; } };
const todayStr = () => format(new Date(), 'yyyy-MM-dd');

export const balanceOf = (inv) => r2(Math.max(0, (Number(inv?.totalAmount) || 0) - (Number(inv?.amountPaid) || 0)));

// A later payment can be received here only on invoices not tied to an order or the dealer app
export const canReceive = (inv) => Boolean(inv) && !inv.orderId && !inv.dbeInvoiceId && inv.invoiceType !== 'retail'
  && !['draft', 'cancelled'].includes(inv.status) && balanceOf(inv) > 0.009;

export function ReceivePaymentDialog({ inv, onClose, onSaved }) {
  const balance = balanceOf(inv);
  const [amount, setAmount] = useState(String(balance));
  const [method, setMethod] = useState('Cash');
  const [date, setDate] = useState(todayStr());
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const amt = r2(amount);
  const err = !(amt > 0) ? 'Enter the amount received'
    : amt > balance + 0.01 ? `Amount is more than the balance due (${inr(balance)})` : '';

  const save = async () => {
    if (err) return toast.error(err);
    setSaving(true);
    try {
      const { data } = await api.post(`/invoices/${inv._id}/receipts`, { amount: amt, method, date, reference, note });
      toast.success(amt >= balance - 0.01 ? 'Payment recorded — invoice is now fully paid' : `Payment recorded — ${inr(balance - amt)} still due`);
      onSaved?.(data?.data);
      onClose();
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Could not record the payment');
    } finally { setSaving(false); }
  };

  const lbl = 'block text-xs font-semibold text-slate-500 mb-1';
  const box = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="w-full max-w-md rounded-xl bg-white shadow-xl" id="rp-dialog">
        <div className="flex items-center justify-between border-b px-5 py-3">
          <div className="font-semibold text-slate-800">Receive Payment · {inv.invoiceNumber}</div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X size={18} /></button>
        </div>
        <div className="space-y-3 px-5 py-4">
          <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-center text-xs">
            <div><div className="text-slate-500">Invoice total</div><div className="font-semibold text-slate-800">{inr(inv.totalAmount)}</div></div>
            <div><div className="text-slate-500">Received</div><div className="font-semibold text-green-700">{inr(inv.amountPaid)}</div></div>
            <div><div className="text-slate-500">Balance due</div><div className="font-semibold text-red-600">{inr(balance)}</div></div>
          </div>
          <div>
            <label className={lbl}>Amount received *</label>
            <input id="rp-amount" className={box} inputMode="decimal" value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} />
            {err && <div className="mt-1 text-xs text-red-600">{err}</div>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={lbl}>Payment method *</label>
              <select id="rp-method" className={box} value={method} onChange={(e) => setMethod(e.target.value)}>
                {PAY_METHODS.map((m) => <option key={m}>{m}</option>)}
              </select>
            </div>
            <div>
              <label className={lbl}>Payment date *</label>
              <input id="rp-date" type="date" className={box} value={date} max={todayStr()} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>
          <div>
            <label className={lbl}>Reference (UTR / cheque no.)</label>
            <input id="rp-ref" className={box} value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} />
          </div>
          <div>
            <label className={lbl}>Note</label>
            <input id="rp-note" className={box} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t px-5 py-3">
          <button onClick={onClose} className="btn-outline">Cancel</button>
          <button id="rp-save" onClick={save} disabled={saving || Boolean(err)} className="btn-primary disabled:opacity-60">
            {saving ? 'Saving…' : 'Save Payment'}
          </button>
        </div>
      </div>
    </div>
  );
}

// Payments received later (shown under the invoice, not printed)
export function PaymentHistory({ inv, isSuperAdmin, onChanged }) {
  const list = inv?.receipts || [];
  if (!list.length) return null;
  const reverse = async (r) => {
    const reason = window.prompt(`Reverse the payment of ${inr(r.amount)} on ${fmtD(r.date)}?\nThe amount goes back to Balance Due.\n\nReason:`);
    if (reason === null) return;
    if (!reason.trim()) return toast.error('Give a reason to reverse the payment');
    try {
      const { data } = await api.patch(`/invoices/${inv._id}/receipts/${r._id}/reverse`, { reason: reason.trim() });
      toast.success('Payment reversed');
      onChanged?.(data?.data);
    } catch (e) { toast.error(e?.response?.data?.message || 'Could not reverse the payment'); }
  };
  return (
    <div className="max-w-4xl mx-auto mb-3 rounded-lg border border-slate-200 bg-white print:hidden" id="rp-history">
      <div className="border-b px-4 py-2 text-sm font-semibold text-slate-700">Payments received after the invoice</div>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-slate-500">
          <th className="px-4 py-2">Date</th><th className="px-4 py-2">Method</th><th className="px-4 py-2">Reference / note</th>
          <th className="px-4 py-2 text-right">Amount</th><th className="px-4 py-2">By</th><th className="px-4 py-2" />
        </tr></thead>
        <tbody>
          {list.map((r) => (
            <tr key={r._id} className={`border-t ${r.reversedAt ? 'text-slate-400 line-through' : 'text-slate-700'}`}>
              <td className="px-4 py-2 whitespace-nowrap">{fmtD(r.date)}</td>
              <td className="px-4 py-2">{r.method}</td>
              <td className="px-4 py-2">{[r.reference, r.note].filter(Boolean).join(' · ') || '—'}
                {r.reversedAt && <div className="text-xs no-underline" style={{ textDecoration: 'none' }}>Reversed by {r.reversedByName || '—'}: {r.reverseReason}</div>}
              </td>
              <td className="px-4 py-2 text-right whitespace-nowrap">{inr(r.amount)}</td>
              <td className="px-4 py-2">{r.receivedByName || '—'}</td>
              <td className="px-4 py-2 text-right">
                {!r.reversedAt && isSuperAdmin && inv.status !== 'cancelled' && (
                  <button onClick={() => reverse(r)} className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline" title="Reverse this payment">
                    <Undo2 size={12} /> Reverse
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Send on WhatsApp: shares the PDF straight to WhatsApp where the device allows it
// (phones, Chrome/Edge share sheet); otherwise downloads the PDF and opens a WhatsApp
// chat with the customer and a ready message — attach the downloaded PDF and press Send.
export function WhatsAppButton({ inv, settings, returnInfo }) {
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const dealer = inv.dealerId && typeof inv.dealerId === 'object' ? inv.dealerId : {};
    let phone = String(inv.partyPhone || dealer.phone || '').replace(/\D/g, '');
    if (phone.length < 10) {
      const typed = window.prompt('Customer WhatsApp number (10 digits):', phone);
      if (typed === null) return;
      phone = String(typed).replace(/\D/g, '');
    }
    if (phone.length === 10) phone = `91${phone}`;
    if (phone.length < 11 || phone.length > 15) return toast.error('Enter a valid WhatsApp number');

    const company = settings?.companyName || '';
    const due = balanceOf(inv);
    const name = inv.partyName || dealer.businessName || dealer.name || 'Customer';
    const text = [
      `Dear ${name},`,
      `Please find your invoice ${inv.invoiceNumber} dated ${fmtD(inv.invoiceDate)} for ${inr(inv.totalAmount)}.`,
      due > 0.009 ? `Balance due: ${inr(due)}${inv.dueDate ? ` (due by ${fmtD(inv.dueDate)})` : ''}.` : 'This invoice is fully paid. Thank you!',
      company ? `— ${company}` : '',
    ].filter(Boolean).join('\n');

    setBusy(true);
    try {
      const blob = await renderInvoicePdf({ inv, settings, returnInfo });
      const fileName = `${String(inv.invoiceNumber || 'Invoice').replace(/[\\/:*?"<>|]+/g, '-')}.pdf`;
      const file = new File([blob], fileName, { type: 'application/pdf' });
      // Mobile / share sheet: the PDF goes with the message
      if (navigator.canShare && navigator.canShare({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
        try { await navigator.share({ files: [file], text }); return; } catch (e) { if (e?.name === 'AbortError') return; }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
      toast.success('PDF downloaded — attach it in the WhatsApp chat and press Send', { duration: 6000 });
    } catch (e) {
      toast.error(e?.message || 'Could not create the PDF');
    } finally { setBusy(false); }
  };
  return (
    <button id="inv-whatsapp" onClick={send} disabled={busy} className="btn-outline flex items-center gap-1.5 disabled:opacity-60 text-green-700 border-green-200 hover:bg-green-50">
      <MessageCircle size={14} /> {busy ? 'Preparing…' : 'WhatsApp'}
    </button>
  );
}

export function ReceiveButton({ onClick }) {
  return (
    <button id="inv-receive" onClick={onClick} className="btn-outline flex items-center gap-1.5 text-blue-700 border-blue-200 hover:bg-blue-50">
      <IndianRupee size={14} /> Receive Payment
    </button>
  );
}
