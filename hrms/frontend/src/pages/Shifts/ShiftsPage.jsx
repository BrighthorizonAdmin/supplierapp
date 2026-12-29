import { useCallback, useEffect, useState } from 'react';
import { useStore, getUser } from '../../store/store.js';
import { isHR } from '../../utils/hr.js';
import { PAL, TODAY, MON, ST_TONE } from '../../data/constants.js';
import { addDays, dowOf, fmt12, fmtD } from '../../utils/format.js';
import { openModal, useUiKey, tapTip } from '../../utils/ui.js';
import { monthDays } from '../../utils/attendance.js';
import { shiftsApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { act } from '../../utils/act.js';
import { reload } from '../../store/sync.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Avatar, { PersonCell } from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import SearchBox, { matches } from '../../components/common/SearchBox.jsx';
import { ShiftChip } from '../../components/attendance/AttendanceBits.jsx';
import RejectModal from '../../components/modals/RejectModal.jsx';
import { ShiftModal, ShiftTeamModal, ShiftRequestModal, ShiftHistoryModal, ShiftMoveModal } from '../../components/modals/ScheduleModals.jsx';

// Monday of the week that contains iso
const monday = iso => { const d = new Date(iso + 'T00:00:00'); return addDays(iso, -((d.getDay() + 6) % 7)); };
const ym = iso => iso.slice(0, 7);
const addMonths = (m, n) => { const d = new Date(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const monName = m => `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
const weekTitle = (a, b) => a.slice(5, 7) === b.slice(5, 7) ? `${+a.slice(8)} – ${+b.slice(8)} ${MON[+b.slice(5, 7) - 1]}` : `${fmtD(a)} – ${fmtD(b)}`;

export default function ShiftsPage() {
  const { db, role } = useStore();
  const [range, setRange] = useUiKey('shift-range', 'Week');
  const [q, setQ] = useState('');
  const [wk, setWk] = useState(monday(TODAY));
  const [mo, setMo] = useState(ym(TODAY));
  const [ros, setRos] = useState({ loading: true, error: '', items: [] });
  const days = range === 'Week' ? Array.from({ length: 7 }, (_, i) => addDays(wk, i)) : monthDays(mo);
  const from = days[0], to = days[days.length - 1];
  const sh = id => db.shifts.find(s => s.id === id) || { id, name: id || '—', start: '', end: '', color: 'gray' };

  const load = useCallback(() => {
    setRos(r => ({ ...r, loading: true, error: '' }));
    shiftsApi.roster(from, to).then(d => setRos({ loading: false, error: '', items: d.items })).catch(err => setRos({ loading: false, error: errorText(err), items: [] }));
  }, [from, to]);
  useEffect(() => { load(); }, [load]);
  // the shift list (people per shift) and requests come from the store; reload the roster when they change
  const after = r => { if (r) load(); };
  // HR-068: choosing a shift opens the move form (from a date, optionally until a date)
  const move = (e, sid) => openModal(<ShiftMoveModal employee={e} shiftId={sid} onDone={after} />);
  const retire = s => window.confirm(`Retire the ${s.name} shift? It can no longer be assigned.`) && act(() => shiftsApi.update(s.id, { active: false }), { reload: ['schedule'] });
  const history = e => openModal(<ShiftHistoryModal id={e.employeeId} name={e.name} />);

  const rows = ros.items.filter(e => matches(q, e.name, e.department, sh(e.shiftId).name));
  const me = getUser().name, reqs = db.shiftReqs || [];
  const reqAct = (r, a) => a === 'reject'
    ? openModal(<RejectModal onReject={reason => shiftsApi.reject(r.id, reason).then(async x => { await reload('schedule'); load(); return x.message; })} />)
    : act(() => a === 'approve' ? shiftsApi.approve(r.id) : shiftsApi.cancel(r.id), { reload: ['schedule', 'core'] }).then(after);
  const nav = d => range === 'Week' ? setWk(addDays(wk, 7 * d)) : setMo(addMonths(mo, d));
  const isCur = range === 'Week' ? wk === monday(TODAY) : mo === ym(TODAY);
  const period = <span className="flex items-center gap-1"><IconButton icon="chevron-left" label={range === 'Week' ? 'Previous week' : 'Previous month'} onClick={() => nav(-1)} />{isCur ? null : <button type="button" className="btn btn-s !h-7" onClick={() => { setWk(monday(TODAY)); setMo(ym(TODAY)); }}>Today</button>}<IconButton icon="chevron-right" label={range === 'Week' ? 'Next week' : 'Next month'} onClick={() => nav(1)} /></span>;
  const body = ros.loading && !ros.items.length ? <EmptyRow>Loading roster…</EmptyRow> : ros.error ? <EmptyRow><span className="x-bad">{ros.error}</span> <button type="button" className="text-acc hover:underline ml-1" onClick={load}>Try again</button></EmptyRow> : null;

  return (
    <>
      <PageHead title="Shifts" sub="Shift timings decide late arrival and early departure.">
        <Seg uiKey="shift-range" options={['Week', 'Month']} value={range} onChange={setRange} />
        {isHR() ? <><Button icon="users" onClick={() => openModal(<ShiftTeamModal />)}>Assign to a team</Button><Button kind="p" icon="plus" onClick={() => openModal(<ShiftModal />)}>New shift</Button></> : <Button icon="repeat" onClick={() => openModal(<ShiftRequestModal onDone={load} />)}>Request shift change</Button>}
      </PageHead>
      <div className="grid sm:grid-cols-2 xl:grid-cols-5 gap-3 mb-3">
        {db.shifts.length ? db.shifts.map(s => { const n = s.people || 0; return (
          <div key={s.id} className="panel p-3.5"><div className="flex items-start justify-between gap-2"><span className="tile w-8 h-8" style={{ '--c': PAL[s.color] || PAL.blue }}><Icon name="calendar-clock" className="w-4 h-4" /></span>{isHR() ? <span className="flex"><IconButton icon="pencil" label={'Edit ' + s.name} onClick={() => openModal(<ShiftModal id={s.id} />)} />{n === 0 ? <IconButton icon="archive" label={'Retire ' + s.name} onClick={() => retire(s)} /> : null}</span> : null}</div>
            <div className="font-semibold text-[13px] mt-2">{s.name}</div><div className="text-[12px] num">{fmt12(s.start)} – {fmt12(s.end)}</div><div className="text-[11.5px] text-muted mt-1">{s.days} · grace {s.grace} min{s.breakMinutes ? ` · break ${s.breakMinutes} min` : ''} · {n} {n === 1 ? 'person' : 'people'}{isHR() ? '' : ' you can see'}</div></div>); })
          : <div className="panel p-3.5 text-[12.5px] text-muted sm:col-span-2 xl:col-span-5">No shifts loaded.</div>}
      </div>
      {range === 'Week' ? (
        <Card title={`Weekly roster · ${weekTitle(from, to)}`} sub={isHR() ? 'Change a person’s shift from the dropdown (from a date, optionally until a date); every change is written to the audit log' : 'Leave and holidays are shown over the shift'} action={period} flush>
          <div className="px-4 pb-3"><SearchBox placeholder="Search people" id="shiftSearch" value={q} onChange={setQ} /></div>
          {body || (rows.length ? <Table cols={['Employee', 'Shift', ...days.map(iso => ({ t: <div className={`text-center ${iso === TODAY ? 'text-acc' : ''}`}>{dowOf(iso)} {+iso.slice(8)}</div> })), '']}>
            {rows.map(e => { const cur = sh(e.shiftId); return (
              <tr key={e.employeeId}>
                <Td><div className="flex items-center gap-2 whitespace-nowrap"><Avatar name={e.name} className="w-6 h-6 text-[9px]" /><div><div className="font-semibold">{e.name}</div><div className="text-[11px] text-muted">{e.department}</div></div></div></Td>
                <Td className="whitespace-nowrap">{isHR() ? <><label className="sr-only" htmlFor={`sh-${e.employeeId}`}>Shift for {e.name}</label><select id={`sh-${e.employeeId}`} className="field !h-7 !w-40 text-[12px]" value={cur.id} onChange={ev => move(e, ev.target.value)}>{db.shifts.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></> : cur.name}</Td>
                {e.days.map(d => <Td key={d.date} className={`text-center ${d.date === TODAY ? 'bg-acc/[.06]' : ''}`}>{d.kind === 'hol' ? <span title={d.label}><Pill tone="vio">Holiday</Pill></span> : d.kind === 'off' ? <span className="text-[11px] text-muted">Off</span> : d.kind === 'leave' ? <span title={d.label}><Pill tone="warn">{d.pending ? 'Leave?' : 'Leave'}</Pill></span> : <ShiftChip s={sh(d.shiftId)} />}</Td>)}
                <Td><IconButton icon="history" label={`Shift history of ${e.name}`} onClick={() => history(e)} /></Td>
              </tr>); })}
          </Table> : <EmptyRow>{q ? 'Nobody matches the search.' : 'Nobody to show.'}</EmptyRow>)}
        </Card>
      ) : (
        <Card title={`Monthly roster · ${monName(mo)}`} sub="Hover over a day (tap on a phone) to see the shift, leave or holiday" action={period} flush>
          {body || <div className="overflow-x-auto scroll-thin px-4 pb-2"><table className="text-[11.5px]">
            <thead><tr><th className="sticky left-0 bg-surface text-left pr-4 pb-2 font-semibold text-muted min-w-[150px]">Employee</th>{days.map(iso => <th key={iso} className={`pb-2 font-semibold ${iso === TODAY ? 'text-acc' : 'text-muted'}`}><div className="text-[10px]">{dowOf(iso)[0]}</div><div className="num">{+iso.slice(8)}</div></th>)}</tr></thead>
            <tbody>{rows.map(e => <tr key={e.employeeId}><td className="sticky left-0 bg-surface pr-4 py-0.5"><div className="flex items-center gap-2"><Avatar name={e.name} className="w-6 h-6 text-[9px]" /><span className="font-semibold whitespace-nowrap">{e.name}</span></div></td>
              {e.days.map(d => { const s = sh(d.shiftId); const [bg, txt, title] = d.kind === 'hol' ? ['rgb(var(--vio) / .16)', 'H', d.label] : d.kind === 'off' ? ['rgb(var(--ink) / .04)', '', d.label] : d.kind === 'leave' ? ['rgb(var(--warn) / .2)', 'L', d.label] : [`rgb(${PAL[s.color] || PAL.blue} / .2)`, s.name[0], `${s.name} ${s.start}–${s.end}`]; return <td key={d.date} className="p-[2px]"><span className={`w-6 h-6 rounded-[5px] grid place-items-center text-[9.5px] font-bold ${d.date === TODAY ? 'ring-2 ring-acc' : ''}`} style={{ background: bg }} title={title} onClick={tapTip(title && `${e.name}, ${fmtD(d.date)}: ${title}`)}>{txt}</span></td>; })}</tr>)}</tbody>
          </table></div>}
          <div className="flex flex-wrap gap-3 px-4 pb-4 pt-1 text-[11.5px] text-muted">
            {db.shifts.map(s => <span key={s.id} className="flex items-center gap-1.5"><span className="w-5 h-5 rounded grid place-items-center text-[9.5px] font-bold" style={{ background: `rgb(${PAL[s.color] || PAL.blue} / .2)` }}>{s.name[0]}</span>{s.name}</span>)}
            <span className="flex items-center gap-1.5"><span className="w-5 h-5 rounded grid place-items-center text-[9.5px] font-bold" style={{ background: 'rgb(var(--warn) / .2)' }}>L</span>Leave</span>
            <span className="flex items-center gap-1.5"><span className="w-5 h-5 rounded grid place-items-center text-[9.5px] font-bold" style={{ background: 'rgb(var(--vio) / .16)' }}>H</span>Holiday</span>
          </div>
        </Card>
      )}
      <div className="mt-3">
        <Card title="Shift change requests" sub={isHR() ? 'Approving moves the person to the new shift from the requested date' : 'Requests you raised or that are about you' + (role === 'manager' ? ' and your team' : '')} flush>
          {reqs.length ? <Table cols={['Request', 'Employee', 'Change', 'From', 'Reason', 'Status', '']}>
            {reqs.map(r => <tr key={r.id}>
              <Td><span className="font-mono !text-ink font-semibold">{r.id}</span></Td><Td><PersonCell name={r.name} /></Td>
              <Td className="whitespace-nowrap">{r.fromShift || '—'} <Icon name="arrow-right" className="w-3 h-3 inline" /> <b className="font-semibold">{r.toShift}</b></Td>
              <Td className="num whitespace-nowrap">{fmtD(r.from)}</Td><Td><span className="text-muted">{r.reason}</span>{r.comment ? <div className="text-[11px] text-muted mt-0.5">{r.decidedBy}: {r.comment}</div> : null}</Td>
              <Td><Pill tone={ST_TONE[r.status] || 'neu'}>{r.status}</Pill></Td>
              <Td>{r.status === 'Pending' ? <div className="flex gap-1.5">
                {isHR() && r.name !== me ? <><Button kind="s !h-7" icon="check" onClick={() => reqAct(r, 'approve')}>Approve</Button><IconButton icon="x" label="Reject" onClick={() => reqAct(r, 'reject')} /></> : null}
                {r.requestedBy === me || r.name === me ? <button type="button" className="btn btn-s !h-7" onClick={() => reqAct(r, 'cancel')}>Cancel</button> : null}
              </div> : null}</Td>
            </tr>)}
          </Table> : <EmptyRow>No shift change requests.</EmptyRow>}
        </Card>
      </div>
    </>
  );
}
