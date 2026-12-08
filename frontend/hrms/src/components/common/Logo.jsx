import Icon from './Icon.jsx';
import { PAL } from '../../data/constants.js';

// Buvvas One logo, like logo() in the original; light = for the dark login panel
export default function Logo({ light }) {
  return <div className="flex items-center gap-2.5"><span className="tile tile-solid w-8 h-8 !rounded-[9px]" style={{ '--c': PAL.blue, background: 'linear-gradient(145deg,#2f74de,#4f4cc4)' }}><Icon name="printer" className="w-4 h-4" /></span><div className="leading-tight"><div className={`font-display font-bold text-[14px] ${light ? 'text-white' : ''}`}>Buvvas One</div><div className={`text-[10.5px] ${light ? 'text-white/60' : 'text-muted'}`}>Printers &amp; POS suite</div></div></div>;
}
