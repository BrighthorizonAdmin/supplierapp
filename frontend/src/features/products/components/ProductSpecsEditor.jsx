import { useEffect, useMemo, useState } from 'react';
import { ClipboardPaste, Copy, LayoutList, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../../services/api';

export const MAX_SPECS = 100;
const EMPTY_ROW = { key: '', value: '', unit: '' };

const norm = (s) => String(s || '').trim().toLowerCase();

/**
 * Turns text copied from a datasheet into spec rows. One spec per line, in any of
 * these shapes:  "Print speed: 300 mm/s"  ·  "Print speed<TAB>300 mm/s"  ·
 * "Print speed | 300 mm/s"  ·  "Print speed    300 mm/s" (2+ spaces).
 */
export const parseSpecText = (text) => String(text || '')
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean)
  .map((line) => {
    const parts = line.includes('\t') ? line.split('\t')
      : line.includes('|') ? line.split('|')
      : /:\s*/.test(line) ? [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1)]
      : line.split(/\s{2,}/);
    const cells = parts.map((p) => p.trim()).filter(Boolean);
    if (cells.length === 0) return null;
    return { key: cells[0].slice(0, 120), value: cells.slice(1).join(', ').slice(0, 500), unit: '' };
  })
  .filter((row) => row && row.key);

/**
 * "Technical specifications" table for the website product page, with three ways
 * to avoid typing every spec by hand:
 *   1. Copy from product   — every row and value from another product (variants)
 *   2. Category spec names — the spec names used by other products in the category
 *   3. Paste from datasheet — one "Name: value" per line
 */
