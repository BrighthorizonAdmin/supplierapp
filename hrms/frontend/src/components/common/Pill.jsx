import Icon from './Icon.jsx';

export default function Pill({ tone = 'neu', icon, children }) {
  return <span className={`t-${tone} inline-flex items-center gap-1 rounded-[6px] px-1.5 h-[19px] text-[11px] font-semibold whitespace-nowrap`}>{icon && <Icon name={icon} className="w-3 h-3" />}{children}</span>;
}
export const statusTone = s => s === 'Active' ? 'good' : s === 'On leave' ? 'warn' : s === 'Exited' ? 'neu' : 'info';
// the server's "Exited" status is shown as "Resigned"
export function StatusPill({ status }) { return <Pill tone={statusTone(status)}>{status === 'Exited' ? 'Resigned' : status}</Pill>; }
