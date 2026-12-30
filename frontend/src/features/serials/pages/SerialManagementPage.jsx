import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import { Search } from 'lucide-react';
import api from '../../../services/api';
import Table from '../../../components/ui/Table';
import Pagination from '../../../components/ui/Pagination';
import StatusBadge from '../../../components/ui/StatusBadge';

const TABS = [['serials', 'Serial Numbers'], ['invoices', 'Invoices']];
const SERIAL_STATUS = {
  in_stock:   { label: 'In stock',   cls: 'badge-green' },
  dispatched: { label: 'Dispatched', cls: 'badge-blue' },
  delivered:  { label: 'Delivered',  cls: 'badge-purple' },
};

const fmtDate = (d) => (d ? format(new Date(d), 'dd MMM yyyy') : '—');
const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN')}`;
const InvoiceLink = ({ inv }) => (
  <Link to={`/serial-management/invoices/${inv._id}`} className="font-mono text-xs font-semibold text-blue-700 hover:underline">
    {inv.invoiceNumber}
  </Link>
);

const serialColumns = [
  { key: 'serialNumber', label: 'Serial Number', render: (v) => <span className="font-mono text-xs font-semibold text-slate-800">{v}</span> },
  { key: 'productName', label: 'Product', render: (v, row) => (
    <div>
      <div>{row.productId?.name || v || '—'}</div>
      {row.productId?.sku && <div className="text-xs text-slate-400">{row.productId.sku}</div>}
    </div>
  ) },
  { key: 'status', label: 'Serial Status', render: (v) => <span className={SERIAL_STATUS[v]?.cls || 'badge-gray'}>{SERIAL_STATUS[v]?.label || v}</span> },
  { key: 'invoiceId', label: 'Invoice #', render: (v, row) => {
    if (v) return <InvoiceLink inv={v} />;
    if (row.status !== 'in_stock' && row.orderId) return <span className="text-xs text-slate-500">Order {row.orderId.orderNumber} (not invoiced)</span>;
    return '—';
  } },
  { key: 'customer', label: 'Customer / Dealer', render: (_, row) => (row.status === 'in_stock' ? '—' : row.invoiceId?.partyName || row.dealerId?.businessName || '—') },
  { key: 'invoiceDate', label: 'Invoice Date', render: (_, row) => fmtDate(row.invoiceId?.invoiceDate) },
  { key: 'invoiceStatus', label: 'Invoice Status', render: (_, row) => (row.invoiceId ? <StatusBadge status={row.invoiceId.status} /> : '—') },
];

const invoiceColumns = [
  { key: 'invoiceNumber', label: 'Invoice #', render: (_, row) => <InvoiceLink inv={row} /> },
  { key: 'partyName', label: 'Customer / Dealer', render: (v, row) => v || row.dealerId?.businessName || '—' },
  { key: 'invoiceDate', label: 'Date', render: fmtDate },
  { key: 'lineItems', label: 'Products', render: (v = []) => (
    <div className="max-w-xs truncate" title={v.map((li) => li.productName).join(', ')}>{v.map((li) => `${li.productName} × ${li.quantity}`).join(', ')}</div>
  ) },
  { key: 'totalAmount', label: 'Amount', render: inr },
  { key: 'status', label: 'Status', render: (v) => <StatusBadge status={v} /> },
];

export default function SerialManagementPage() {
  // Tab, search and page live in the address, so Back from an invoice returns to the same results
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'invoices' ? 'invoices' : 'serials';
  const q = params.get('q') || '';
  const status = params.get('status') || '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const set = (changes) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (!('page' in changes)) next.delete('page');
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    return next;
  }, { replace: true });

  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const { data } = await (tab === 'serials'
          ? api.get('/dispatched-units/search', { params: { q, status, page }, signal: ctrl.signal })
          : api.get('/invoices', { params: { search: q, page }, signal: ctrl.signal }));
        setRows(data.data || []);
        setPagination(data.pagination);
        setError('');
        setLoading(false);
      } catch (err) {
        if (ctrl.signal.aborted) return;
        setRows([]); setPagination(null); setLoading(false);
        setError(err.response?.data?.message || 'Could not load the list');
      }
    }, 250);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [tab, q, status, page]);

  // Rows of the other tab have different columns — don't draw them while the new ones load
  const switchTab = (k) => { if (k !== tab) { setRows([]); setPagination(null); set({ tab: k === 'serials' ? '' : k, q: '', status: '' }); } };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Serials & Invoices</h1>
        <p className="mt-1 text-sm text-slate-500">Find a serial number and open its invoice to change serials, remove products, cancel or delete it.</p>
      </div>

      <div className="flex gap-1 border-b border-slate-200" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => switchTab(k)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${tab === k ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>
            {label}
          </button>
        ))}
      </div>

      <div className="card flex flex-wrap gap-3 p-4">
        <div className="relative w-full sm:w-96">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className="input w-full pl-9"
            autoFocus
            aria-label="Search"
            placeholder={tab === 'serials' ? 'Serial number, product, invoice # or customer…' : 'Invoice # or customer…'}
            value={q}
            onChange={(e) => set({ q: e.target.value })}
          />
        </div>
        {tab === 'serials' && (
          <select className="input w-44" aria-label="Serial status" value={status} onChange={(e) => set({ status: e.target.value })}>
            <option value="">All serials</option>
            <option value="on_invoice">On an invoice</option>
            <option value="in_stock">In stock</option>
          </select>
        )}
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      <div className="card">
        <Table
          columns={tab === 'serials' ? serialColumns : invoiceColumns}
          data={rows}
          loading={loading}
          emptyMessage={q ? `Nothing found for "${q}"` : tab === 'serials' ? 'No serial numbers yet' : 'No invoices yet'}
        />
        <Pagination pagination={pagination} onPageChange={(p) => set({ page: p > 1 ? String(p) : '' })} />
      </div>
    </div>
  );
}
