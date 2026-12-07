import Icon from './Icon.jsx';

export default function SearchBox({ placeholder, id, value, onChange }) {
  return (
    <label className="relative block"><span className="sr-only">{placeholder}</span><span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"><Icon name="search" className="w-3.5 h-3.5" /></span>
      <input id={id} data-filter="" className="field !h-7 pl-8 w-60 max-w-full text-[12.5px]" placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)} /></label>
  );
}
// true when every word of the query appears in the text (the original matched the row's text)
export const matches = (q, ...parts) => !q.trim() || parts.join(' ').toLowerCase().includes(q.trim().toLowerCase());
