import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { fetchInvoices, deleteInvoice, issueInvoice, updateInvoice, manageDeleteInvoice } from '../paymentSlice';
import { isTopAdmin } from '../../../utils/roles';
import Table from '../../../components/ui/Table';
import Pagination from '../../../components/ui/Pagination';
import StatusBadge from '../../../components/ui/StatusBadge';
import { format } from 'date-fns';
import { Plus, Search, Eye, Trash2, Send, FileText, Download } from 'lucide-react';
import { usePermission } from '../../../routes/ProtectedRoute';
import { downloadInvoices } from '../printInvoices';

// The list's filters live in the address (?type=b2b&page=2…), so opening an invoice and
// coming back — with the browser or the invoice's Back button — keeps them.
export const LIST_URL_KEY = 'invoiceListUrl';
const FILTER_KEYS = ['search', 'dateFrom', 'dateTo', 'type', 'status'];
 
// Inline-editable Date cell for the table — keeps its own draft value so typing/
// picking a date doesn't feel laggy, and saves via the existing updateInvoice
// endpoint as soon as a complete date is chosen.
const EditableDateCell = ({ row, dispatch, canEdit }) => {
  const toInputValue = (v) => (v ? format(new Date(v), 'yyyy-MM-dd') : '');
  const [value, setValue] = useState(toInputValue(row.invoiceDate));
 
  useEffect(() => { setValue(toInputValue(row.invoiceDate)); }, [row.invoiceDate]);
 
  const handleChange = (e) => {
    const newValue = e.target.value;
    setValue(newValue);
    if (newValue) dispatch(updateInvoice({ id: row._id, body: { invoiceDate: newValue } }));
  };
 
  return (
    <input
      type="date"
      value={value}
      onChange={handleChange}
      onClick={(e) => e.stopPropagation()}
      disabled={row.status === 'cancelled' || !canEdit}
      title={canEdit ? undefined : 'Only Super Admin can change the invoice date'}
      className="input py-1 px-2 text-xs w-[150px] disabled:opacity-50 disabled:cursor-not-allowed"
    />
  );
};
 
