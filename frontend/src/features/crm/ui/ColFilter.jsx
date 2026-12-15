// Buvvas CRM — spreadsheet-style column filters for list pages. Under each column header there is a filter
// cell; clicking it opens a menu with Sort A→Z / Z→A, a search box and a tick list of the values in that
// column (with counts). Tick several values (Chennai + Bengaluru) to keep rows matching any of them; filters
// on several columns combine. The funnel button in the toolbar shows / hides the filter row (remembered per page).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { I } from './kit';

const KEY = 'crm-colfilter';
const SORT = '$sort'; // sort is kept inside the filter state so pages that memo on cf.f re-sort too
const BLANK = '(Blank)';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const isDate = (v) => v instanceof Date || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T|$)/.test(v));
const dateOf = (v) => (v instanceof Date ? v : new Date(String(v).length === 10 ? `${v}T00:00:00` : v));
// the text a value is listed and matched by (dates by day: 7 Dec 2026)
export const cfLabel = (v) => {
  if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) return BLANK;
  if (isDate(v)) { const d = dateOf(v); if (!Number.isNaN(d.getTime())) return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`; }
  return String(v).trim();
};
// sort value: numbers as numbers, dates (ISO or "7 Dec 2026") as time, text A→Z ignoring case
const toTime = (v) => {
  if (isDate(v)) return dateOf(v).getTime();
  if (typeof v === 'string' && /^\d{1,2} [A-Za-z]{3} \d{4}/.test(v)) { const t = Date.parse(v.slice(0, 11)); if (!Number.isNaN(t)) return t; }
  return null;
};
export const cfCompare = (a, b) => {
  const ea = cfLabel(a) === BLANK, eb = cfLabel(b) === BLANK;
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1; // blanks last
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const ta = toTime(a), tb = toTime(b);
  if (ta !== null && tb !== null) return ta - tb;
  return String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
};
// does a row value pass the ticked values (empty list = no filter)
export const cfPass = (v, sel) => !Array.isArray(sel) || !sel.length || sel.includes(cfLabel(v));
// distinct values of a column with counts, in sort order
export const cfValues = (rows, get) => {
  const m = new Map();
  rows.forEach((r) => { const v = get(r); const l = cfLabel(v); const x = m.get(l); if (x) x.n += 1; else m.set(l, { v: l, raw: v, n: 1 }); });
  return [...m.values()].sort((a, b) => cfCompare(a.raw, b.raw));
};
const used = (f) => Object.entries(f || {}).filter(([k, v]) => k !== SORT && Array.isArray(v) && v.length);
// values for column k's menu: from the rows that pass the OTHER columns' filters (like a spreadsheet)
export const cfValuesFor = (rows, get, f, k) => {
  const others = used(f).filter(([kk]) => kk !== k);
  return cfValues(others.length ? rows.filter((r) => others.every(([kk, sel]) => cfPass(get(r, kk), sel))) : rows, (r) => get(r, k));
};

export const useColFilter = (page) => {
  const [on, setOnS] = useState(() => { try { return localStorage.getItem(`${KEY}:${page}`) !== '0'; } catch (e) { return true; } });
  const [f, setF] = useState({});
  const src = useRef({ rows: [], get: () => '' });
  const setOn = (v) => { try { localStorage.setItem(`${KEY}:${page}`, v ? '1' : '0'); } catch (e) { /* private mode */ } setOnS(v); if (!v) setF((x) => (x[SORT] ? { [SORT]: x[SORT] } : {})); };
  const u = used(f);
  const sort = f[SORT] || null;
  // get(row, key) returns the value shown in that column
  const apply = (rows, get) => {
    src.current = { rows, get };
    let out = u.length ? rows.filter((r) => u.every(([k, sel]) => cfPass(get(r, k), sel))) : rows;
    if (sort && sort.k) out = [...out].sort((a, b) => cfCompare(get(a, sort.k), get(b, sort.k)) * sort.d);
    return out;
  };
  return {
    on, setOn, f, sort, src,
    set: (k, v) => setF((x) => ({ ...x, [k]: v })),
    setSort: (k, d) => setF((x) => ({ ...x, [SORT]: d ? { k, d } : null })),
    clear: () => setF((x) => (x[SORT] ? { [SORT]: x[SORT] } : {})),
    active: u.length > 0, count: u.length, apply,
  };
};

// funnel button for the list toolbar
export const FilterToggle = ({ on, count = 0, onClick }) => (
  <button type="button" className="oib" onClick={onClick} title={on ? 'Hide column filters' : 'Filter by any column'} aria-label={on ? 'Hide column filters' : 'Show column filters'} aria-pressed={on}
    style={{ width: 'auto', padding: '0 8px', gap: 4, display: 'inline-flex', alignItems: 'center', color: on ? 'var(--acc)' : undefined, background: on ? 'var(--acc-soft, rgba(27,91,208,.08))' : undefined, borderRadius: 6 }}>
    <I n="filter" /><span className="sm" style={{ fontWeight: 600 }}>Filter{count ? ` · ${count}` : ''}</span>
  </button>
);

const RESET = { textTransform: 'none', letterSpacing: 0, fontWeight: 400, color: 'var(--ink)', fontSize: 12.5, whiteSpace: 'normal', textAlign: 'left' };

// one filter cell: button + menu (sort, search, tick list). values() is called only when the menu opens.
export const ColMenu = ({ label, values, sel = [], onSel, sortDir = 0, onSort }) => {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [pos, setPos] = useState(null);
  const btn = useRef(null);
  const box = useRef(null);
  const list = open ? values() : [];
  const ql = q.trim().toLowerCase();
  const shown = ql ? list.filter((x) => x.v.toLowerCase().includes(ql)) : list;
  const selSet = new Set(sel);
  const isOn = (v) => !sel.length || selSet.has(v);
  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    // the CRM frame is zoomed (80%); fixed coordinates inside it are scaled, so convert from screen pixels
    const r = btn.current.getBoundingClientRect();
    const z = btn.current.offsetWidth ? r.width / btn.current.offsetWidth : 1;
    const w = 270;
    const left = Math.max(8, Math.min(r.left / z, window.innerWidth / z - w - 12));
    setPos({ left, top: r.bottom / z + 4, maxH: Math.max(220, window.innerHeight / z - r.bottom / z - 24) });
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (box.current && !box.current.contains(e.target) && btn.current && !btn.current.contains(e.target)) setOpen(false); };
    const k = (e) => { if (e.key === 'Escape') setOpen(false); };
    const close = () => setOpen(false);
    document.addEventListener('mousedown', h); document.addEventListener('keydown', k); window.addEventListener('resize', close);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); window.removeEventListener('resize', close); };
  }, [open]);
  const all = list.map((x) => x.v);
  const norm = (arr) => (arr.length >= all.length && all.every((v) => arr.includes(v)) ? [] : arr); // everything ticked = no filter
  const toggle = (v) => {
    const cur = sel.length ? sel : all;
    onSel(norm(cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]));
  };
  // with a search: "Select all results" (or Enter) keeps exactly the matching values, like a spreadsheet
  const shownAllOn = ql ? shown.length > 0 && sel.length > 0 && shown.every((x) => selSet.has(x.v)) : shown.length > 0 && shown.every((x) => isOn(x.v));
  const pickResults = () => { if (shown.length) onSel(norm(shown.map((x) => x.v))); };
  const toggleShown = () => {
    if (!ql) { onSel(shownAllOn ? ['\u0000none'] : []); return; } // untick all = show nothing until something is ticked
    if (!shownAllOn) { pickResults(); return; }
    const rest = sel.filter((v) => !shown.some((x) => x.v === v));
    onSel(rest.length ? rest : ['\u0000none']);
  };
  const summary = !sel.length ? '' : sel.filter((v) => v !== '\u0000none').length === 1 ? sel.filter((v) => v !== '\u0000none')[0] : sel.filter((v) => v !== '\u0000none').length ? `${sel.filter((v) => v !== '\u0000none').length} selected` : 'None';
  return (
    <>
      <button ref={btn} type="button" aria-label={`Filter ${label}`} aria-expanded={open} title={`Filter or sort ${label}`}
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); setQ(''); }}
        style={{ ...RESET, width: '100%', minWidth: 70, height: 26, borderRadius: 6, background: sel.length ? 'color-mix(in srgb,var(--acc) 12%,transparent)' : 'var(--fill)', padding: '0 6px 0 8px', display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: sel.length ? 'var(--acc)' : 'var(--muted)', fontWeight: sel.length ? 600 : 400 }}>
        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{summary || 'All'}</span>
        {sortDir ? <I n={sortDir > 0 ? 'arrow-up' : 'arrow-down'} /> : null}
        <I n="chevron-down" />
      </button>
      {open && pos && createPortal(
        <div ref={box} className="odrop" role="dialog" aria-label={`Filter ${label}`} onClick={(e) => e.stopPropagation()}
          style={{ ...RESET, position: 'fixed', left: pos.left, top: pos.top, width: 270, zIndex: 80, padding: 8, display: 'flex', flexDirection: 'column', gap: 6, maxHeight: Math.min(420, pos.maxH) }}>
          <div style={{ display: 'flex', gap: 4 }}>
            <button type="button" className={`btn xs ${sortDir > 0 ? 'p' : 'g'}`} style={{ flex: 1 }} onClick={() => onSort(sortDir > 0 ? 0 : 1)}><I n="arrow-up" />Sort A→Z</button>
            <button type="button" className={`btn xs ${sortDir < 0 ? 'p' : 'g'}`} style={{ flex: 1 }} onClick={() => onSort(sortDir < 0 ? 0 : -1)}><I n="arrow-down" />Sort Z→A</button>
          </div>
          <input className="field" autoFocus value={q} placeholder={`Search ${label.toLowerCase()}`} aria-label={`Search ${label} values`} style={{ height: 28 }}
            onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && ql) { pickResults(); setQ(''); } }} />
          <label className="ocolr" style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
            <input type="checkbox" checked={shownAllOn} onChange={toggleShown} /> {ql ? `Select all results (${shown.length})` : 'Select all'}
          </label>
          <div style={{ overflowY: 'auto', overscrollBehavior: 'contain', borderTop: '1px solid var(--line)', paddingTop: 4, minHeight: 60 }}>
            {shown.map((x) => (
              <label key={x.v} className="ocolr" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={isOn(x.v)} onChange={() => toggle(x.v)} />
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontStyle: x.v === BLANK ? 'italic' : undefined }}>{x.v}</span>
                <span className="muted sm">{x.n}</span>
              </label>
            ))}
            {!shown.length && <div className="muted sm" style={{ padding: 6 }}>No matching values</div>}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--line)', paddingTop: 6 }}>
            <button type="button" className="btn g xs" onClick={() => { onSel([]); onSort(0); }}>Clear</button>
            <button type="button" className="btn p xs" onClick={() => setOpen(false)}>Done</button>
          </div>
        </div>,
        // rendered outside the table (so table / filter-row styles do not reach it) but inside the CRM frame
        (btn.current && btn.current.closest('.crmx')) || document.body,
      )}
    </>
  );
};

// the filter row: cols = [key, label] per column (null = no filter for that column); lead / trail = empty cells before / after
export const FilterRow = ({ cf, cols, lead = 0, trail = 0, onChange }) => (
  <tr className="ocf">
    {Array.from({ length: lead }, (_, i) => <th key={`l${i}`} />)}
    {cols.map((c, i) => (
      <th key={c ? c[0] : `n${i}`}>
        {c && (
          <ColMenu label={c[1]} sel={cf.f[c[0]] || []}
            values={() => cfValuesFor(cf.src.current.rows, cf.src.current.get, cf.f, c[0])}
            onSel={(v) => { cf.set(c[0], v); if (onChange) onChange(); }}
            sortDir={cf.sort && cf.sort.k === c[0] ? cf.sort.d : 0}
            onSort={(d) => cf.setSort(c[0], d)} />
        )}
      </th>
    ))}
    {Array.from({ length: trail }, (_, i) => <th key={`t${i}`} />)}
  </tr>
);

// a single row shown when the column filters hide everything (so the filter cells stay on screen)
export const NoMatchRow = ({ span, onClear }) => (
  <tr><td colSpan={span}><div className="empty">No rows match the column filters. <button type="button" className="btn g xs" onClick={onClear}>Clear filters</button></div></td></tr>
);
