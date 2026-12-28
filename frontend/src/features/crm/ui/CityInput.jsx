// Buvvas CRM — City box. The list comes from Masters → City (with each city's state).
// Click the box or the arrow: the whole City master opens in a scrollable list; typing filters it by city or state.
// Picking a city also fills its state. A city that is not in the master can still be typed: it is added on save.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { I, useToast } from './kit';
import { useCrm } from '../store/CrmStore';
import { CityDlg, CITY_BLANK } from './CityMaster';
import { crmApi, errMsg, isQuietError } from '../crmApi';

const CityInput = ({ id, value, onChange, onBlur, style, cls = 'oin', disabled, ph = 'City', manage = true }) => {
  const { M, masters, setMasters } = useCrm();
  const toast = useToast();
  const [dlg, setDlg] = useState(null); // create / edit a city in the City master, right from the form
  const cs = masters.cityState || {};
  const off = useMemo(() => new Set(masters.cityOff || []), [masters.cityOff]);
  const all = useMemo(() => M('City').filter((c) => !off.has(c) || c === value), [M, off, value]); // extinct cities are not offered
  const wrap = useRef(null); const inp = useRef(null); const box = useRef(null); const srch = useRef(null); const listRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(null); // null = show the whole list (just opened); text = filter
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState(null);

  const shown = useMemo(() => {
    const t = (q || '').trim().toLowerCase();
    const rows = [...all].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })); // A to Z
    return t ? rows.filter((c) => c.toLowerCase().includes(t) || String(cs[c] || '').toLowerCase().includes(t)) : rows;
  }, [all, cs, q]);

  const place = () => {
    if (!wrap.current) return;
    const r = wrap.current.getBoundingClientRect();
    const z = wrap.current.offsetWidth ? r.width / wrap.current.offsetWidth : 1; // the CRM frame is zoomed to 80%
    const w = Math.max(320, r.width / z);
    const below = window.innerHeight / z - r.bottom / z - 16;
    const above = r.top / z - 16;
    const up = below < 220 && above > below;
    setPos({ left: Math.max(8, Math.min(r.left / z, window.innerWidth / z - w - 12)), top: up ? undefined : r.bottom / z + 4, bottom: up ? window.innerHeight / z - r.top / z + 4 : undefined, w, maxH: Math.min(420, Math.max(200, up ? above : below)) });
  };
  useLayoutEffect(() => { if (open) place(); }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (box.current && !box.current.contains(e.target) && wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    const sc = (e) => { if (!box.current || !box.current.contains(e.target)) place(); };
    document.addEventListener('mousedown', h); window.addEventListener('resize', place); document.addEventListener('scroll', sc, true);
    return () => { document.removeEventListener('mousedown', h); window.removeEventListener('resize', place); document.removeEventListener('scroll', sc, true); };
  }, [open]);
  useEffect(() => { // keep the highlighted row in view
    const el = listRef.current && listRef.current.children[hi];
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }, [hi, open]);

  const show = () => { setQ(null); const i = shown.indexOf(value); setHi(i >= 0 ? i : 0); setOpen(true); };
  const pick = (c) => { onChange(c, cs[c] || ''); setOpen(false); setQ(null); };
  const type = (v) => {
    const hit = all.find((c) => c.toLowerCase() === v.trim().toLowerCase());
    onChange(hit || v, hit ? cs[hit] : '');
    setQ(v); setHi(0); setOpen(true);
  };
  const key = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) show(); else setHi((i) => Math.min(i + 1, shown.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && open && shown[hi]) { e.preventDefault(); pick(shown[hi]); }
    else if (e.key === 'Escape' && open) { e.stopPropagation(); e.nativeEvent.stopPropagation(); setOpen(false); } // Esc closes only the list, not the dialog
    else if (e.key === 'Tab') setOpen(false);
  };
  const isNew = value && !all.some((c) => c.toLowerCase() === String(value).trim().toLowerCase());
  const known = value && all.find((c) => c.toLowerCase() === String(value).trim().toLowerCase());
  const create = () => { setOpen(false); setDlg({ ...CITY_BLANK, name: ((q || '').trim() || (isNew ? String(value).trim() : '')) }); };
  const edit = async () => {
    try { const info = (await crmApi.cityInfo()) || {}; const x = info[known] || {}; setDlg({ ...CITY_BLANK, ...x, cls: x.cls || '', pins: (x.pins || []).join(', '), name: known, old: known, state: cs[known] || '' }); }
    catch (e) { if (!isQuietError(e)) toast(errMsg(e)); }
  };
  const saveCity = async (b) => {
    try { const r = await crmApi.saveCity(b); setMasters(r); onChange(b.name, b.state); toast(b.old ? `${b.name} saved in the City master` : `${b.name} added to the City master under ${b.state}`); return true; }
    catch (e) { if (!isQuietError(e)) toast(errMsg(e)); return false; }
  };

  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 4, ...style }}>
    <span ref={wrap} style={{ position: 'relative', display: 'flex', alignItems: 'center', flex: 1, minWidth: 0 }}>
      <input ref={inp} className={cls} id={id} placeholder={ph} value={value || ''} disabled={disabled} autoComplete="off" style={{ width: '100%', minWidth: 0, paddingRight: 24 }}
        role="combobox" aria-expanded={open} aria-controls={`${id}-l`} aria-autocomplete="list"
        onFocus={show} onClick={() => { if (!open) show(); }} onChange={(e) => type(e.target.value)} onKeyDown={key} onBlur={onBlur} />
      <button type="button" tabIndex={-1} aria-label="Show all cities" title="Show all cities from Masters → City"
        disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={() => { if (open) setOpen(false); else { show(); setTimeout(() => srch.current && srch.current.focus(), 0); } }}
        style={{ position: 'absolute', right: 2, top: '50%', transform: 'translateY(-50%)', border: 0, background: 'none', padding: 2, cursor: 'pointer', color: 'var(--muted)', display: 'flex' }}>
        <I n={open ? 'chevron-up' : 'chevron-down'} />
      </button>
      {open && pos && createPortal(
        <div ref={box} className="odrop" onMouseDown={(e) => { if (e.target !== srch.current) e.preventDefault(); }}
          style={{ position: 'fixed', left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.w, maxHeight: pos.maxH, zIndex: 120, display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden' }}>
          <div className="sm muted" style={{ padding: '6px 10px', borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <span>{q && q.trim() ? `${shown.length} of ${all.length} cities` : `All ${all.length} cities, A to Z`}</span><span>Masters → City</span>
          </div>
          <div style={{ padding: 8, borderBottom: '1px solid var(--line)', position: 'relative' }}>
            <span style={{ position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)', display: 'flex' }}><I n="search" /></span>
            <input ref={srch} className="field" value={q || ''} placeholder="Search city or state" aria-label="Search city" autoComplete="off"
              style={{ width: '100%', height: 32, paddingLeft: 30, fontSize: 13 }}
              onChange={(e) => { setQ(e.target.value); setHi(0); }} onKeyDown={key} />
          </div>
          <div id={`${id}-l`} ref={listRef} role="listbox" style={{ overflowY: 'auto', overscrollBehavior: 'contain', flex: 1 }}>
            {shown.map((c, i) => (
              <div key={c} role="option" aria-selected={c === value} onMouseEnter={() => setHi(i)} onClick={() => pick(c)}
                style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '8px 12px', cursor: 'pointer', fontSize: 13.5, background: i === hi ? 'color-mix(in srgb,var(--acc) 12%,transparent)' : undefined, fontWeight: c === value ? 600 : 400 }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c}</span>
                <span className="muted sm" style={{ whiteSpace: 'nowrap' }}>{cs[c] || ''}</span>
              </div>
            ))}
          </div>
          {!shown.length && <div className="sm muted" style={{ padding: '8px 10px' }}>{isNew ? `"${String(value).trim()}" is not in the City master yet.` : 'No matching city'}</div>}
          {manage && !disabled && <button type="button" id={`${id}-create`} onClick={create} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '9px 12px', border: 0, borderTop: '1px solid var(--line)', background: 'none', color: 'var(--acc)', fontWeight: 600, fontSize: 13, cursor: 'pointer', textAlign: 'left' }}><I n="plus" />{(q || '').trim() && !shown.some((c) => c.toLowerCase() === q.trim().toLowerCase()) ? `Create "${q.trim()}"…` : 'Create a new city…'}</button>}
        </div>,
        (wrap.current && wrap.current.closest('.crmx')) || document.body,
      )}
    </span>
    {manage && !disabled && known && <button type="button" className="ib" id={`${id}-edit`} style={{ width: 24, height: 24, flex: 'none' }} onClick={edit} aria-label={`Edit ${known} in the City master`} title="Edit city"><I n="pencil" /></button>}
    {dlg && <CityDlg init={dlg} states={M('State')} onClose={() => setDlg(null)} onSave={saveCity} />}
    </span>
  );
};

export default CityInput;
