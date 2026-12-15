import { useEffect, useRef, useState } from 'react';
import { ExternalLink, FileText, Loader2, Trash2, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../../services/api';
import {
  FILE_RULES, fileProblem, formatSize, uploadErrorMessage, uploadProductFile,
} from '../../productDownloads/uploadProductFile';

// Product datasheet (PDF), shown as "Download datasheet" on the website's
// product page. Saved immediately (separately from the product form), one per
// product — uploading again replaces it. Also managed, with drivers, in
// Catalog & stock → Drivers & datasheets.
const MAX_MB = FILE_RULES.datasheet.maxMb;

const ProductDatasheetField = ({ productId, initial }) => {
  const [datasheet, setDatasheet] = useState(initial || null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => { setDatasheet(initial || null); }, [initial]);

  const upload = async (file) => {
    if (!file) return;
    const problem = fileProblem('datasheet', file);
    if (problem) { toast.error(problem); return; }
    setBusy(true);
    try {
      const saved = await uploadProductFile({ productId, kind: 'datasheet', file });
      setDatasheet(saved.datasheet);
      toast.success(datasheet ? 'Datasheet replaced' : 'Datasheet uploaded');
    } catch (err) {
      toast.error(uploadErrorMessage(err));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const remove = async () => {
    if (!window.confirm('Remove this datasheet? It will no longer be downloadable on the website.')) return;
    setBusy(true);
    try {
      await api.delete(`/product-downloads/${productId}/datasheet`);
      setDatasheet(null);
      toast.success('Datasheet removed');
    } catch {
      // toast shown by api
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <label className="label mb-1">
        Datasheet (PDF)
        <span className="ml-2 text-xs font-normal text-gray-400">(customers can download it on the website · max {MAX_MB} MB)</span>
      </label>

      {!productId ? (
        <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500">
          Save the product first, then open it again to upload its datasheet.
        </p>
      ) : datasheet?.url ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <span className="inline-flex flex-shrink-0 items-center justify-center rounded-lg h-10 w-10 rounded-lg bg-red-50 text-red-600"><FileText size={20} /></span>
          <div className="min-w-0 flex-1">
            <a href={datasheet.url} target="_blank" rel="noreferrer" className="text-sm font-medium text-primary-600 hover:underline flex items-center gap-1 truncate">
              {datasheet.originalName || 'Datasheet.pdf'} <ExternalLink size={13} />
            </a>
            <div className="text-xs text-slate-500">
              {formatSize(datasheet.size)}
              {datasheet.uploadedAt && ` · uploaded ${new Date(datasheet.uploadedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`}
            </div>
          </div>
          <button type="button" className="btn-secondary inline-flex items-center justify-center gap-2 px-3 py-1.5 text-xs" disabled={busy} onClick={() => inputRef.current?.click()}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Replace
          </button>
          <button type="button" className="rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 p-2 text-slate-400 hover:text-red-600" disabled={busy} onClick={remove} aria-label="Remove datasheet">
            <Trash2 size={15} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); upload(e.dataTransfer.files?.[0]); }}
          className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 px-4 py-4 text-sm font-medium text-slate-600 transition hover:border-primary-400 hover:text-primary-700"
        >
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
          {busy ? 'Uploading…' : 'Upload datasheet PDF (click or drop here)'}
        </button>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => upload(e.target.files?.[0])}
      />
    </div>
  );
};

export default ProductDatasheetField;
