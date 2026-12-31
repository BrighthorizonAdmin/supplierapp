import { useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { Link, useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import { Plus, Search } from 'lucide-react';
import api from '../../../services/api';
import StatusBadge from '../../../components/ui/StatusBadge';
import { isTopAdmin } from '../../../utils/roles';
import AddSerialModal from '../components/AddSerialModal';
import ManageInvoice from '../components/ManageInvoice';

const SERIAL_STATUS = {
  in_stock:   { label: 'In stock',   cls: 'badge-green' },
  dispatched: { label: 'Dispatched', cls: 'badge-blue' },
  delivered:  { label: 'Delivered',  cls: 'badge-purple' },
};

const fmtDate = (d) => (d ? format(new Date(d), 'dd MMM yyyy') : '—');
const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN')}`;

function SerialResult({ unit }) {
  const inv = unit.invoiceId;
  const inStock = unit.status === 'in_stock';
  const rows = [
    ['Product', unit.productId?.name || unit.productName || '—'],
    ['SKU', unit.productId?.sku || '—'],
    ['Printer type', unit.productId?.category || '—'],
  ];
  if (inv) {
    rows.push(
      ['Invoice', <Link key="inv" to={`/serial-management/invoices/${inv._id}`} className="font-mono font-semibold text-blue-700 underline hover:text-blue-900">{inv.invoiceNumber}</Link>],
      ['Invoice date', fmtDate(inv.invoiceDate)],
      ['Invoice status', <StatusBadge key="st" status={inv.status} />],
      ['Customer / Dealer', inv.partyName || unit.dealerId?.businessName || '—'],
      ['Phone', inv.partyPhone || '—'],
      ['Invoice total', inr(inv.totalAmount)],
    );
  } else if (!inStock) {
    rows.push(
      ['Order', unit.orderId?.orderNumber || '—'],
      ['Customer / Dealer', unit.dealerId?.businessName || '—'],
    );
  }
  const status = SERIAL_STATUS[unit.status];
  let note = '';
  if (inStock) note = 'This serial number is in stock. It is not on any invoice.';
  else if (!inv) note = unit.orderId ? 'This serial number is on an order that has no invoice yet.' : 'This serial number has left stock, but its invoice could not be found.';

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-mono text-xl font-bold text-slate-900">{unit.serialNumber}</h2>
        <span className={status?.cls || 'badge-gray'}>{status?.label || unit.status}</span>
      </div>
      {note && <p className="mt-2 text-sm text-slate-600">{note}</p>}
      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
        {rows.map(([label, value]) => (
          <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="font-medium text-slate-800">{value}</dd></div>
        ))}
      </dl>
    </div>
  );
}

export default function SerialManagementPage() {
  // The search lives in the address, so Back from an invoice returns to the same result
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const [text, setText] = useState(q);
  const [attempt, setAttempt] = useState(0); // searching the same text again looks it up again
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const inputRef = useRef(null);
  const canAdd = isTopAdmin(useSelector((s) => s.auth.user));

  const search = (value) => {
    const next = value.trim();
    setText(next);
    setParams(next ? { q: next } : {}, { replace: true });
    setAttempt((n) => n + 1);
  };

  useEffect(() => {
    setText(q); setResult(null); setError(''); setAdding(false);
    if (!q) { setLoading(false); return undefined; }
    const ctrl = new AbortController();
    setLoading(true);
    api.get('/dispatched-units/find', { params: { q }, signal: ctrl.signal })
      .then(({ data }) => { setResult(data.data); setLoading(false); })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setError(err.response?.data?.message || 'Could not search. Try again.');
        setLoading(false);
      });
    return () => ctrl.abort();
  }, [q, attempt]);

  const close = result?.type === 'none'
    ? [...result.serials.map((s) => [s.serialNumber, 'Serial number']), ...result.invoices.map((i) => [i.invoiceNumber, `Invoice${i.partyName ? ` · ${i.partyName}` : ''}`])]
    : [];

  return (
    <>
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Serials & Invoices</h1>
        <p className="mt-1 text-sm text-slate-500">Search a serial number to see where it is, or an invoice number to open and correct that invoice.</p>
      </div>

      <form className="card flex flex-wrap gap-3 p-4" onSubmit={(e) => { e.preventDefault(); search(text); inputRef.current?.select(); /* the next scan or typing replaces it */ }}>
        <div className="relative w-full sm:w-96">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input ref={inputRef} className="input w-full pl-9" autoFocus aria-label="Serial number or invoice number" placeholder="Serial number or invoice number"
            value={text} onChange={(e) => { setText(e.target.value); if (!e.target.value && q) search(''); }} />
        </div>
        <button type="submit" disabled={!text.trim()} className="btn-primary disabled:opacity-50">Search</button>
      </form>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {loading && <div className="p-10 text-center text-slate-500">Searching…</div>}

      {result?.type === 'serial' && <SerialResult unit={result.unit} />}
      {result?.type === 'invoice' && <ManageInvoice key={`${result.invoice._id}-${attempt}`} id={result.invoice._id} />}
      {result?.type === 'none' && (
        <div className="card p-8 text-center">
          <p className="font-medium text-slate-800">No serial number or invoice <span className="font-mono">{q}</span> was found.</p>
          <p className="mt-1 text-sm text-slate-500">
            {result.deleted ? 'This serial number was deleted from stock earlier. Adding it brings it back.' : 'It is not in stock and not on any invoice.'}
          </p>
          {canAdd && (
            <button type="button" onClick={() => setAdding(true)} className="btn-primary mt-4 inline-flex items-center gap-1.5"><Plus size={15} /> Add serial number</button>
          )}
          {close.length > 0 && (
            <div className="mx-auto mt-6 max-w-md border-t border-slate-200 pt-4 text-left">
              <p className="mb-2 text-xs font-medium text-slate-500">Did you mean</p>
              <ul className="space-y-1">
                {close.map(([value, kind]) => (
                  <li key={`${kind}-${value}`}>
                    <button type="button" onClick={() => search(value)} className="flex w-full items-center justify-between gap-3 rounded px-2 py-1 text-left hover:bg-slate-50">
                      <span className="font-mono text-sm font-semibold text-blue-700">{value}</span><span className="truncate text-xs text-slate-500">{kind}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
    {adding && <AddSerialModal serial={q} onClose={() => setAdding(false)} onAdded={(sn) => { setAdding(false); search(sn); }} />}
    </>
  );
}
