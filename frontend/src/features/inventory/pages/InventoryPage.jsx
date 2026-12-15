import { useEffect, useState, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts';
import {
  Search, Filter, Download, AlertTriangle,
  TrendingUp, TrendingDown, Package, BarChart2, ChevronDown, Plus, X, Tag,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { fetchInventory, fetchInventoryStats, fetchWarehouses, adjustStock, editStockWithSerials } from '../inventorySlice';
import { fetchProducts } from '../../products/productSlice';
import Pagination from '../../../components/ui/Pagination';
import { format } from 'date-fns';
import api from '../../../services/api';
import { LOW_STOCK_THRESHOLD, STOCK_STATUS_META, getStockStatus, stockHint } from '../../../utils/stockLevels';

const fmtNum = (n) => {
  if (!n && n !== 0) return '—';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString('en-IN');
};
const fmtCurrency = (n) => (n != null ? `₹${Number(n).toLocaleString('en-IN')}` : '—');

const DONUT_COLORS = ['#22c55e', '#f59e0b', '#ef4444'];

// Status from the product's live stock: 0 = out of stock, 1–15 = low stock, more = in stock.
const stockStatus = (item) => getStockStatus(item.currentStockQty);

const StockChip = ({ item }) => {
  const meta = STOCK_STATUS_META[stockStatus(item)];
  return <span className={meta.badge}>{meta.label}</span>;
};

const STOCK_TABS = [
  { id: '', label: 'All Items', countKey: 'totalSKUs' },
  { id: 'in-stock', label: 'In Stock', countKey: 'inStockCount' },
  { id: 'low-stock', label: 'Low Stock', countKey: 'lowStockCount' },
  { id: 'out-of-stock', label: 'Out of Stock', countKey: 'outOfStockCount' },
];

const StatCard = ({ label, value, sub, subIcon: SubIcon, icon: Icon, iconBg, badge, badgeCls }) => (
  <div className="card p-4 flex items-start justify-between gap-3">
    <div className="flex-1 min-w-0">
      <p className="text-xs text-slate-500 mb-1">{label}</p>
      <div className="flex items-baseline gap-2 flex-wrap">
        <p className="text-2xl font-bold text-slate-900 leading-tight">{value ?? '—'}</p>
        {badge && <span className={`text-xs font-semibold px-1.5 py-0.5 rounded-full ${badgeCls}`}>{badge}</span>}
      </div>
      {sub && (
        <p className="text-xs text-slate-500 mt-1 flex items-center gap-1 leading-tight">
          {SubIcon && <SubIcon size={11} />}{sub}
        </p>
      )}
    </div>
    <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${iconBg}`}>
      <Icon size={18} />
    </div>
  </div>
);

const DonutTooltip = ({ active, payload }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow px-3 py-2 text-sm">
      <p className="font-semibold text-slate-800">{payload[0].name}</p>
      <p className="text-slate-600">{payload[0].value.toLocaleString()} items</p>
    </div>
  );
};

const AddStockModal = ({ warehouses, onClose, onSubmit, saving }) => {
  const { list: products } = useSelector((s) => s.product);
  const [productSearch, setProductSearch] = useState('');
  const [form, setForm] = useState({ productId: '', warehouseId: '', quantity: '', type: 'add' });
  const [touched, setTouched] = useState(false);

  const filtered = products.filter((p) =>
    !productSearch || p.name.toLowerCase().includes(productSearch.toLowerCase()) || (p.sku || '').toLowerCase().includes(productSearch.toLowerCase())
  );

  const setF = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const handleSubmit = (e) => {
    e.preventDefault();
    setTouched(true);
    if (!form.productId || !form.warehouseId || !form.quantity) return;
    onSubmit(form);
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-bold text-slate-900">Adjust Stock</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400"><X size={18} /></button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="label">Product</label>
            <input
              type="text"
              placeholder="Search by name or SKU..."
              value={productSearch}
              onChange={(e) => { setProductSearch(e.target.value); setF('productId', ''); }}
              className="input mb-1"
            />
            {productSearch && !form.productId && (
              <div className="border border-slate-200 rounded-lg max-h-40 overflow-y-auto">
                {filtered.length === 0 ? (
                  <p className="text-sm text-slate-400 px-3 py-2">No products found</p>
                ) : filtered.slice(0, 8).map((p) => (
                  <button key={p._id} type="button"
                    onClick={() => { setF('productId', p._id); setProductSearch(p.name); }}
                    className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 border-b border-slate-100 last:border-0">
                    <span className="font-medium text-slate-800">{p.name}</span>
                    {p.sku && <span className="text-slate-400 ml-2 text-xs">{p.sku}</span>}
                  </button>
                ))}
              </div>
            )}
            {touched && !form.productId && <p className="text-red-500 text-xs mt-1">Product is required</p>}
          </div>
          <div>
            <label className="label">Warehouse</label>
            <select className="input" value={form.warehouseId} onChange={(e) => setF('warehouseId', e.target.value)}>
              <option value="">Select warehouse...</option>
              {warehouses.map((w) => <option key={w._id} value={w._id}>{w.name} {w.code ? `(${w.code})` : ''}</option>)}
            </select>
            {touched && !form.warehouseId && <p className="text-red-500 text-xs mt-1">Warehouse is required</p>}
          </div>
          <div>
            <label className="label">Quantity</label>
            <input type="number" min="1" className="input" value={form.quantity}
              onChange={(e) => setF('quantity', e.target.value)} placeholder="Enter quantity" />
            {touched && !form.quantity && <p className="text-red-500 text-xs mt-1">Quantity is required</p>}
          </div>
          <div>
            <label className="label">Operation</label>
            <div className="flex gap-3">
              {[{ v: 'add', l: 'Add Stock' }, { v: 'remove', l: 'Remove Stock' }].map(({ v, l }) => (
                <label key={v} className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
                  <input type="radio" name="type" value={v} checked={form.type === v} onChange={() => setF('type', v)} className="text-blue-600" />
                  {l}
                </label>
              ))}
            </div>
          </div>
          <div className="flex gap-3 justify-end pt-2">
            <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving...' : 'Adjust Stock'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

const TagInput = ({ tags, onChange, onPendingChange }) => {
  const [inputValue, setInputValueState] = useState('');
  const inputRef = useRef(null);
  // Tell the parent about a serial that is typed but not yet committed with Enter/comma,
  // so it still counts toward the new stock and is saved on submit.
  const setInputValue = (v) => { setInputValueState(v); onPendingChange?.(v); };
  const typed = inputValue.trim().toUpperCase();
  const serialCount = tags.length + (typed && !tags.some((t) => (typeof t === 'string' ? t : t.value) === typed) ? 1 : 0);

  const normalizeTag = (raw) => ({
    value: raw.trim().toUpperCase(),
    date: format(new Date(), 'dd MMM yyyy'),
    dateISO: new Date().toISOString(),
  });

  const addTag = (raw) => {
    const v = raw.trim().toUpperCase();
    if (!v) return;
    setInputValue('');
    if (tags.some((t) => (typeof t === 'string' ? t : t.value) === v)) { toast.error(`"${v}" already added`); return; }
    onChange([...tags, v]);
  };

  const removeTag = (i) => onChange(tags.filter((_, idx) => idx !== i));

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(inputValue); }
  };

  const handleChange = (e) => {
    const v = e.target.value;
    if (v.endsWith(',')) addTag(v.slice(0, -1));
    else setInputValue(v);
  };

  const handlePaste = (e) => {
    e.preventDefault();
    const parts = e.clipboardData.getData('text').split(/[,\n\r\t]+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length <= 1) {
      // Single value — fill the input so user can review before pressing Enter
      setInputValue(parts[0] || '');
      return;
    }
    const next = [...tags];
    parts.forEach((p) => {
      const value = p.toUpperCase();
      if (value && !next.some((tag) => (typeof tag === 'string' ? tag : tag.value) === value)) {
        next.push(normalizeTag(p));
      }
    });
    onChange(next);
    setInputValue('');
  };

  return (
    <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2.5 border-b border-slate-100" onClick={() => inputRef.current?.focus()}>
        <input
          ref={inputRef}
          type="text"
          value={inputValue}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onBlur={() => addTag(inputValue)}
          placeholder="Press enter or add a comma after each serial"
          className="flex-1 text-sm text-slate-700 placeholder-slate-400 outline-none bg-transparent"
        />
        <Tag size={15} className="text-slate-400 flex-shrink-0" />
      </div>

      {tags.length > 0 && (
        <div className="p-3 space-y-3 max-h-52 overflow-y-auto">
          {tags.map((tag, i) => {
            const normalizedTag = typeof tag === 'string' ? { value: tag, date: format(new Date(), 'dd MMM yyyy') } : tag;
            return (
              <div key={i} className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-slate-800 break-all">{normalizedTag.value}</p>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-slate-500 uppercase tracking-[0.12em] whitespace-nowrap">{normalizedTag.date}</span>
                    <button type="button" onClick={() => removeTag(i)} className="text-slate-400 hover:text-red-500 leading-none">×</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-center justify-between px-3 py-2 border-t border-slate-100 bg-slate-50">
        <span className="text-xs text-slate-500">{serialCount} serial{serialCount !== 1 ? 's' : ''} added</span>
        {tags.length > 0 && (
          <button type="button" onClick={() => onChange([])}
            className="text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 px-3 py-1 rounded-lg">
            clear all
          </button>
        )}
      </div>
    </div>
  );
};

const EditStockModal = ({ item, onClose, onSubmit, saving }) => {
  const prod = item.productId || {};
  // Never below zero — the server counts a negative stock as 0 too when units are added
  const origCurrentQty = Math.max(0, item.currentStockQty ?? 0);

  const [tags, setTags] = useState([]);
  // A serial typed in the box but not yet confirmed with Enter/comma still counts.
  const [pendingSerial, setPendingSerial] = useState('');
  const pendingValue = pendingSerial.trim().toUpperCase();
  const tagValue = (t) => (typeof t === 'string' ? t : t.value);
  const hasPending = Boolean(pendingValue) && !tags.some((t) => tagValue(t) === pendingValue);
  const allTags = hasPending ? [...tags, pendingValue] : tags;
  // Stock only changes when serial numbers are assigned: each new serial adds one unit.
  const delta = allTags.length;
  const newStockQty = origCurrentQty + delta;
  const [loadingExist, setLoadingExist] = useState(true);
  const [existingSerials, setExistingSerials] = useState([]);
  const existingCount = existingSerials.length;

  useEffect(() => {
    if (!prod._id) { setLoadingExist(false); return; }
    api.get(`/dispatched-units/in-stock?productId=${prod._id}`)
      .then(({ data }) => setExistingSerials((data.data || []).map((u) => u.serialNumber).filter(Boolean)))
      .catch(() => setExistingSerials([]))
      .finally(() => setLoadingExist(false));
  }, [prod._id]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    // No serials assigned → nothing to update.
    if (allTags.length === 0) { onClose(); return; }
    const result = await onSubmit({
      productId: prod._id,
      warehouseId: item.warehouseId?._id || null,
      stockQuantity: allTags.length,
      // send array of objects so backend can store per-serial dates
      serialNumbers: allTags.map((tag) => (typeof tag === 'string'
        ? { serialNumber: tag, dispatchedAt: new Date().toISOString() }
        : { serialNumber: tag.value, dispatchedAt: tag.dateISO || new Date().toISOString() })),
      productName: prod.name,
    });
    if (result === false) { setTags([]); setPendingSerial(''); }
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-bold text-slate-900">Edit Stock</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400"><X size={18} /></button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">

          {/* Product */}
          <div>
            <label className="label">Product</label>
            <p className="text-sm font-semibold text-slate-800 bg-slate-50 px-3 py-2.5 rounded-lg border border-slate-200">
              {prod.name || '—'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
              <p className="mb-0.5 text-xs text-slate-500">Current stock</p>
              <div className="flex items-baseline gap-2">
                <span className="text-lg font-bold tabular-nums text-slate-800">{origCurrentQty}</span>
                {delta !== 0 && (
                  <span className={`rounded-md px-1.5 py-0.5 text-sm font-bold tabular-nums ${
                    delta > 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-600'
                  }`}>
                    {delta > 0 ? `+${delta}` : delta}
                  </span>
                )}
              </div>
            </div>
            <div className="rounded-xl border border-primary-200 bg-primary-50/60 px-3 py-2.5">
              <p className="mb-0.5 text-xs text-slate-500">New stock</p>
              <span className="text-lg font-bold tabular-nums text-slate-900">{newStockQty}</span>
            </div>
          </div>
          <p className={`rounded-lg px-3 py-2 text-sm font-medium ${
            delta > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-50 text-slate-500'
          }`}>
            {delta > 0
              ? `+${delta} unit${delta === 1 ? '' : 's'} will be added — stock goes from ${origCurrentQty} to ${newStockQty}`
              : 'Stock increases only when serial numbers are added below'}
          </p>
          {!loadingExist && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-slate-600">
                {existingCount > 0
                  ? `Registered serials (${existingCount})`
                  : 'No serials registered yet'}
              </p>
              {existingCount > 0 && (
                <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                  {existingSerials.map((sn) => (
                    <span key={sn} className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-xs font-medium text-slate-700">
                      {sn}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Serial Numbers */}
          <div>
            <label className="label mb-1">Serial Numbers</label>
            {loadingExist ? (
              <div className="h-24 flex items-center justify-center">
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-primary-600" />
              </div>
            ) : (
              <TagInput tags={tags} onChange={setTags} onPendingChange={setPendingSerial} />
            )}
            {tags.length > 0 && (
              <p className="text-xs mt-1 font-medium text-slate-500">
                {tags.length} serial{tags.length !== 1 ? 's' : ''} entered
                {' · included in the new stock above'}
              </p>
            )}
          </div>

          <div className="flex gap-3 justify-end pt-2">
            <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={saving || loadingExist} className="btn-primary disabled:opacity-40">
              {saving ? 'Saving...' : 'Update Stock'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

const InventoryPage = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { list, warehouses, stats, pagination, loading } = useSelector((s) => s.inventory);
  const { list: products } = useSelector((s) => s.product);
  // Filters and page live in the URL, so dashboard alerts can link straight to a
  // stock filter and Back from a product returns to the same filtered page.
  const [searchParams, setSearchParams] = useSearchParams();
  const stockTab = STOCK_TABS.find((t) => t.id === searchParams.get('status'))?.id || '';
  const page = Math.max(1, Number(searchParams.get('page')) || 1);
  const search = searchParams.get('search') || '';
  const category = searchParams.get('category') || '';
  const warehouseId = searchParams.get('warehouse') || '';
  // Changing a filter goes back to page 1; replace keeps Back from stepping through each change
  const setFilters = (changes) => setSearchParams((prev) => {
    const next = new URLSearchParams(prev);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (!('page' in changes)) next.delete('page');
    return next;
  }, { replace: true });
  const setPage = (p) => setFilters({ page: p > 1 ? String(p) : '' });
  const setCategory = (v) => setFilters({ category: v });
  const [searchInput, setSearchInput] = useState(search);
  const [showModal, setShowModal] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [editSaving, setEditSaving] = useState(false);
  const [rowSerialState, setRowSerialState] = useState({});
  const [hoveredSerial, setHoveredSerial] = useState(null);

  const handleSerialHover = async (item) => {
    const id = item._id;
    setHoveredSerial(id);
    const cur = rowSerialState[id];
    if (cur?.loaded) return;
    setRowSerialState(prev => ({ ...prev, [id]: { loaded: false, loading: true, serials: [] } }));
    try {
      const prodId = item.productId?._id;
      const { data } = await api.get(`/dispatched-units/in-stock?productId=${prodId}`);
      const serials = (data.data || []).map(u => u.serialNumber).filter(Boolean);
      setRowSerialState(prev => ({ ...prev, [id]: { loaded: true, loading: false, serials } }));
    } catch {
      setRowSerialState(prev => ({ ...prev, [id]: { loaded: true, loading: false, serials: [] } }));
    }
  };

  useEffect(() => {
    if (searchInput === search) return undefined; // e.g. restored from the URL
    const id = setTimeout(() => setFilters({ search: searchInput }), 400);
    return () => clearTimeout(id);
  }, [searchInput]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    dispatch(fetchInventoryStats());
    dispatch(fetchWarehouses());
    dispatch(fetchProducts({ limit: 200 }));
  }, [dispatch]);

  useEffect(() => {
    const params = { page, limit: 20 };
    if (stockTab) params.status = stockTab;
    if (warehouseId) params.warehouseId = warehouseId;
    if (search) params.search = search;
    if (category) params.category = category;
    dispatch(fetchInventory(params));
  }, [dispatch, page, stockTab, warehouseId, search, category]);

  const categories = useMemo(
    () => [...new Set(products?.map((p) => p?.category)?.filter(Boolean))]?.sort(),
    [products]
  );

  const donutData = stats ? [
    { name: 'In Stock', value: stats.distribution?.inStock || 0 },
    { name: 'Low Stock', value: stats.distribution?.lowStock || 0 },
    { name: 'Out of Stock', value: stats.distribution?.outOfStock || 0 },
  ] : [];
  const totalItems = donutData.reduce((s, d) => s + d.value, 0);
  const forecastPct = stats?.totalSKUs
    ? Math.round((stats.fastMovingCount / stats.totalSKUs) * 100)
    : 0;

  const switchTab = (id) => {
    const next = new URLSearchParams(searchParams);
    if (id) next.set('status', id); else next.delete('status');
    next.delete('page');
    setSearchParams(next, { replace: true });
  };

  const handleAdjustStock = async (form) => {
    setAdjusting(true);
    const res = await dispatch(adjustStock({ productId: form.productId, warehouseId: form.warehouseId, quantity: Number(form.quantity), type: form.type }));
    setAdjusting(false);
    if (!res.error) {
      setShowModal(false);
      dispatch(fetchInventoryStats());
    }
  };

  const handleEditStock = async (form) => {
    setEditSaving(true);

    // Register serial numbers — stock goes up by one unit per serial.
    if (form.serialNumbers.length > 0) {
      const res = await dispatch(editStockWithSerials({
        productId: form.productId,
        warehouseId: form.warehouseId,
        stockQuantity: form.serialNumbers.length,
        serialNumbers: form.serialNumbers,
        productName: form.productName,
      }));
      if (res.error) {
        const payload = res.payload;
        toast.error(
          typeof payload === 'string' ? payload
            : payload?.message || res.error.message || 'Failed to register serial numbers'
        );
        setEditSaving(false);
        return false;
      }
    }

    setEditSaving(false);
    setEditItem(null);
    const params = { page, limit: 20 };
    if (stockTab) params.status = stockTab;
    if (warehouseId) params.warehouseId = warehouseId;
    if (search) params.search = search;
    if (category) params.category = category;
    dispatch(fetchInventory(params));
    dispatch(fetchInventoryStats());
  };

  const handleExport = () => {
    if (!list.length) return;
    const headers = ['Product', 'SKU', 'Category', 'Warehouse', 'Available', 'Allocated', 'Total', 'Unit Price', 'Status'];
    const rows = list.map((item) => {
      const prod = item.productId || {};
      const wh = item.warehouseId || {};
      const status = STOCK_STATUS_META[stockStatus(item)].label;
      return [
        prod.name || '—', prod.productCode || '—', prod.category || '—',
        wh.name || '—',
        Math.max(0, item.currentStockQty ?? 0), item.quantityAllocated ?? 0, Math.max(0, item.quantityOnHand ?? 0),
        prod.basePrice ?? 0, status,
      ];
    });
    const escape = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const csv = [headers, ...rows].map((r) => r.map(escape).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inventory-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {showModal && (
        <AddStockModal
          warehouses={warehouses}
          onClose={() => setShowModal(false)}
          onSubmit={handleAdjustStock}
          saving={adjusting}
        />
      )}
      {editItem && (
        <EditStockModal
          item={editItem}
          onClose={() => setEditItem(null)}
          onSubmit={handleEditStock}
          saving={editSaving}
        />
      )}

      {/* ── Top section: donut + stat cards, equal height ── */}
      {/* FIX 1: items-stretch so the donut card grows to match the stat-cards grid height */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-stretch">

        {/* Donut chart card — h-full makes it fill the row height */}
        <div className="card p-5 lg:col-span-2 flex flex-col items-center h-full">
          <p className="text-xs font-bold text-slate-600 tracking-widest uppercase mb-3">
            Inventory Distribution
          </p>

          {totalItems === 0 ? (
            <div className="flex items-center justify-center flex-1 text-slate-400 text-sm">No data</div>
          ) : (
            <div className="w-full flex-1 min-h-0">
              <ResponsiveContainer width="100%" height={210}>
                <PieChart>
                  <Pie
                    data={donutData}
                    cx="50%" cy="50%"
                    innerRadius={60} outerRadius={90}
                    paddingAngle={3}
                    dataKey="value"
                  >
                    {donutData.map((_, i) => (
                      <Cell key={i} fill={DONUT_COLORS[i]} strokeWidth={0} />
                    ))}
                  </Pie>
                  <Tooltip content={<DonutTooltip />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Legend pushed to bottom */}
          <div className="flex items-center gap-5 mt-auto pt-3">
            {[
              { label: 'In Stock', color: 'bg-green-500' },
              { label: 'Low Stock', color: 'bg-amber-500' },
              { label: 'Out of Stock', color: 'bg-red-500' },
            ].map(({ label, color }) => (
              <div key={label} className="flex items-center gap-1.5">
                <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${color}`} />
                <span className="text-xs text-slate-600">{label}</span>
              </div>
            ))}
          </div>
        </div>

        {/* 6 stat cards */}
        <div className="lg:col-span-3 grid grid-cols-2 gap-3 content-start">
          <StatCard
            label="Total Network Stocks"
            value={fmtNum(stats?.totalOnHand)}
            sub={`${stats?.inStockCount ?? 0} products in stock`}
            subIcon={TrendingUp}
            icon={BarChart2}
            iconBg="bg-primary-100 text-primary-600"
          />
          <StatCard
            label="Total SKU's"
            value={fmtNum(stats?.totalSKUs)}
            sub={`${stats?.fastMovingCount ?? 0} new this month`}
            subIcon={Package}
            icon={Package}
            iconBg="bg-green-100 text-green-600"
          />
          <StatCard
            label="Low Stock Alert"
            value={stats?.lowStockCount ?? '—'}
            sub="need replenishment"
            subIcon={AlertTriangle}
            icon={AlertTriangle}
            iconBg="bg-red-100 text-red-500"
          />
          <StatCard
            label="Forecast Demand"
            value={`+${forecastPct}%`}
            sub="next 30 days"
            subIcon={TrendingUp}
            icon={TrendingUp}
            iconBg="bg-amber-100 text-amber-600"
          />
          <StatCard
            label="Fast-Moving Items"
            value={fmtNum(stats?.fastMovingCount)}
            sub="restocked in last 30 days"
            // sub="vs last year"
            subIcon={TrendingUp}
            icon={TrendingUp}
            iconBg="bg-green-100 text-green-600"
          />
          <StatCard
            label="Slow-Moving Items"
            value={fmtNum(stats?.slowMovingCount)}
            sub="not restocked in 90+ days"
            // sub="vs last year"
            subIcon={TrendingDown}
            icon={TrendingDown}
            iconBg="bg-slate-100 text-slate-500"
          />
        </div>
      </div>

      {/* ── Table card ── */}
      <div className="card overflow-hidden">

        <div className="flex items-center px-4 py-3 gap-4 w-full border-b border-slate-100">

          {/* Search */}
          <div className="relative flex-shrink-0">
            <Search
              size={13}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              placeholder="Search Product Name, Dealer, SKU..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="input pl-8 py-2 text-sm w-64"
            />
          </div>

          {/* Tabs */}
          <div className="flex min-w-0 items-center border-b border-slate-100 overflow-x-auto">
            {STOCK_TABS.map((tab) => (
              <button
                key={tab.id}
                onClick={() => switchTab(tab.id)}
                className={`px-5 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap ${stockTab === tab.id
                  ? 'border-primary-600 text-primary-600'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
              >
                {tab.label}{stats?.[tab.countKey] != null ? ` (${stats[tab.countKey]})` : ''}
              </button>
            ))}
          </div>

          {/* Push right side */}
          <div className="ml-auto flex items-center gap-3">

            {/* Category */}
            <div className="relative">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className={`input w-36 py-2 text-sm appearance-none pr-8 cursor-pointer ${!category ? 'text-slate-400' : 'text-slate-700'
                  }`}
              >
                <option value="" disabled hidden>
                  Select Category
                </option>

                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>

              {/* Dropdown icon */}
              <ChevronDown
                size={12}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />

              {/* Clear icon */}
              {category && (
                <button
                  onClick={() => setCategory('')}
                  className="absolute right-1 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-slate-100"
                >
                  <X size={12} className="text-slate-500" />
                </button>
              )}
            </div>

            {/* Export */}
            <button
              onClick={handleExport}
              className="flex items-center gap-1.5 px-3 py-2 bg-primary-600 text-white text-sm font-medium rounded-lg hover:bg-primary-700"
            >
              <Download size={13} /> Export
            </button>

          </div>
        </div>

        {/* Table header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
          <p className="text-sm font-semibold text-slate-800">Stock Details</p>
          <p className="text-xs text-slate-400">Low stock = 1–{LOW_STOCK_THRESHOLD} pieces · Out of stock = 0 pieces</p>
        </div>

        {/* Table */}
        {loading ? (
          <div className="flex items-center justify-center h-48">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  {['PRODUCT / SKU', /* 'LOCATION', */ 'AVAILABLE', 'ALLOCATED', 'TOTAL', 'UNIT PRICE', 'STOCK STATUS', 'ACTION'].map((h) => (
                    <th key={h} className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {list.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-14 text-center text-slate-400">
                      No inventory records found
                    </td>
                  </tr>
                ) : list.map((item) => {
                  const prod = item.productId || {};
                  const wh = item.warehouseId || {};
                  const loc = [wh.address?.city, wh.address?.state].filter(Boolean).join(' • ');
                  const serial = rowSerialState[item._id];
                  const isHovered = hoveredSerial === item._id;

                  return (
                    <tr key={item._id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-slate-800 leading-snug hover:bg-slate-50 transition-colors cursor-pointer" onClick={() => navigate(`/inventory/${item._id}`, { state: { inventory: item } })}>
                          {prod.name || '—'}
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          SKU: {prod.productCode || '—'}
                          {prod.category ? ` | Category: ${prod.category}` : ''}
                        </p>
                      </td>
                      {/* <td className="px-4 py-3.5">
                        <p className="text-slate-700 leading-snug">{wh.name || '—'}</p>
                        <p className="text-xs text-slate-400 mt-0.5">{loc || wh.code || ''}</p>
                      </td> */}
                      <td className="px-4 py-3.5">
                        <div
                          className="relative inline-block"
                        >
                          <p className="font-semibold text-slate-800 cursor-default">
                            {Math.max(0, item.currentStockQty ?? 0).toLocaleString('en-IN')}
                          </p>
                          {prod.unit && <p className="text-xs text-slate-400 mt-0.5">{prod.unit}</p>}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-slate-800">
                          {(item.quantityAllocated ?? 0).toLocaleString('en-IN')}
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5">Reserved</p>
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-slate-800">
                        {Math.max(0, (item.currentStockQty ?? 0) - (item.quantityAllocated ?? 0)).toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-slate-800">
                        {fmtCurrency(prod.basePrice)}
                      </td>
                      <td className="px-4 py-3.5">
                        <StockChip item={item} />
                        <p className="text-xs text-slate-400 mt-1">{stockHint(item.currentStockQty)}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <button
                          onClick={() => setEditItem(item)}
                          className="px-3 py-1.5 text-xs font-medium text-primary-600 border border-primary-300 rounded-lg hover:bg-primary-50 whitespace-nowrap"
                        >
                          Edit Stock
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <Pagination pagination={pagination} onPageChange={setPage} />
      </div>
    </div>
  );
};

export default InventoryPage;