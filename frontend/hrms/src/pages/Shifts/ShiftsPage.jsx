import { useState } from 'react';
import { useStore, update, audit } from '../../store/store.js';
import { inScope, isHR, onLeave, shiftOf } from '../../utils/hr.js';
import { PAL, TODAY } from '../../data/constants.js';
import { dowOf, fmt12 } from '../../utils/format.js';
import { openModal, toast, useUiKey } from '../../utils/ui.js';
import { NOV, WEEK, holidayOn } from '../../utils/attendance.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Avatar from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import SearchBox, { matches } from '../../components/common/SearchBox.jsx';
import { ShiftChip } from '../../components/attendance/AttendanceBits.jsx';
import { ShiftModal, ShiftTeamModal } from '../../components/modals/ScheduleModals.jsx';
import { TicketModal } from '../../components/modals/HelpdeskModals.jsx';

// holiday, weekly off, leave or the person's shift on a day
const status = (e, iso) => { const hol = holidayOn(iso), lv = onLeave(e.name, iso); return hol ? ['hol', hol.name] : dowOf(iso) === 'Sun' ? ['off', 'Weekly off'] : lv ? ['leave', lv.type + (lv.status === 'Pending' ? ' (pending)' : '')] : ['shift', '']; };

export default function ShiftsPage() {
  const { db } = useStore();
  const [range, setRange] = useUiKey('shift-range', 'Week');
  const [q, setQ] = useState('');
  const emps = db.emp.filter(e => e.st !== 'Resigned' && inScope(e.name));
  const move = (e, sid) => { const s = db.shifts.find(z => z.id === sid); update(d => { d.emp.find(z => z.id === e.id).shift = sid; audit(d, 'Shifts', `Moved ${e.name} to ${s.name} shift`, e.id); }); toast(`${e.name} moved to ${s.name}`); };

  return (
    <>
      <PageHead title="Shifts" sub="Shift timings decide late arrival and early departure.">
        <Seg uiKey="shift-range" options={['Week', 'Month']} value={range} onChange={setRange} />
        {isHR() ? <><Button icon="users" onClick={() => openModal(<ShiftTeamModal />)}>Assign to a team</Button><Button kind="p" icon="plus" onClick={() => openModal(<ShiftModal />)}>New shift</Button></> : <Button icon="repeat" onClick={() => openModal(<TicketModal cat="HR assistance" subj="Shift change request" />)}>Request shift change</Button>}
      </PageHead>
      <div className="grid sm:grid-cols-2 xl:grid-cols-5 gap-3 mb-3">
        {db.shifts.map(s => { const n = db.emp.filter(e => e.st !== 'Resigned' && shiftOf(e).id === s.id).length; return (
          <div key={s.id} className="panel p-3.5"><div className="flex items-start justify-between gap-2"><span className="tile w-8 h-8" style={{ '--c': PAL[s.color] || PAL.blue }}><Icon name="calendar-clock" className="w-4 h-4" /></span>{isHR() ? <IconButton icon="pencil" label={'Edit ' + s.name} onClick={() => openModal(<ShiftModal id={s.id} />)} /> : null}</div>
            <div className="font-semibold text-[13px] mt-2">{s.name}</div><div className="text-[12px] num">{fmt12(s.start)} – {fmt12(s.end)}</div><div className="text-[11.5px] text-muted mt-1">{s.days} · grace {s.grace} min · {n} {n === 1 ? 'person' : 'people'}</div></div>); })}
      </div>
      {range === 'Week' ? (
        <Card title="Weekly roster · 16 – 22 November" sub={isHR() ? 'Change a person’s shift from the dropdown; every change is written to the audit log' : 'Leave and holidays are shown over the shift'} flush>
          <div className="px-4 pb-3"><SearchBox placeholder="Search people" id="shiftSearch" value={q} onChange={setQ} /></div>
          <Table cols={['Employee', 'Shift', ...WEEK.map(iso => ({ t: <div className={`text-center ${iso === TODAY ? 'text-acc' : ''}`}>{dowOf(iso)} {+iso.slice(8)}</div> }))]}>
            {emps.filter(e => matches(q, e.name, e.dep, shiftOf(e).name)).map(e => (
              <tr key={e.id}>
                <Td><div className="flex items-center gap-2 whitespace-nowrap"><Avatar name={e.name} className="w-6 h-6 text-[9px]" /><div><div className="font-semibold">{e.name}</div><div className="text-[11px] text-muted">{e.dep}</div></div></div></Td>
                <Td className="whitespace-nowrap">{isHR() ? <><label className="sr-only" htmlFor={`sh-${e.id}`}>Shift for {e.name}</label><select id={`sh-${e.id}`} className="field !h-7 !w-40 text-[12px]" value={shiftOf(e).id} onChange={ev => move(e, ev.target.value)}>{db.shifts.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></> : shiftOf(e).name}</Td>
                {WEEK.map(iso => { const [k, t] = status(e, iso); return <Td key={iso} className={`text-center ${iso === TODAY ? 'bg-acc/[.06]' : ''}`}>{k === 'hol' ? <Pill tone="vio">Holiday</Pill> : k === 'off' ? <span className="text-[11px] text-muted">Off</span> : k === 'leave' ? <Pill tone="warn">{t.includes('pending') ? 'Leave?' : 'Leave'}</Pill> : <ShiftChip s={shiftOf(e)} />}</Td>; })}
              </tr>))}
          </Table>
        </Card>
      ) : (
        <Card title="Monthly roster · November 2026" sub="Hover a day to see the shift, leave or holiday" flush>
          <div className="overflow-x-auto scroll-thin px-4 pb-2"><table className="text-[11.5px]">
            <thead><tr><th className="sticky left-0 bg-surface text-left pr-4 pb-2 font-semibold text-muted min-w-[150px]">Employee</th>{NOV.map(iso => <th key={iso} className={`pb-2 font-semibold ${iso === TODAY ? 'text-acc' : 'text-muted'}`}><div className="text-[10px]">{dowOf(iso)[0]}</div><div className="num">{+iso.slice(8)}</div></th>)}</tr></thead>
            <tbody>{emps.map(e => <tr key={e.id}><td className="sticky left-0 bg-surface pr-4 py-0.5"><div className="flex items-center gap-2"><Avatar name={e.name} className="w-6 h-6 text-[9px]" /><span className="font-semibold whitespace-nowrap">{e.name}</span></div></td>
              {NOV.map(iso => { const [k, t] = status(e, iso), sh = shiftOf(e); const [bg, txt, title] = k === 'hol' ? ['rgb(var(--vio) / .16)', 'H', t] : k === 'off' ? ['rgb(var(--ink) / .04)', '', t] : k === 'leave' ? ['rgb(var(--warn) / .2)', 'L', t] : [`rgb(${PAL[sh.color] || PAL.blue} / .2)`, sh.name[0], `${sh.name} ${sh.start}–${sh.end}`]; return <td key={iso} className="p-[2px]"><span className={`w-6 h-6 rounded-[5px] grid place-items-center text-[9.5px] font-bold ${iso === TODAY ? 'ring-2 ring-acc' : ''}`} style={{ background: bg }} title={title}>{txt}</span></td>; })}</tr>)}</tbody>
          </table></div>
          <div className="flex flex-wrap gap-3 px-4 pb-4 pt-1 text-[11.5px] text-muted">
            {db.shifts.map(s => <span key={s.id} className="flex items-center gap-1.5"><span className="w-5 h-5 rounded grid place-items-center text-[9.5px] font-bold" style={{ background: `rgb(${PAL[s.color] || PAL.blue} / .2)` }}>{s.name[0]}</span>{s.name}</span>)}
            <span className="flex items-center gap-1.5"><span className="w-5 h-5 rounded grid place-items-center text-[9.5px] font-bold" style={{ background: 'rgb(var(--warn) / .2)' }}>L</span>Leave</span>
            <span className="flex items-center gap-1.5"><span className="w-5 h-5 rounded grid place-items-center text-[9.5px] font-bold" style={{ background: 'rgb(var(--vio) / .16)' }}>H</span>Holiday</span>
          </div>
        </Card>
      )}
    </>
  );
}
