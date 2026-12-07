// Buvvas CRM — column filters for list pages: a "Filter" box under each column header (lead, email, city,
// salesperson …). Typing keeps the rows whose column contains the text (any case). The funnel button in the
// toolbar shows / hides the filter row; the choice is remembered per page.
import { useState } from 'react';
import { I } from './kit';

const KEY = 'crm-colfilter';

export const useColFilter = (page) => {
  const [on, setOnS] = useState(() => { try { return localStorage.getItem(`${KEY}:${page}`) !== '0'; } catch (e) { return true; } });
  const [f, setF] = useState({});
  const setOn = (v) => { try { localStorage.setItem(`${KEY}:${page}`, v ? '1' : '0'); } catch (e) { /* private mode */ } setOnS(v); if (!v) setF({}); };
  const used = Object.entries(f).filter(([, v]) => String(v || '').trim());
  // get(row, key) returns the text shown in that column
  const apply = (rows, get) => (used.length
    ? rows.filter((r) => used.every(([k, v]) => String(get(r, k) ?? '').toLowerCase().includes(String(v).trim().toLowerCase())))
    : rows);
  return { on, setOn, f, set: (k, v) => setF((x) => ({ ...x, [k]: v })), clear: () => setF({}), active: used.length > 0, count: used.length, apply };
};

// funnel button for the list toolbar
export const FilterToggle = ({ on, count = 0, onClick }) => (
  <button type="button" className="oib" onClick={onClick} title={on ? 'Hide column filters' : 'Filter by any column'} aria-label={on ? 'Hide column filters' : 'Show column filters'} aria-pressed={on}
    style={{ width: 'auto', padding: '0 8px', gap: 4, display: 'inline-flex', alignItems: 'center', color: on ? 'var(--acc)' : undefined, background: on ? 'var(--acc-soft, rgba(27,91,208,.08))' : undefined, borderRadius: 6 }}>
    <I n="filter" /><span className="sm" style={{ fontWeight: 600 }}>Filter{count ? ` · ${count}` : ''}</span>
  </button>
);

// the filter row: cols = [key, label] per column (null = no filter box for that column); lead / trail = empty cells before / after
export const FilterRow = ({ cf, cols, lead = 0, trail = 0, onChange }) => (
  <tr className="ocf">
    {Array.from({ length: lead }, (_, i) => <th key={`l${i}`} />)}
    {cols.map((c, i) => (
      <th key={c ? c[0] : `n${i}`}>
        {c && <input value={cf.f[c[0]] || ''} placeholder="Filter" aria-label={`Filter ${c[1]}`} onClick={(e) => e.stopPropagation()} onChange={(e) => { cf.set(c[0], e.target.value); if (onChange) onChange(); }} />}
      </th>
    ))}
    {Array.from({ length: trail }, (_, i) => <th key={`t${i}`} />)}
  </tr>
);

// a single row shown when the column filters hide everything (so the filter boxes stay on screen)
export const NoMatchRow = ({ span, onClear }) => (
  <tr><td colSpan={span}><div className="empty">No rows match the column filters. <button type="button" className="btn g xs" onClick={onClear}>Clear filters</button></div></td></tr>
);
