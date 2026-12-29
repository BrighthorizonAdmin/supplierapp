import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';

// kind: p (primary), s (secondary), g (ghost); extra classes can follow, e.g. "s !h-7"
export default function Button({ kind = 's', icon, children, type = 'button', ...rest }) {
  return <button type={type} className={`btn btn-${kind}`} {...rest}>{icon && <Icon name={icon} />}{children}</button>;
}
export function IconButton({ icon, label, ...rest }) {
  return <button type="button" className="icon-btn" aria-label={label} title={label} {...rest}><Icon name={icon} /></button>;
}
// "Details >" style link
export function MoreLink({ to, children }) {
  return <Link to={'/' + to} className="more-link text-[12px] font-medium text-acc hover:underline inline-flex items-center gap-0.5">{children}<Icon name="chevron-right" className="w-3 h-3" /></Link>;
}
