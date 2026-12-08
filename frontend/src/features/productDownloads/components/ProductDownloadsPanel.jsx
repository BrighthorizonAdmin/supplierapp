import { useEffect, useState } from 'react';
import { Check, Cpu, ExternalLink, FileText, Loader2, Package, Pencil, Save, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../../services/api';
import { getProductImageUrl } from '../../../utils/productImage';
import FileDropZone from './FileDropZone';
import {
  MAX_DRIVERS, PLATFORMS, formatDate, formatSize, guessPlatform, uploadErrorMessage, uploadProductFile,
} from '../uploadProductFile';

let nextKey = 1;

const Section = ({ title, subtitle, count, children }) => (
  <section className="card">
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
      <div>
        <h3 className="font-semibold text-slate-900">{title}</h3>
        <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>
      </div>
      <span className="badge-gray">{count}</span>
    </div>
    <div className="p-5">{children}</div>
  </section>
);

const DriverFields = ({ value, onChange, disabled }) => (
  <div className="grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,1fr)_140px_120px]">
    <input
      className="input" maxLength={120} placeholder="Driver name" aria-label="Driver name" disabled={disabled}
      value={value.title} onChange={(e) => onChange({ ...value, title: e.target.value })}
    />
    <select
      className="input" aria-label="Platform" disabled={disabled}
      value={value.platform} onChange={(e) => onChange({ ...value, platform: e.target.value })}
    >
      {PLATFORMS.map((p) => <option key={p}>{p}</option>)}
    </select>
    <input
      className="input" maxLength={40} placeholder="Version" aria-label="Version" disabled={disabled}
      value={value.version} onChange={(e) => onChange({ ...value, version: e.target.value })}
    />
  </div>
);

/** A chosen file that is not on the website yet. */
const PendingFile = ({ item, disabled, onChange, onRemove }) => {
  const isDriver = item.kind === 'driver';
  const uploading = item.progress != null;
  const percent = Math.round((item.progress || 0) * 100);
  return (
    <div className="space-y-2 rounded-xl border border-primary-200 bg-primary-50/50 p-3">
      <div className="flex items-center gap-3">
        <span className={`inline-flex flex-shrink-0 items-center justify-center rounded-lg h-9 w-9 ${isDriver ? 'bg-primary-100 text-primary-700' : 'bg-red-50 text-red-600'}`}>
          {isDriver ? <Cpu size={17} /> : <FileText size={17} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-800">{item.file.name}</p>
          <p className="text-xs text-slate-500">{formatSize(item.file.size)}</p>
        </div>
        {uploading
          ? <span className="text-xs font-semibold tabular-nums text-primary-700">{percent}%</span>
          : <span className="badge-blue">Not saved</span>}
        <button type="button" className="rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 p-1.5" disabled={disabled} onClick={onRemove} aria-label={`Remove ${item.file.name}`}>
          <X size={15} />
        </button>
      </div>
      {isDriver && <DriverFields value={item.details} disabled={disabled} onChange={(details) => onChange({ details })} />}
      {uploading && (
        <div className="h-1.5 overflow-hidden rounded-full bg-primary-100" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-primary-600 transition-[width]" style={{ width: `${percent}%` }} />
        </div>
      )}
      {item.error && <p className="text-xs font-medium text-red-600">{item.error}</p>}
    </div>
  );
};

/**
 * Drivers and datasheet of one product. Chosen files wait here until Save; then they are
 * uploaded to this product and show on its website page.
 * Render with key={product._id} so nothing chosen for one product carries over to another.
 *   onSaved(downloads)  — { _id, datasheet, drivers } after any change
 *   onPendingChange(b)  — true while there are files that are not saved
 *   onBusyChange(b)     — true while uploading
 */
const ProductDownloadsPanel = ({ product, canEdit, onSaved, onPendingChange, onBusyChange }) => {
  const [pending, setPending] = useState([]);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(null); // { _id, title, platform, version }
  const [busyId, setBusyId] = useState(null); // driver id, or 'datasheet', being changed

  const drivers = product.drivers || [];
  const { datasheet } = product;
  const pendingDrivers = pending.filter((p) => p.kind === 'driver');
  const pendingSheet = pending.find((p) => p.kind === 'datasheet');
  const imageUrl = getProductImageUrl((product.images || []).find((i) => i.isPrimary) || product.images?.[0]);

  const hasPending = pending.length > 0;
  useEffect(() => { onPendingChange(hasPending); return () => onPendingChange(false); }, [hasPending, onPendingChange]);
  useEffect(() => { onBusyChange(saving); return () => onBusyChange(false); }, [saving, onBusyChange]);

  const patch = (key, changes) => setPending((list) => list.map((p) => (p.key === key ? { ...p, ...changes } : p)));
  const drop = (key) => setPending((list) => list.filter((p) => p.key !== key));

  const addDrivers = (files) => {
    const room = Math.max(0, MAX_DRIVERS - drivers.length - pendingDrivers.length);
    if (files.length > room) toast.error(`A product can have at most ${MAX_DRIVERS} drivers`);
    const items = files.slice(0, room).map((file) => ({
      key: nextKey++,
      kind: 'driver',
      file,
      details: { title: file.name.replace(/\.[^.]+$/, '').slice(0, 120), platform: guessPlatform(file.name), version: '' },
    }));
    setPending((list) => [...list, ...items]);
  };

  const chooseDatasheet = ([file]) => {
    const item = { key: nextKey++, kind: 'datasheet', file };
    setPending((list) => [...list.filter((p) => p.kind !== 'datasheet'), item]);
  };

  const save = async () => {
    if (pendingDrivers.some((p) => !p.details.title.trim())) { toast.error('Give every driver a name'); return; }
    setSaving(true);
    let saved = 0;
    // One at a time: each file is saved on its own, so one failure doesn't lose the others.
    for (const item of pending) {
      patch(item.key, { progress: 0, error: null });
      try {
        const downloads = await uploadProductFile({
          productId: product._id,
          kind: item.kind,
          file: item.file,
          details: item.details,
          onProgress: (progress) => patch(item.key, { progress }),
        });
        onSaved(downloads);
        drop(item.key);
        saved += 1;
      } catch (err) {
        patch(item.key, { progress: null, error: uploadErrorMessage(err) });
      }
    }
    setSaving(false);
    if (saved) toast.success(`${saved} file${saved === 1 ? '' : 's'} saved to ${product.name}`);
    if (saved < pending.length) toast.error('Some files were not saved. Check them and press Save again.');
  };

  const change = async (id, request, message) => {
    setBusyId(id);
    try {
      const { data } = await request();
      onSaved(data.data);
      toast.success(message);
      return true;
    } catch (err) {
      // `api` already shows every other error
      if ([400, 404, 409].includes(err.response?.status)) toast.error(uploadErrorMessage(err));
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const base = `/product-downloads/${product._id}`;
  const removeDriver = (d) => {
    if (!window.confirm(`Remove "${d.title}" from ${product.name}? Customers will no longer be able to download it.`)) return;
    change(d._id, () => api.delete(`${base}/drivers/${d._id}`), 'Driver removed');
  };
  const removeDatasheet = () => {
    if (!window.confirm(`Remove the datasheet from ${product.name}? Customers will no longer be able to download it.`)) return;
    change('datasheet', () => api.delete(`${base}/datasheet`), 'Datasheet removed');
  };
  const saveEdit = async () => {
    if (!editing.title.trim()) { toast.error('Enter a name for the driver'); return; }
    const { _id, ...details } = editing;
    if (await change(_id, () => api.patch(`${base}/drivers/${_id}`, details), 'Driver updated')) setEditing(null);
  };

  const onWebsite = product.isActive !== false && product.buvvasPrice > 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Which product these files belong to */}
      <div className="flex flex-shrink-0 items-center gap-3 border-b border-slate-100 px-4 py-3">
        <span className="inline-flex flex-shrink-0 items-center justify-center rounded-lg h-14 w-14 overflow-hidden rounded-xl bg-slate-100 text-slate-400">
          {imageUrl ? <img src={imageUrl} alt="" className="h-full w-full object-contain" /> : <Package size={22} />}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-slate-900">{product.name}</h2>
          <p className="text-xs text-slate-500">
            {[product.sku && `SKU ${product.sku}`, product.productCode, product.category].filter(Boolean).join(' · ')}
          </p>
        </div>
        {onWebsite ? <span className="badge-green">On website</span> : (
          <span className="badge-yellow" title="The website only shows active products that have a Buvvas price">
            Not on website: {product.isActive === false ? 'inactive' : 'no Buvvas price'}
          </span>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <Section title="Drivers" subtitle="Software customers install to use this product" count={drivers.length}>
          <div className="space-y-2.5">
            {drivers.map((d) => (
              <div key={d._id} className="rounded-xl border border-slate-200 p-3">
                <div className="flex items-center gap-3">
                  <span className="inline-flex flex-shrink-0 items-center justify-center rounded-lg h-9 w-9 bg-primary-50 text-primary-700"><Cpu size={17} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-800">{d.title}</span>
                      <span className="badge-blue">{d.platform}</span>
                      {d.version && <span className="badge-gray">v{d.version.replace(/^v/i, '')}</span>}
                    </div>
                    <a href={getProductImageUrl(d)} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-1 text-xs text-slate-500 hover:text-primary-700">
                      <span className="truncate">{d.originalName}</span>
                      <ExternalLink size={11} className="flex-shrink-0" />
                      <span className="flex-shrink-0">· {formatSize(d.size)} · {formatDate(d.uploadedAt)}</span>
                    </a>
                  </div>
                  {canEdit && (busyId === d._id ? <Loader2 size={16} className="animate-spin text-slate-400" /> : (
                    <>
                      <button
                        type="button" className="rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 p-1.5" disabled={saving} aria-label={`Edit ${d.title}`}
                        onClick={() => setEditing({ _id: d._id, title: d.title, platform: d.platform, version: d.version || '' })}
                      >
                        <Pencil size={14} />
                      </button>
                      <button type="button" className="rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 p-1.5" disabled={saving} aria-label={`Remove ${d.title}`} onClick={() => removeDriver(d)}>
                        <Trash2 size={14} />
                      </button>
                    </>
                  ))}
                </div>
                {editing?._id === d._id && (
                  <div className="mt-3 space-y-2">
                    <DriverFields value={editing} disabled={busyId === d._id} onChange={setEditing} />
                    <div className="flex justify-end gap-2">
                      <button type="button" className="btn-secondary inline-flex items-center justify-center gap-2 text-sm" onClick={() => setEditing(null)}>Cancel</button>
                      <button type="button" className="btn-primary inline-flex items-center justify-center gap-2 text-sm" disabled={busyId === d._id} onClick={saveEdit}><Check size={14} /> Update</button>
                    </div>
                  </div>
                )}
              </div>
            ))}
            {pendingDrivers.map((item) => (
              <PendingFile key={item.key} item={item} disabled={saving} onChange={(c) => patch(item.key, c)} onRemove={() => drop(item.key)} />
            ))}
            {canEdit
              ? <FileDropZone kind="driver" multiple disabled={saving} label="Choose drivers or drop them here" onFiles={addDrivers} />
              : drivers.length === 0 && <p className="text-sm text-slate-500">No drivers uploaded.</p>}
          </div>
        </Section>

        <Section title="Datasheet" subtitle="One PDF per product; a new one replaces the old" count={datasheet?.url ? 1 : 0}>
          <div className="space-y-2.5">
            {datasheet?.url && (
              <div className="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
                <span className="inline-flex flex-shrink-0 items-center justify-center rounded-lg h-9 w-9 bg-red-50 text-red-600"><FileText size={17} /></span>
                <div className="min-w-0 flex-1">
                  <a href={getProductImageUrl(datasheet)} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-sm font-semibold text-slate-800 hover:text-primary-700">
                    <span className="truncate">{datasheet.originalName || 'Datasheet.pdf'}</span> <ExternalLink size={12} className="flex-shrink-0" />
                  </a>
                  <p className="text-xs text-slate-500">{[formatSize(datasheet.size), formatDate(datasheet.uploadedAt)].filter(Boolean).join(' · ')}</p>
                </div>
                {pendingSheet && <span className="badge-yellow">Will be replaced</span>}
                {canEdit && (busyId === 'datasheet' ? <Loader2 size={16} className="animate-spin text-slate-400" /> : (
                  <button type="button" className="rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 p-1.5" disabled={saving} aria-label="Remove datasheet" onClick={removeDatasheet}>
                    <Trash2 size={14} />
                  </button>
                ))}
              </div>
            )}
            {pendingSheet && <PendingFile item={pendingSheet} disabled={saving} onRemove={() => drop(pendingSheet.key)} />}
            {canEdit
              ? (
                <FileDropZone
                  kind="datasheet" disabled={saving} onFiles={chooseDatasheet}
                  label={datasheet?.url ? 'Choose a new datasheet or drop it here' : 'Choose a datasheet or drop it here'}
                />
              )
              : !datasheet?.url && <p className="text-sm text-slate-500">No datasheet uploaded.</p>}
          </div>
        </Section>
      </div>

      {hasPending && (
        <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3">
          <p className="min-w-0 flex-1 text-xs text-slate-500">
            {saving ? 'Uploading. Keep this page open until it finishes.' : (
              <>{pending.length} file{pending.length === 1 ? '' : 's'} will be added to <b className="text-slate-800">{product.name}</b></>
            )}
          </p>
          <button type="button" className="btn-secondary inline-flex items-center justify-center gap-2 text-sm" disabled={saving} onClick={() => setPending([])}>Discard</button>
          <button type="button" className="btn-primary inline-flex items-center justify-center gap-2 text-sm" disabled={saving} onClick={save}>
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} {saving ? 'Uploading…' : 'Save to website'}
          </button>
        </div>
      )}
    </div>
  );
};

export default ProductDownloadsPanel;
