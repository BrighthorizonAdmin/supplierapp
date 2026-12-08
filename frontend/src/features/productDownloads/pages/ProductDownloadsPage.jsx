import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Cpu, FileText, HardDriveDownload, Loader2, Package, Search } from 'lucide-react';
import api from '../../../services/api';
import { usePermission } from '../../../routes/ProtectedRoute';
import { getProductImageUrl } from '../../../utils/productImage';
import ProductDownloadsPanel from '../components/ProductDownloadsPanel';

const hasDrivers = (p) => (p.drivers || []).length > 0;
const hasDatasheet = (p) => Boolean(p.datasheet?.url);
const FILTERS = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'no-drivers', label: 'No drivers', test: (p) => !hasDrivers(p) },
  { id: 'no-datasheet', label: 'No datasheet', test: (p) => !hasDatasheet(p) },
];

const ProductRow = ({ product, active, disabled, onClick }) => {
  const imageUrl = getProductImageUrl((product.images || []).find((i) => i.isPrimary) || product.images?.[0]);
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-current={active}
      className={`flex w-full items-center gap-3 border-b border-l-[3px] border-b-slate-100 px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed ${
        active ? 'border-l-primary-600 bg-primary-50' : 'border-l-transparent hover:bg-slate-50'
      } ${disabled && !active ? 'opacity-50' : ''}`}
    >
      <span className="inline-flex flex-shrink-0 items-center justify-center rounded-lg h-10 w-10 overflow-hidden bg-slate-100 text-slate-400">
        {imageUrl ? <img src={imageUrl} alt="" loading="lazy" className="h-full w-full object-contain" /> : <Package size={17} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-sm font-medium leading-snug text-slate-800">{product.name}</span>
        <span className="block truncate text-xs text-slate-500">
          {product.sku || product.productCode}{product.isActive === false ? ' · Inactive' : ''}
        </span>
      </span>
      <span className="flex flex-shrink-0 flex-col items-end gap-1">
        {hasDrivers(product) && <span className="badge-blue gap-1" title="Drivers"><Cpu size={11} /> {product.drivers.length}</span>}
        {hasDatasheet(product) && <span className="badge-red gap-1" title="Datasheet"><FileText size={11} /> PDF</span>}
      </span>
    </button>
  );
};

/** Every product, with the drivers and datasheet customers can download on its website page. */
const ProductDownloadsPage = () => {
  const { hasPermission } = usePermission();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('product');
  const [products, setProducts] = useState(null); // null = loading
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [hasPending, setHasPending] = useState(false);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    api.get('/product-downloads').then(({ data }) => setProducts(data.data)).catch(() => setFailed(true));
  }, []);
  useEffect(() => { load(); }, [load]);

  // Warn before closing the tab with files that are not saved yet
  useEffect(() => {
    if (!hasPending) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasPending]);

  const searched = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (products || []).filter((p) => {
      const text = `${p.name} ${p.sku || ''} ${p.productCode || ''} ${p.category || ''}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [products, search]);
  const visible = searched.filter(FILTERS.find((f) => f.id === filter).test);
  const selected = products?.find((p) => p._id === selectedId);

  const select = (id) => {
    if (id === selectedId) return;
    if (hasPending && !window.confirm(`The files you chose for ${selected?.name} are not saved. Discard them?`)) return;
    setParams({ product: id }, { replace: true });
  };

  const onSaved = useCallback((downloads) => {
    setProducts((list) => list.map((p) => (p._id === downloads._id ? { ...p, ...downloads } : p)));
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col gap-5">
      <div className="flex-shrink-0">
        <h1 className="text-2xl font-bold text-slate-900">Drivers &amp; Datasheets</h1>
        <p className="text-sm text-slate-500 mt-0.5">Files customers can download on each product's website page</p>
      </div>

      <div className="card flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        {/* Products */}
        <div className="flex max-h-[45%] min-h-0 w-full flex-shrink-0 flex-col border-b border-slate-100 md:max-h-none md:w-[360px] md:border-b-0 md:border-r">
          <div className="flex-shrink-0 space-y-2.5 border-b border-slate-100 p-3">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input type="search" className="input pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search product, SKU or category" aria-label="Search products" />
            </div>
            <div className="flex gap-1">
              {FILTERS.map((f) => (
                <button key={f.id} type="button" onClick={() => setFilter(f.id)} className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${filter === f.id ? 'bg-primary-600 text-white' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'}`}>
                  {f.label}{products ? ` (${searched.filter(f.test).length})` : ''}
                </button>
              ))}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {failed ? (
              <div className="flex flex-col items-center gap-2 px-4 py-12 text-center text-sm text-slate-400">
                Products could not be loaded.
                <button type="button" className="btn-secondary inline-flex items-center justify-center gap-2 text-sm" onClick={load}>Try again</button>
              </div>
            ) : !products ? (
              <div className="flex flex-col items-center gap-2 px-4 py-12 text-center text-sm text-slate-400"><Loader2 size={20} className="animate-spin" /> Loading products…</div>
            ) : visible.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-12 text-center text-sm text-slate-400">No products found</div>
            ) : visible.map((p) => (
              <ProductRow key={p._id} product={p} active={p._id === selectedId} disabled={uploading} onClick={() => select(p._id)} />
            ))}
          </div>
        </div>

        {/* Files of the selected product */}
        <div className="min-h-0 min-w-0 flex-1">
          {selected ? (
            <ProductDownloadsPanel
              key={selected._id}
              product={selected}
              canEdit={hasPermission('products:write')}
              onSaved={onSaved}
              onPendingChange={setHasPending}
              onBusyChange={setUploading}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-slate-400">
              <span className="inline-flex flex-shrink-0 items-center justify-center rounded-lg h-12 w-12 bg-primary-50 text-primary-600"><HardDriveDownload size={22} /></span>
              Select a product to add its drivers and datasheet
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ProductDownloadsPage;
