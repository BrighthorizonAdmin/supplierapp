import { useId } from 'react';
import Tile from './Tile.jsx';
import Icon from './Icon.jsx';
import { PAL } from '../../data/constants.js';

export const KPI_C = ['blue', 'green', 'orange', 'pink', 'indigo', 'teal'];

// small area chart used in KPI tiles
export function Spark({ vals, c }) {
  const id = 'g' + useId().replace(/:/g, '');
  const w = 120, h = 36, max = Math.max(...vals), min = Math.min(...vals);
  const p = vals.map((v, i) => [i * (w / (vals.length - 1)), h - 4 - ((v - min) / (max - min || 1)) * (h - 10)]);
  const d = p.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' ');
  const l = p[p.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-24 h-9" style={{ color: `rgb(${c})` }} aria-hidden="true">
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity=".28" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
      <path d={`${d} L${w} ${h} L0 ${h}Z`} fill={`url(#${id})`} /><path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={l[0] - 2.5} cy={l[1]} r="3" fill="currentColor" stroke="rgb(var(--surface))" strokeWidth="1.5" />
    </svg>
  );
}

// KPI tile: label, value, change badge, optional sparkline. `n` picks the colour like the original's counter.
export default function Kpi({ n = 0, label, value, delta, good, icon, vals, note = 'vs last week' }) {
  const c = KPI_C[n % KPI_C.length];
  return (
    <div className="panel p-3.5 flex flex-col gap-2.5">
      <div className="flex items-center gap-2"><Tile icon={icon} color={c} size="w-6 h-6" /><span className="text-[12px] text-muted font-medium">{label}</span></div>
      <div className="flex items-end justify-between gap-2">
        <div><div className="font-display text-[24px] leading-none font-bold num">{value}</div>
          <div className="text-[11px] mt-1.5 flex items-center gap-1.5"><span className={`${good ? 't-good' : 't-bad'} inline-flex items-center gap-0.5 rounded-[5px] px-1 h-[17px] font-semibold`}><Icon name={good ? 'arrow-up-right' : 'arrow-down-right'} className="w-3 h-3" />{delta}</span><span className="text-muted">{note}</span></div></div>
        {vals ? <Spark vals={vals} c={PAL[c]} /> : null}
      </div>
    </div>
  );
}
