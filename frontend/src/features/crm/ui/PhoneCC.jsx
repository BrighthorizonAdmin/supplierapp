// Buvvas CRM — phone box with a country code in front (+91 India by default).
// Saved as one text, e.g. "+91 98480 12345". Numbers saved earlier without a code show under +91.
import { useEffect, useState } from 'react';

export const CC = [['91', 'India'], ['1', 'USA / Canada'], ['44', 'UK'], ['971', 'UAE'], ['966', 'Saudi Arabia'], ['974', 'Qatar'], ['968', 'Oman'],
  ['973', 'Bahrain'], ['965', 'Kuwait'], ['65', 'Singapore'], ['60', 'Malaysia'], ['61', 'Australia'], ['64', 'New Zealand'], ['977', 'Nepal'],
  ['880', 'Bangladesh'], ['94', 'Sri Lanka'], ['975', 'Bhutan'], ['49', 'Germany'], ['33', 'France'], ['39', 'Italy'], ['31', 'Netherlands'],
  ['27', 'South Africa'], ['254', 'Kenya'], ['234', 'Nigeria'], ['86', 'China'], ['81', 'Japan'], ['82', 'South Korea']];
const BY_LEN = [...CC].sort((a, b) => b[0].length - a[0].length);
export const splitCC = (v) => {
  const s = String(v || '').trim();
  if (s.startsWith('+')) { const d = s.slice(1); const hit = BY_LEN.find(([c]) => d.startsWith(c)); if (hit) return [hit[0], d.slice(hit[0].length).replace(/^[\s-]+/, '')]; }
  return ['91', s];
};
export const joinCC = (cc, num) => { const n = String(num || '').replace(/[^\d\s\-()]/g, '').trim(); return n ? `+${cc} ${n}` : ''; };

// live: onChange(full) on every key (dialogs). onSave(full) only when leaving the box or changing the code (lead screen).
const PhoneCC = ({ id, value, onChange, onSave, cls = 'oin', disabled, style, bad, ph = 'Mobile number' }) => {
  const [cc0, n0] = splitCC(value);
  const [cc, setCc] = useState(cc0); const [num, setNum] = useState(n0);
  useEffect(() => { const [a, b] = splitCC(value); setCc(a); setNum(b); }, [value]);
  const out = (c, n) => joinCC(c, n);
  const fire = (c, n) => { const v = out(c, n); if (onChange) onChange(v); return v; };
  const commit = (c, n) => { if (c === cc0 && n === n0) return; const v = out(c, n); if (onSave && v !== String(value || '').trim() && !(v === '' && !value)) onSave(v); };
  return (
    <span className="row" style={{ gap: 4, width: '100%', ...style }}>
      <span className={cls} style={{ position: 'relative', width: 66, flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, paddingRight: 4, opacity: disabled ? 0.6 : 1 }} title={(CC.find(([c]) => c === cc) || [])[1]}>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>+{cc}</span><span aria-hidden style={{ fontSize: 9, opacity: 0.6 }}>▼</span>
        <select id={id ? `${id}-cc` : undefined} aria-label="Country code" disabled={disabled} value={cc}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: disabled ? 'default' : 'pointer' }}
          onChange={(e) => { const c = e.target.value; setCc(c); fire(c, num); commit(c, num); }}>
          {CC.map(([c, nm]) => <option key={c} value={c}>+{c}  {nm}</option>)}
        </select>
      </span>
      <input className={cls} id={id} type="tel" inputMode="tel" disabled={disabled} placeholder={ph} value={num} aria-invalid={bad || undefined}
        style={{ flex: 1, minWidth: 0, ...(bad ? { boxShadow: 'inset 0 0 0 1.5px var(--bad)' } : {}) }}
        onChange={(e) => { const raw = e.target.value; if (raw.trim().startsWith('+')) { const [a, b] = splitCC(raw); setCc(a); setNum(b); fire(a, b); return; } const n = raw.replace(/[^\d\s\-()]/g, ''); setNum(n); fire(cc, n); }}
        onBlur={() => commit(cc, num)} />
    </span>
  );
};
export default PhoneCC;