const ProductSpecsEditor = ({ fields, append, remove, move, replace, register, getValues, errors, category, productId }) => {
  const [sources, setSources] = useState([]);
  const [copyFrom, setCopyFrom] = useState('');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');

  useEffect(() => {
    let cancelled = false;
    api.get('/products/spec-sources', { params: { category: category || undefined, excludeId: productId || undefined } })
      .then(({ data }) => { if (!cancelled) setSources(data.data || []); })
      .catch(() => { if (!cancelled) setSources([]); });
    return () => { cancelled = true; };
  }, [category, productId]);

  const sameCategory = useMemo(() => sources.filter((p) => category && p.category === category), [sources, category]);
  const otherCategory = useMemo(() => sources.filter((p) => !category || p.category !== category), [sources, category]);

  // Spec names used in this category, most common first, with the unit they usually carry.
  const categoryKeys = useMemo(() => {
    const byKey = new Map();
    sameCategory.forEach((p, productIndex) => {
      (p.technicalSpecs || []).forEach((s, rowIndex) => {
        const k = norm(s.key);
        if (!k) return;
        const entry = byKey.get(k) || { key: s.key.trim(), unit: '', count: 0, order: productIndex * 1000 + rowIndex };
        entry.count += 1;
        if (!entry.unit && s.unit) entry.unit = s.unit;
        byKey.set(k, entry);
      });
    });
    return [...byKey.values()].sort((a, b) => b.count - a.count || a.order - b.order);
  }, [sameCategory]);

  const currentRows = () => (getValues('technicalSpecs') || []);
  const filledCount = () => currentRows().filter((r) => norm(r.key) || norm(r.value)).length;

  const handleCopy = () => {
    const source = sources.find((p) => p._id === copyFrom);
    if (!source) return;
    const filled = filledCount();
    if (filled > 0 && !window.confirm(`Replace the ${filled} specification row${filled === 1 ? '' : 's'} already here with the ${source.technicalSpecs.length} from "${source.name}"?`)) return;
    replace(source.technicalSpecs.slice(0, MAX_SPECS).map((s) => ({ key: s.key || '', value: s.value || '', unit: s.unit || '' })));
    setCopyFrom('');
    toast.success(`Copied ${source.technicalSpecs.length} specifications — change only what differs`);
  };

  const handleCategoryKeys = () => {
    const have = new Set(currentRows().map((r) => norm(r.key)).filter(Boolean));
    const missing = categoryKeys.filter((k) => !have.has(norm(k.key)));
    if (missing.length === 0) { toast('All of this category\'s spec names are already listed', { icon: 'ℹ️' }); return; }
    const room = MAX_SPECS - currentRows().length;
    const rows = missing.slice(0, room).map((k) => ({ key: k.key, value: '', unit: k.unit || '' }));
    // Drop blank placeholder rows first so the new names aren't pushed below empties.
    const kept = currentRows().filter((r) => norm(r.key) || norm(r.value));
    replace([...kept, ...rows]);
    toast.success(`Added ${rows.length} spec name${rows.length === 1 ? '' : 's'} — just fill in the values`);
  };

  const handlePaste = () => {
    const parsed = parseSpecText(pasteText);
    if (parsed.length === 0) { toast.error('Put one specification per line, e.g. "Print speed: 300 mm/s"'); return; }
    const rows = currentRows().filter((r) => norm(r.key) || norm(r.value)).map((r) => ({ ...r }));
    let updated = 0;
    let added = 0;
    parsed.forEach((p) => {
      const existing = rows.find((r) => norm(r.key) === norm(p.key));
      if (existing) { existing.value = p.value; updated += 1; }
      else if (rows.length < MAX_SPECS) { rows.push(p); added += 1; }
    });
    replace(rows);
    setPasteText('');
    setPasteOpen(false);
    toast.success([added && `${added} added`, updated && `${updated} updated`].filter(Boolean).join(', ') || 'No changes');
  };

  const rowErrors = errors?.technicalSpecs;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-800">Technical specifications</h3>
          <p className="text-xs text-slate-400">Shown in the "Technical specifications" table on the website product page.</p>
        </div>
        <button type="button" disabled={fields.length >= MAX_SPECS} onClick={() => append({ ...EMPTY_ROW })} className="btn-secondary inline-flex items-center justify-center gap-2 text-sm">
          <Plus size={15} /> Add row
        </button>
      </div>

      {/* Shortcuts */}
      <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 md:grid-cols-3">
        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-600"><Copy size={13} /> Copy from a product</p>
          <div className="flex gap-1.5">
            <select className="input min-w-0 flex-1" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
              <option value="">{sources.length ? 'Choose a product…' : 'No products with specs yet'}</option>
              {sameCategory.length > 0 && (
                <optgroup label={`${category} (same category)`}>
                  {sameCategory.map((p) => <option key={p._id} value={p._id}>{p.name} · {p.technicalSpecs.length}</option>)}
                </optgroup>
              )}
              {otherCategory.length > 0 && (
                <optgroup label="Other categories">
                  {otherCategory.map((p) => <option key={p._id} value={p._id}>{p.name} · {p.technicalSpecs.length}</option>)}
                </optgroup>
              )}
            </select>
            <button type="button" disabled={!copyFrom} onClick={handleCopy} className="btn-secondary inline-flex items-center justify-center gap-2 text-sm">Copy</button>
          </div>
          <p className="text-[11px] text-slate-400">Best for variants — copies names and values.</p>
        </div>

        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-600"><LayoutList size={13} /> Category spec names</p>
          <button
            type="button"
            disabled={!category || categoryKeys.length === 0}
            onClick={handleCategoryKeys}
            className="btn-secondary inline-flex items-center justify-center gap-2 text-sm w-full"
          >
            {category
              ? categoryKeys.length ? `Use ${categoryKeys.length} names from ${category}` : `No ${category} specs yet`
              : 'Pick a category first'}
          </button>
          <p className="text-[11px] text-slate-400">Adds the names other products in this category use; you fill the values.</p>
        </div>

        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-600"><ClipboardPaste size={13} /> Paste from datasheet</p>
          <button type="button" onClick={() => setPasteOpen((o) => !o)} className="btn-secondary inline-flex items-center justify-center gap-2 text-sm w-full">
            {pasteOpen ? 'Close paste box' : 'Paste a spec list'}
          </button>
          <p className="text-[11px] text-slate-400">One per line: "Print speed: 300 mm/s" or copied table rows.</p>
        </div>
      </div>

      {pasteOpen && (
        <div className="space-y-2 rounded-xl border border-primary-200 bg-primary-50/40 p-3">
          <textarea
            rows={7}
            className="input resize-y font-mono"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={'Print method: Direct thermal\nPrint speed: 300 mm/s\nPaper width: 80 mm\nInterface: USB + LAN'}
          />
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-slate-500">
              {parseSpecText(pasteText).length} row{parseSpecText(pasteText).length === 1 ? '' : 's'} detected · names already listed get their value updated
            </p>
            <button type="button" onClick={handlePaste} className="btn-primary inline-flex items-center justify-center gap-2 text-sm">Add to table</button>
          </div>
        </div>
      )}

      {/* Rows */}
      {fields.length === 0 ? (
        <button
          type="button"
          onClick={() => append({ ...EMPTY_ROW })}
          className="flex w-full flex-col items-center gap-1 rounded-xl border border-dashed border-slate-300 px-4 py-8 text-sm text-slate-500 hover:border-primary-300 hover:bg-primary-50/40"
        >
          <SlidersHorizontal size={22} className="text-slate-400" />
          No specifications yet. Use a shortcut above or click to add a row.
        </button>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_88px_76px] gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <span>Specification</span><span>Value</span><span>Unit</span><span />
          </div>
          <div className="divide-y divide-slate-100">
            {fields.map((field, index) => {
              const err = rowErrors?.[index];
              return (
                <div key={field.id} className="px-3 py-2">
                  <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_88px_76px] items-center gap-2">
                    <input
                      className="input"
                      placeholder="e.g. Print speed"
                      {...register(`technicalSpecs.${index}.key`, {
                        maxLength: { value: 120, message: 'Keep the name within 120 characters' },
                        validate: (v, all) => (!!v?.trim() || !all.technicalSpecs?.[index]?.value?.trim()) || 'Add a name for this value',
                      })}
                    />
                    <input
                      className="input"
                      placeholder="e.g. 300"
                      {...register(`technicalSpecs.${index}.value`, { maxLength: { value: 500, message: 'Keep the value within 500 characters' } })}
                    />
                    <input className="input" placeholder="mm/s" {...register(`technicalSpecs.${index}.unit`, { maxLength: 30 })} />
                    <div className="flex items-center justify-end">
                      <button type="button" disabled={index === 0} onClick={() => move(index, index - 1)} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30" title="Move up">↑</button>
                      <button type="button" disabled={index === fields.length - 1} onClick={() => move(index, index + 1)} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30" title="Move down">↓</button>
                      <button type="button" onClick={() => remove(index)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" title="Remove row">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  {(err?.key || err?.value) && <p className="mt-1 text-xs text-red-500">{err.key?.message || err.value?.message}</p>}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default ProductSpecsEditor;
