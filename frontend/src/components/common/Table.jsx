// cols: strings or { t, r } (r = right aligned). Rows are <tr> elements.
export default function Table({ cols, children }) {
  return (
    <div className="overflow-x-auto scroll-thin">
      <table className="w-full text-[12.5px]">
        <thead><tr className="text-left text-[11px] text-muted border-b border-line">{cols.map((c, i) => { const o = typeof c === 'string' ? { t: c } : c; return <th key={i} className={`px-3.5 py-2 font-semibold whitespace-nowrap ${o.r ? 'text-right' : ''}`}>{o.t}</th>; })}</tr></thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}
export function Td({ className = '', children }) { return <td className={`px-3.5 py-2 align-middle ${className}`}>{children}</td>; }
export function EmptyRow({ children }) { return <div className="p-10 text-center text-muted text-[12.5px]">{children}</div>; }
