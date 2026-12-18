import Icon from './Icon.jsx';
import { getDB } from '../../store/store.js';
import { AVC } from '../../data/constants.js';
import { initials } from '../../utils/format.js';

// Round avatar: photo if the employee has one, otherwise coloured initials.
export default function Avatar({ name, className = 'w-7 h-7 text-[10.5px]' }) {
  if (!name || name === 'Unassigned' || name === '—') return <span className={`${className} shrink-0 rounded-full grid place-items-center border border-dashed border-line text-muted`}><Icon name="user" className="w-3 h-3" /></span>;
  const ph = (getDB().emp.find(e => e.name === name) || {}).photo;
  if (ph) return <img src={ph} alt="" title={name} className={`${className} shrink-0 rounded-full object-cover`} />;
  const c = AVC[[...name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % AVC.length];
  return <span className={`${className} shrink-0 rounded-full grid place-items-center font-semibold tracking-tight`} style={{ background: `rgb(var(--${c}) / .15)`, color: `rgb(var(--${c}))` }} title={name}>{initials(name)}</span>;
}

export function PersonCell({ name }) {
  return <div className="flex items-center gap-2 whitespace-nowrap"><Avatar name={name} className="w-6 h-6 text-[9px]" />{name}</div>;
}
