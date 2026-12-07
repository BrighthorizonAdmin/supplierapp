import Icon from './Icon.jsx';
export function SecLabel({ children }) { return <div className="text-[11px] font-semibold uppercase tracking-[.06em] text-muted mb-1">{children}</div>; }
export function KvRow({ label, children }) { return <div className="flex justify-between gap-4 py-2 text-[12.5px]"><span className="text-muted">{label}</span><span className="font-medium text-right">{children || '—'}</span></div>; }
export function Progress({ pct, className = 'bg-acc' }) { return <div className="h-[5px] rounded-full bg-ink/[.08] overflow-hidden"><div className={`h-full rounded-full ${className}`} style={{ width: `${Math.min(pct, 100)}%` }} /></div>; }
export function RejNote({ reason }) { return reason ? <div className="text-[11px] x-bad mt-0.5">Rejected: {reason}</div> : null; }
// row of small number tiles, like statRow() in the original. items: [label, value, note, tone]
export function StatRow({ items }) {
  return <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">{items.map(([a, b, c, tone]) => <div key={a} className="panel p-3.5"><div className="text-[12px] text-muted font-medium">{a}</div><div className={`font-display text-[21px] font-semibold mt-1 num ${tone ? 'x-' + tone : ''}`}>{b}</div>{c ? <div className="text-[11.5px] text-muted mt-1">{c}</div> : null}</div>)}</div>;
}
// interview / review rating as five stars with its label, like stars() in the original
export const RATING = ['', 'Needs improvement', 'Partly meets', 'Meets expectations', 'Exceeds expectations', 'Outstanding'];
export const ratingOpts = [5, 4, 3, 2, 1].map(n => [n, `${n} · ${RATING[n]}`]);
export function Stars({ n }) {
  if (!n) return <span className="text-muted">—</span>;
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span className="flex">{[1, 2, 3, 4, 5].map(i => <Icon key={i} name="star" className={`w-3.5 h-3.5 ${i <= n ? 'text-amber-500 fill-amber-400' : 'text-muted/40'}`} />)}</span><span className="text-[11.5px] text-muted">{RATING[n]}</span></span>;
}
