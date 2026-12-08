import Icon from './Icon.jsx';
import { PAL } from '../../data/constants.js';

// Small coloured square with an icon.
export default function Tile({ icon, color = 'blue', size = 'w-7 h-7', iconClass = 'w-3.5 h-3.5' }) {
  return <span className={`tile ${size}`} style={{ '--c': PAL[color] || color }}><Icon name={icon} className={iconClass} /></span>;
}
