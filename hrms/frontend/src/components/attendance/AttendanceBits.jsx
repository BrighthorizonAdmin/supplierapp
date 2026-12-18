import Pill from '../common/Pill.jsx';
import Icon from '../common/Icon.jsx';
import { Td } from '../common/Table.jsx';
import { PersonCell } from '../common/Avatar.jsx';
import { IconButton } from '../common/Button.jsx';
import { PAL } from '../../data/constants.js';
import { dowOf, fmtD, fmt12, fmtHM } from '../../utils/format.js';
import { attFlags, canEditAttFor } from '../../utils/attendance.js';
import { openModal } from '../../utils/ui.js';
import { AttEditModal } from '../modals/AttendanceModals.jsx';

// Coloured "09:30–18:30" chip in the shift's colour
export function ShiftChip({ s }) {
  const c = PAL[s.color] || PAL.blue;
  return <span className="inline-flex items-center h-[22px] px-2 rounded-[6px] text-[11px] font-semibold whitespace-nowrap num" style={{ background: `rgb(${c} / .13)`, color: `rgb(${c})` }}>{`${s.start}–${s.end}`}</span>;
}

// pencil shown only to those who may change check-in and check-out times
export function AttEditButton({ name, date }) {
  return canEditAttFor(name) ? <IconButton icon="pencil" label="Edit check-in and check-out" onClick={() => openModal(<AttEditModal name={name} date={date} />)} /> : null;
}

// One attendance row: date, in, out, break, worked, late / early flags
// HRM-008 / HR-045: where a punch was made. Coordinates open a map in a new tab; a device error is shown as text.
export function PunchPlace({ l, label }) {
  if (!l) return null;
  if (l.error) return <span title={`${label}: location ${l.error}`} data-punch-place={label}><Pill tone="neu">{label}: no location</Pill></span>;
  const t = `${l.lat.toFixed(5)}, ${l.lng.toFixed(5)}${l.accuracy != null ? ` (±${l.accuracy} m)` : ''}`;
  return <a href={`https://www.openstreetmap.org/?mlat=${l.lat}&mlon=${l.lng}#map=17/${l.lat}/${l.lng}`} target="_blank" rel="noopener noreferrer" className="t-info inline-flex items-center gap-1 rounded-[6px] px-1.5 h-[19px] text-[11px] font-semibold whitespace-nowrap hover:underline" title={`${label} at ${t}`} data-punch-place={label}><Icon name="map-pin" className="w-3 h-3" />{label}</a>;
}

export function AttRow({ a, withName }) {
  const f = attFlags(a);
  return (
    <tr>
      {withName ? <Td><PersonCell name={a.name} /></Td> : null}
      <Td className="num whitespace-nowrap">{dowOf(a.date)} {fmtD(a.date)}</Td>
      <Td className="num whitespace-nowrap">{fmt12(a.in)}</Td>
      <Td className="num whitespace-nowrap">{fmt12(a.out)}</Td>
      <Td className="num text-muted whitespace-nowrap">{(a.brk || 0) + ' min'}</Td>
      <Td className="num font-medium whitespace-nowrap">{fmtHM(f.worked)}</Td>
      <Td><div className="flex items-center gap-1">{f.late ? <Pill tone="warn">Late {f.late}m</Pill> : null}{f.early ? <Pill tone="bad">Early {f.early}m</Pill> : null}{f.overBreak ? <Pill tone="warn">Over break {f.overBreak}m</Pill> : null}{!f.late && !f.early ? <Pill tone="good">On time</Pill> : null}{a.edited ? <Pill tone="neu">Edited</Pill> : null}<PunchPlace l={a.locIn} label="In" /><PunchPlace l={a.locOut} label="Out" /><AttEditButton name={a.name} date={a.date} /></div></Td>
    </tr>
  );
}
