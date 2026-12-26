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
import Modal from '../common/Modal.jsx';
import Field from '../common/Field.jsx';
import { attendanceApi } from '../../api/services.js';
import { submit } from '../../utils/act.js';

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
// HRM-008 / HR-045: where a punch was made. The saved device coordinates open in Google Maps (no API key: on a phone the
// Google Maps app opens the link when it is installed, otherwise the browser does). A device error or missing / invalid
// coordinates show "Location unavailable" instead of a link.
export const validCoords = l => !!l && Number.isFinite(l.lat) && Number.isFinite(l.lng) && l.lat >= -90 && l.lat <= 90 && l.lng >= -180 && l.lng <= 180 && !(l.lat === 0 && l.lng === 0);
export const mapsUrl = l => `https://www.google.com/maps?q=${l.lat},${l.lng}`;
export function PunchPlace({ l, label }) {
  if (!l) return null;
  if (l.error || !validCoords(l)) return <span title={`${label}: location unavailable${l.error ? ` (${l.error})` : ''}`} data-punch-place={label}><Pill tone="neu">{label}: location unavailable</Pill></span>;
  const t = `${l.lat.toFixed(5)}, ${l.lng.toFixed(5)}${l.accuracy != null ? ` (±${l.accuracy} m)` : ''}`;
  return <a href={mapsUrl(l)} target="_blank" rel="noopener noreferrer" className="t-info inline-flex items-center gap-1 rounded-[6px] px-1.5 h-[19px] text-[11px] font-semibold whitespace-nowrap hover:underline" title={`${label} at ${t}`} data-punch-place={label}><Icon name="map-pin" className="w-3 h-3" />{label}</a>;
}

// Office / Field / Offsite (decided 26 Dec 2026): 'At office', 'Outside office – … from office' (warning) or 'Field / Offsite'.
// Older days have no type and show nothing. HR and Admin can change the type, with a reason (logged).
const dist = m => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);
export const placeOf = a => (!a || !a.mode ? null : a.mode === 'Field' ? ['info', 'Field / Offsite'] : a.locIn && a.locIn.atOffice === true ? ['good', 'At office'] : a.locIn && a.locIn.atOffice === false ? ['warn', `Outside office – ${dist(a.locIn.distance)} from office`] : ['neu', 'Office']);
export function ModeBadge({ a }) {
  const p = placeOf(a); if (!p) return null;
  const can = a.empId && canEditAttFor(a.name);
  const pill = <Pill tone={p[0]} icon={a.mode === 'Field' ? 'briefcase' : p[0] === 'warn' ? 'triangle-alert' : 'building-2'}>{p[1]}</Pill>;
  return <span data-att-mode={a.mode} title={a.mode === 'Office' && a.locIn && a.locIn.atOffice == null ? 'The office has no location set in Settings › Offices' : undefined} className="inline-flex items-center">{can ? <button type="button" className="rounded-full hover:ring-1 hover:ring-[var(--hair)]" aria-label="Change attendance type" title="Change attendance type" onClick={() => openModal(<AttModeModal a={a} />)}>{pill}</button> : pill}</span>;
}
function AttModeModal({ a }) {
  const to = a.mode === 'Field' ? 'Office' : 'Field';
  return <Modal title={`Attendance type · ${a.name}`} sub={`${fmtD(a.date)}: chosen at check-in as ${a.mode === 'Field' ? 'Field / Offsite' : 'Office'}. The change, who made it and why are kept.`} submit={`Change to ${to === 'Field' ? 'Field / Offsite' : 'Office'}`} onSubmit={d => submit(() => attendanceApi.setMode(a.empId, a.date, to, d.reason), { reload: ['attendance'] })}>
    <Field name="reason" label="Why does it change?" req ph="e.g. Was at the client's site, confirmed by the manager" />
  </Modal>;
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
      <Td><div className="flex items-center gap-1">{f.late ? <Pill tone="warn">Late {f.late}m</Pill> : null}{f.early ? <Pill tone="bad">Early {f.early}m</Pill> : null}{f.overBreak ? <Pill tone="warn">Over break {f.overBreak}m</Pill> : null}{!f.late && !f.early ? <Pill tone="good">On time</Pill> : null}{a.edited ? <Pill tone="neu">Edited</Pill> : null}<ModeBadge a={a} /><PunchPlace l={a.locIn} label="In" /><PunchPlace l={a.locOut} label="Out" /><AttEditButton name={a.name} date={a.date} /></div></Td>
    </tr>
  );
}