const InvoiceListPage = () => {
  const dispatch  = useDispatch();
  const navigate  = useNavigate();
  const { invoices, invoicePagination, loading } = useSelector((s) => s.payment);
  const currentUser  = useSelector((s) => s.auth.user);
  const isSuperAdmin = isTopAdmin(currentUser);
  // Deleting an invoice: Serial Manager role and Super Admin
  const canDelete = usePermission().hasPermission('serials:manage') || isSuperAdmin;
 
  const [params, setParams] = useSearchParams();
  const page        = Math.max(1, Number(params.get('page')) || 1);
  const status      = params.get('status')   || '';
  const search      = params.get('search')   || '';
  const dateFrom    = params.get('dateFrom') || '';
  const dateTo      = params.get('dateTo')   || '';
  const invoiceType = params.get('type')     || ''; // '' = all, 'b2b', 'retail', 'b2c'
  // Changing a filter goes back to page 1; replace keeps Back from stepping through each keystroke
  const setFilters = (changes) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (Object.keys(changes).some((k) => FILTER_KEYS.includes(k))) next.delete('page');
    return next;
  }, { replace: true });
  const setPage = (p) => setFilters({ page: p > 1 ? String(p) : '' });
  const setStatus      = (v) => setFilters({ status: v });
  const setSearch      = (v) => setFilters({ search: v });
  const setDateFrom    = (v) => setFilters({ dateFrom: v });
  const setDateTo      = (v) => setFilters({ dateTo: v });
  const setInvoiceType = (v) => setFilters({ type: v });
  useEffect(() => {
    try { sessionStorage.setItem(LIST_URL_KEY, `/invoices${params.toString() ? `?${params}` : ''}`); } catch (_) { /* ignore */ }
  }, [params]);

  // Ticked invoices, kept while moving between pages and filters
  const [selected, setSelected] = useState(() => new Map()); // id -> invoice number
  const [downloading, setDownloading] = useState(false);
  const toggle = (row) => setSelected((prev) => {
    const next = new Map(prev);
    if (next.has(row._id)) next.delete(row._id); else next.set(row._id, row.invoiceNumber);
    return next;
  });
  const pageIds = (invoices || []).map((r) => r._id);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const togglePage = () => setSelected((prev) => {
    const next = new Map(prev);
    (invoices || []).forEach((r) => (allOnPage ? next.delete(r._id) : next.set(r._id, r.invoiceNumber)));
    return next;
  });
  const handleDownload = async () => {
    setDownloading(true);
    try {
      const { failed } = await downloadInvoices([...selected.keys()]);
      if (failed.length) toast.error(`${failed.length} invoice${failed.length === 1 ? '' : 's'} could not be loaded`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDownloading(false);
    }
  };
 
  useEffect(() => {
    dispatch(fetchInvoices({ page, limit: 20, status, search, dateFrom, dateTo, invoiceType }));
  }, [dispatch, page, status, search, dateFrom, dateTo, invoiceType]);
 
  const fmt = (n) => `₹${(n || 0).toLocaleString('en-IN')}`;
 
  const columns = [
    {
      key: 'select',
      label: (
        <input
          type="checkbox"
          className="h-4 w-4 cursor-pointer accent-blue-600"
          checked={allOnPage}
          onChange={togglePage}
          aria-label="Select all invoices on this page"
        />
      ),
      render: (_, row) => (
        <input
          type="checkbox"
          className="h-4 w-4 cursor-pointer accent-blue-600"
          checked={selected.has(row._id)}
          onChange={() => toggle(row)}
          aria-label={`Select invoice ${row.invoiceNumber}`}
        />
      ),
    },
    {
      key: 'invoiceNumber',
      label: 'Invoice #',
      render: (v, row) => (
        <div>
          <span className="font-mono text-xs font-semibold text-blue-700">{v}</span>
          {row.quoteNumber && (
            <div className="text-[10px] text-gray-400">from {row.quoteNumber}</div>
          )}
        </div>
      ),
    },
    {
      key: 'invoiceType',
      label: 'Type',
      render: (v) => (
        <span
          className={`px-2 py-0.5 rounded text-xs font-semibold ${
            v === 'retail'
              ? 'bg-green-100 text-green-800'
              : v === 'b2c'
              ? 'bg-purple-100 text-purple-800'
              : 'bg-blue-100 text-blue-800'
          }`}
        >
          {v === 'retail' ? 'Retail' : v === 'b2c' ? 'B2C' : 'B2B'}
        </span>
      ),
    },
    {
      key: 'partyName',
      label: 'Dealer',
      render: (v, row) => (row.invoiceType === 'b2c' ? '—' : v || row.dealerId?.businessName || row.dealerId?.name || '—'),
    },
    {
      key: 'notes',
      label: 'Customer',
      render: (v, row) => {
        if (row.invoiceType === 'b2c') {
          const parts = [row.partyName, row.partyPhone].filter(Boolean);
          return <span className="text-xs text-slate-600">{parts.length ? parts.join(' | ') : '—'}</span>;
        }
        if (row.invoiceType !== 'retail') return '—';
        // Notes format: "Retail sale to: Name | Phone"
        const match = (v || '').replace('Retail sale to: ', '');
        return <span className="text-xs text-slate-600">{match || '—'}</span>;
      },
    },
    {
      key: 'invoiceDate',
      label: 'Date',
      render: (v, row) => <EditableDateCell row={row} dispatch={dispatch} canEdit={isSuperAdmin} />,
    },
    {
      key: 'totalAmount',
      label: 'Amount',
      render: (v) => <span className="font-semibold">{fmt(v)}</span>,
    },
    {
      key: 'balance',
      label: 'Balance',
      render: (v, row) => { v = row.status === 'cancelled' ? 0 : v; return (
        <span className={v > 0 ? 'text-red-600 font-bold' : 'text-green-600 font-semibold'}>
          {fmt(v)}
        </span>
      ); },
    },
    {
      key: 'status',
      label: 'Status',
      render: (v) => <StatusBadge status={v} />,
    },
    {
      key: '_id',
      label: 'Actions',
      render: (id, row) => (
        <div className="flex gap-2">
          <button
            onClick={() => navigate(`/invoices/${id}`)}
            className="p-1.5 rounded hover:bg-blue-50 text-blue-600"
            title="View"
          >
            <Eye size={15} />
          </button>
          {row.status === 'draft' && (
            <>
              <button
                onClick={() => navigate(`/invoices/${id}/edit`)}
                className="p-1.5 rounded hover:bg-yellow-50 text-yellow-600"
                title="Edit"
              >
                <FileText size={15} />
              </button>
              <button
                onClick={() => dispatch(issueInvoice(id))}
                className="p-1.5 rounded hover:bg-green-50 text-green-600"
                title="Issue"
              >
                <Send size={15} />
              </button>
              {canDelete && (
                <button
                  onClick={() => {
                    if (window.confirm('Delete this draft invoice?')) dispatch(deleteInvoice(id));
                  }}
                  className="p-1.5 rounded hover:bg-red-50 text-red-500"
                  title="Delete"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </>
          )}
          {/* Super Admin: edit a generated invoice, delete one (dealer-app copies are deleted in the dealer app) */}
          {row.status !== 'draft' && (
            <>
              {row.status !== 'cancelled' && isSuperAdmin && (
                <button
                  onClick={() => navigate(`/invoices/${id}/edit`)}
                  className="p-1.5 rounded hover:bg-yellow-50 text-yellow-600"
                  title="Edit"
                >
                  <FileText size={15} />
                </button>
              )}
              {canDelete && !row.orderId && !row.dbeInvoiceId && (
                <button
                  onClick={() => {
                    if (window.confirm('Delete this invoice? Its serial numbers will go back to available stock.')) dispatch(manageDeleteInvoice(id));
                  }}
                  className="p-1.5 rounded hover:bg-red-50 text-red-500"
                  title="Delete"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </>
          )}
        </div>
      ),
    },
  ];
 
  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-900">Sales Invoices</h1>
        <button
          onClick={() => navigate('/invoices/new')}
          className="btn-primary flex items-center gap-2"
        >
                    <Plus size={16} /> New Invoice
        </button>
      </div>
 
      {/* Filters */}
      <div className="card p-4 flex flex-wrap gap-3">
        {/* Search */}
        <div className="relative w-full sm:w-80">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className="input pl-9 w-full"
            placeholder="Search invoice # or customer name..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
 
        {/* Custom date range filter */}
        <div className="flex items-center gap-2">
          <input
            type="date"
            className="input w-40"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(e) => setDateFrom(e.target.value)}
          />
          <span className="text-slate-400 text-sm">to</span>
          <input
            type="date"
            className="input w-40"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(e) => setDateTo(e.target.value)}
          />
          {(dateFrom || dateTo) && (
            <button
              onClick={() => setFilters({ dateFrom: '', dateTo: '' })}
              className="text-xs text-slate-500 hover:text-slate-700 underline"
            >
              Clear
            </button>
          )}
        </div>
 
        {/* Invoice Type filter */}
        <select
          className="input w-48"
          value={invoiceType}
          onChange={(e) => setInvoiceType(e.target.value)}
        >
          <option value="">All Types</option>
          <option value="b2b">B2B (Supplier → Dealer)</option>
          <option value="retail">Retail (Dealer → Customer)</option>
          <option value="b2c">B2C (Supplier → Customer)</option>
        </select>
 
        {/* Status filter */}
        <select
          className="input w-40"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">All Status</option>
          {['draft', 'issued', 'partial', 'paid', 'overdue', 'cancelled'].map((s) => (
            <option key={s} value={s} className="capitalize">
              {s.charAt(0).toUpperCase() + s.slice(1)}
            </option>
          ))}
        </select>
      </div>
 
      {/* Summary chips + download of the ticked invoices */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={() => setInvoiceType('')}
          className={`px-3 py-1 rounded-full text-sm font-medium border transition-colors ${
            invoiceType === ''
              ? 'bg-slate-800 text-white border-slate-800'
              : 'bg-white text-slate-600 border-slate-300 hover:border-slate-500'
          }`}
        >
          All Invoices
        </button>
        <button
          onClick={() => setInvoiceType('retail')}
          className={`px-3 py-1 rounded-full text-sm font-medium border transition-colors ${
            invoiceType === 'retail'
              ? 'bg-green-700 text-white border-green-700'
              : 'bg-white text-green-700 border-green-300 hover:border-green-500'
          }`}
        >
        Retail Sales
        </button>
        <button
          onClick={() => setInvoiceType('b2b')}
          className={`px-3 py-1 rounded-full text-sm font-medium border transition-colors ${
            invoiceType === 'b2b'
              ? 'bg-blue-700 text-white border-blue-700'
              : 'bg-white text-blue-700 border-blue-300 hover:border-blue-500'
          }`}
        >
        B2B Invoices
        </button>
        <button
          onClick={() => setInvoiceType('b2c')}
          className={`px-3 py-1 rounded-full text-sm font-medium border transition-colors ${
            invoiceType === 'b2c'
              ? 'bg-purple-700 text-white border-purple-700'
              : 'bg-white text-purple-700 border-purple-300 hover:border-purple-500'
          }`}
        >
        B2C Invoices
        </button>
        <div className="ml-auto flex items-center gap-3">
          {selected.size > 0 && (
            <button onClick={() => setSelected(new Map())} className="text-xs text-slate-500 underline hover:text-slate-700">
              Clear selection
            </button>
          )}
          <button
            onClick={handleDownload}
            disabled={selected.size === 0 || downloading}
            title={selected.size === 0 ? 'Tick the invoices to download' : 'One invoice downloads as a PDF; several download as a ZIP of PDFs'}
            className="btn-primary flex items-center gap-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download size={15} />
            {downloading ? 'Preparing…' : `Download${selected.size ? ` (${selected.size})` : ''}`}
          </button>
        </div>
      </div>
 
      {/* Table */}
      <div className="card">
        <Table columns={columns} data={invoices} loading={loading} />
        <Pagination pagination={invoicePagination} onPageChange={setPage} />
      </div>
    </div>
  );
};
 
export default InvoiceListPage;