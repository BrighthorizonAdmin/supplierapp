import { useState } from 'react';
import { useStore } from '../../store/store.js';
import { loadAttendance } from '../../store/sync.js';
import { attendanceApi, managerApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { act, submit } from '../../utils/act.js';
import { empByName, inScope, isHR, onLeave, approvedLeaveOn, canApproveFor } from '../../utils/hr.js';
import { TODAY } from '../../data/constants.js';
import { daysBetween, dowOf, fmtD, fmtDY, fmtHM, fmtMY, fmt12 } from '../../utils/format.js';
import { openModal, toast, useUiKey } from '../../utils/ui.js';
import { OT_TONE, CORR_TONE, attFlags, attLocked, corrStep, holidayOn, monthDays, otDetected, exportAttendance } from '../../utils/attendance.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Avatar, { PersonCell } from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import SearchBox, { matches } from '../../components/common/SearchBox.jsx';
import { RejNote, SecLabel } from '../../components/common/misc.jsx';
import RejectModal from '../../components/modals/RejectModal.jsx';
import { CorrectionModal } from '../../components/modals/AttendanceModals.jsx';
import { AttRow, AttEditButton } from '../../components/attendance/AttendanceBits.jsx';

const CELL = { P: 't-good', LT: 't-good', HD: 't-warn', L: 't-warn', A: 't-bad', W: 't-info', H: 't-vio', O: 'bg-ink/[.04] text-muted', '': 'border border-dashed border-line' };
const CODE = { Present: 'P', Late: 'LT', 'Half day': 'HD', 'On leave': 'L', Absent: 'A', Holiday: 'H', 'Weekly off': 'O' };
const LABEL = { P: 'P', LT: 'P', HD: '½', L: 'L', A: 'A', H: 'H', W: 'W', O: '', '': '' };

// Team grid for the month from the attendance records the server returned (own record + reporting team, or everyone for HR)
function gridRows(people, days, db) {
  return people.map(p => {
    const cells = days.map(iso => { const r = db.attDays.find(a => a.name === p && a.date === iso); return r ? CODE[r.status] || 'P' : iso <= TODAY && dowOf(iso) === 'Sun' ? 'O' : approvedLeaveOn(p, iso) ? 'L' : ''; });
    return { p, cells, present: cells.filter(v => v === 'P' || v === 'LT' || v === 'W').length + cells.filter(v => v === 'HD').length / 2 };
  });
}

const RELOAD = ['corrections', 'attendance', 'dashboard'];
// Manager: POST /api/manager/attendance/corrections/:id/approve|reject. HR: POST /api/attendance/corrections/:id/apply|reject.
export function corrAct(c, s) {
  const step = corrStep(c);
  if (!step) { toast('This request is not waiting for you'); return; }
  if (s === 'Rejected') {
    openModal(<RejectModal onReject={reason => submit(() => (step === 'hr' ? attendanceApi.hrRejectCorrection(c.id, reason) : managerApi.rejectCorrection(c.id, reason)), { reload: RELOAD })} />);
    return;
  }
  return act(() => (step === 'hr' ? attendanceApi.applyCorrection(c.id) : managerApi.approveCorrection(c.id)), { reload: RELOAD });
}
function otAct(o, a) {
  if (a === 'reject') { openModal(<RejectModal onReject={reason => submit(() => attendanceApi.rejectOvertime(o.id, reason), { reload: ['attendance'] })} />); return; }
  if (attLocked(o.date)) { toast('That month is locked; approve it as an arrears adjustment'); return; }
  act(() => attendanceApi.approveOvertime(o.id), { reload: ['attendance'] });
}

export function CorrectionsCard() {
  const { db } = useStore();
  const { user } = useStore();
  const rows = db.corrections.filter(c => inScope(c.name));
  return (
    <div className="mt-3"><Card title="Correction requests" sub="The reporting manager approves, then HR applies the correction to the attendance record. Every step is written to the audit log." flush>
      {rows.length ? <Table cols={['Employee', 'Date', 'Issue', 'Corrected times', 'Reason', 'Status', '']}>
        {rows.map(c => <tr key={c.id}><Td><PersonCell name={c.name} /></Td><Td className="num whitespace-nowrap">{fmtD(c.date)}</Td><Td>{c.type}</Td>
          <Td className="num whitespace-nowrap">{c.in || c.out ? `${fmt12(c.in)} – ${fmt12(c.out)}` : <span className="text-muted">—</span>}</Td>
          <Td><span className="text-muted">{c.reason}</span>{c.mgrComment ? <div className="text-[11px] text-muted mt-0.5">Manager: {c.mgrComment}</div> : null}</Td><Td><Pill tone={CORR_TONE[c.status] || 'neu'}>{c.status}</Pill></Td>
          <Td>{c.status === 'Awaiting employee' && c.name === user.name ? <Button kind="s !h-7" icon="pencil" onClick={() => openModal(<CorrectionModal request={c} />)}>Respond</Button> : corrStep(c) ? <div className="flex gap-1.5"><Button kind="s !h-7" icon="check" onClick={() => corrAct(c, 'Approved')}>{corrStep(c) === 'hr' ? 'Apply' : 'Approve'}</Button><button type="button" className="icon-btn" aria-label="Reject" onClick={() => corrAct(c, 'Rejected')}><Icon name="x" /></button></div> : null}</Td></tr>)}
      </Table> : <EmptyRow>No correction requests.</EmptyRow>}
    </Card></div>
  );
}

export default function AttendancePage() {
  const { db, role, user } = useStore();
  const [f, setF] = useUiKey('att-f', 'All');
  const [q, setQ] = useState('');
  const [depF, setDepF] = useState('');
  const depOf = n => (empByName(n) || {}).dep;
  const inDep = a => !depF || depOf(a.name) === depF;
  const ym = db.attMonth, monthLabel = fmtMY(ym + '-01');
  const DAYS = monthDays(ym);
  const recs = db.attLog.filter(a => inScope(a.name) && inDep(a)).sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
  const all = db.attDays.filter(a => inScope(a.name) && inDep(a));
  const depOptions = [...new Set(db.attDays.filter(a => inScope(a.name)).map(a => depOf(a.name)).filter(Boolean))].sort();
  const gridPeople = [...new Set([...all.map(a => a.name), ...(role === 'employee' ? [user.name] : [])])].sort();
  const grid = gridRows(gridPeople, DAYS, db);
  const list = recs.filter(a => { const x = attFlags(a); return f === 'All' || (f === 'Late' ? x.late : x.early); }).filter(a => matches(q, a.name, a.date, dowOf(a.date), fmtD(a.date), fmt12(a.in), fmt12(a.out)));
  const people = [...new Set(recs.map(a => a.name))];
  const days = DAYS.filter(iso => iso <= TODAY && dowOf(iso) !== 'Sun' && !holidayOn(iso));
  const counted = all.filter(a => !['Weekly off', 'Holiday'].includes(a.status));
  const presentN = counted.filter(a => ['Present', 'Late'].includes(a.status)).length + counted.filter(a => a.status === 'Half day').length / 2;
  const raw = recs, rawPeople = [...new Set(all.map(a => a.name))];
  const exc = []; rawPeople.forEach(n => days.forEach(iso => { const r = all.find(a => a.name === n && a.date === iso); if ((!r || r.status === 'Absent') && !onLeave(n, iso)) exc.push([n, iso, db.corrections.find(c => c.name === n && c.date === iso)]); }));
  const detected = raw.filter(a => otDetected(a) && !db.ot.some(o => o.name === a.name && o.date === a.date));
  const ots = db.ot.filter(o => inScope(o.name)).sort((a, b) => (a.status !== 'Pending') - (b.status !== 'Pending') || b.date.localeCompare(a.date));
  const deps = [...new Set(raw.map(a => (empByName(a.name) || {}).dep))];
  const L = db.settings.attLock;
  const exportIt = () => { exportAttendance(); toast('Downloaded attendance-report.csv'); };
  const go = n => { const d = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1), next = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; if (next > TODAY.slice(0, 7)) { toast('No attendance for future months yet'); return; } loadAttendance(next).catch(err => toast(errorText(err))); };
  const otRec = a => act(() => attendanceApi.addOvertime({ employeeId: (empByName(a.name) || {}).id, date: a.date, hours: otDetected(a), reason: `Checked out at ${fmt12(a.out)}` }), { reload: ['attendance'] });
  // POST /api/manager/attendance/regularise (reporting managers only): the employee is asked to submit a correction
  const nudge = (n, iso) => {
    const e = empByName(n);
    if (role !== 'manager' || !e) { toast('Only the reporting manager can ask someone to regularise a day'); return; }
    act(() => managerApi.regularise(e.id, iso, `No attendance recorded for ${fmtD(iso)}. Please submit a correction.`), { reload: ['corrections'] });
  };
  const setLock = el => { const v = el.value; if (!v || v === L) return; if (window.confirm(`Lock attendance for ${fmtMY(v.slice(0, 7))} and every month before it? The date can only be moved forward later, never back.`)) act(() => attendanceApi.setLock(v), { reload: ['attendance'] }); else el.value = L || ''; };

  return (
    <>
      <PageHead title={`Attendance · ${monthLabel}`} sub="Attendance records from the server, measured against each person’s shift">
        <div className="flex items-center gap-1"><button type="button" className="icon-btn" aria-label="Previous month" onClick={() => go(-1)}><Icon name="chevron-left" /></button><span className="px-2 text-[12.5px] font-semibold">{monthLabel}</span><button type="button" className="icon-btn" aria-label="Next month" onClick={() => go(1)}><Icon name="chevron-right" /></button></div>
        <select aria-label="Department" className="h-7 px-2.5 rounded-[7px] text-[12px] font-medium btn-s" value={depF} onChange={e => setDepF(e.target.value)}><option value="">All departments</option>{depOptions.map(d => <option key={d} value={d}>{d}</option>)}</select>
        <Button icon="pencil" onClick={() => openModal(<CorrectionModal />)}>Request correction</Button>
        <Button icon="download" onClick={exportIt}>Export</Button>
      </PageHead>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
        {[['Working days so far', String(days.length)], ['Average attendance', counted.length ? `${(presentN / counted.length * 100).toFixed(1)}%` : '—'], ['Late check-ins', String(all.filter(a => a.status === 'Late').length)], ['Attendance fixes pending', String(db.corrections.filter(c => ['Pending', 'Manager approved', 'Awaiting employee'].includes(c.status) && inScope(c.name)).length)]].map(([a, b]) => <div key={a} className="panel p-4"><div className="text-[12px] text-muted font-semibold">{a}</div><div className="font-display text-[21px] font-semibold mt-1 num">{b}</div></div>)}
      </div>
      <Card title="Team grid" sub="Hover a cell to see check-in and check-out times">
        <div className="overflow-x-auto scroll-thin"><table className="text-[11.5px]">
          <thead><tr><th className="sticky left-0 bg-surface text-left pr-4 pb-2 font-semibold text-muted min-w-[150px]">Employee</th>{DAYS.map(iso => <th key={iso} className={`pb-2 font-semibold ${iso === TODAY ? 'text-acc' : 'text-muted'}`}><div className="text-[10px]">{dowOf(iso)[0]}</div><div className="num">{+iso.slice(8)}</div></th>)}<th className="pl-3 pb-2 text-muted font-semibold">Present</th></tr></thead>
          <tbody>{grid.length ? null : <tr><td colSpan={DAYS.length + 2} className="py-6 text-center text-muted">No attendance recorded for {monthLabel}.</td></tr>}{grid.map(({ p, cells, present }) => <tr key={p}><td className="sticky left-0 bg-surface pr-4 py-0.5"><div className="flex items-center gap-2"><Avatar name={p} className="w-6 h-6 text-[9px]" /><span className="font-semibold whitespace-nowrap">{p}</span></div></td>
            {cells.map((v, i) => { const r = db.attDays.find(a => a.name === p && a.date === DAYS[i]); return <td key={i} className="p-0.5"><span title={r ? `${r.status}${r.in ? ` · in ${fmt12(r.in)}` : ''}${r.out ? ` · out ${fmt12(r.out)}` : ''}` : undefined} className={`w-7 h-7 rounded-md grid place-items-center text-[10.5px] font-bold ${CELL[v] || ''} ${DAYS[i] === TODAY ? 'ring-2 ring-acc' : ''}`}>{LABEL[v]}</span></td>; })}
            <td className="pl-3 font-semibold num">{present}</td></tr>)}</tbody>
        </table></div>
        <div className="flex flex-wrap gap-3 mt-3 text-[11.5px] text-muted">
          {[['P', 'Present', 't-good'], ['½', 'Half day', 't-warn'], ['L', 'Leave', 't-warn'], ['A', 'Absent', 't-bad'], ['H', 'Holiday', 't-vio'], ['', 'Weekly off', 'bg-ink/[.04]']].map(([k, l, c]) => <span key={l} className="flex items-center gap-1.5"><span className={`w-5 h-5 rounded grid place-items-center text-[10px] font-bold ${c}`}>{k}</span>{l}</span>)}
          <span className="flex items-center gap-1.5"><span className="w-5 h-5 rounded ring-2 ring-acc" />Today</span>
        </div>
      </Card>
      <CorrectionsCard />
      <div className="grid xl:grid-cols-[1.4fr_1fr] gap-3 mt-3 items-start">
        <Card title="Check-in log" sub="From web and mobile check-ins, measured against each person’s shift" flush>
          <div className="px-4 pb-3 flex flex-wrap gap-2"><SearchBox placeholder="Search people or dates" id="attSearch" value={q} onChange={setQ} /><Seg uiKey="att-f" options={['All', 'Late', 'Early departure']} value={f} onChange={setF} /></div>
          {list.length ? <Table cols={['Employee', 'Date', 'In', 'Out', 'Break', 'Worked', '']}>{list.slice(0, 60).map(a => <AttRow key={a.name + a.date} a={a} withName />)}</Table> : <EmptyRow>No check-ins match.</EmptyRow>}
        </Card>
        <Card title="Monthly summary" sub={`${monthLabel} so far`} flush action={<Button icon="download" onClick={exportIt}>Export</Button>}>
          {people.length ? <Table cols={['Employee', { t: 'Days' }, 'Avg worked', { t: 'Late' }, { t: 'Early' }, 'Avg break']}>
            {people.map(n => { const r = recs.filter(a => a.name === n), fl = r.map(attFlags), lt = fl.filter(x => x.late).length, er = fl.filter(x => x.early).length; return <tr key={n}><Td><PersonCell name={n} /></Td><Td className="num text-center">{r.length}</Td><Td className="num">{fmtHM(Math.round(fl.reduce((a, x) => a + x.worked, 0) / Math.max(1, r.length)))}</Td><Td className={`num text-center ${lt ? 'x-warn font-semibold' : 'text-muted'}`}>{lt || '—'}</Td><Td className={`num text-center ${er ? 'x-bad font-semibold' : 'text-muted'}`}>{er || '—'}</Td><Td className="num text-muted">{Math.round(r.reduce((a, x) => a + (x.brk || 0), 0) / Math.max(1, r.length)) + ' min'}</Td></tr>; })}
          </Table> : <EmptyRow>No data yet.</EmptyRow>}
        </Card>
      </div>
      <div className="grid xl:grid-cols-[1.4fr_1fr] gap-3 mt-3 items-start">
        <Card title="Overtime" sub={`Paid at 1.5× the hourly rate once approved. Counted after ${db.settings.otMin} minutes past shift end.`} flush>
          {ots.length ? <Table cols={['Employee', 'Date', 'Hours', 'Reason', 'Status', '']}>
            {ots.map(o => <tr key={o.id}><Td><PersonCell name={o.name} /></Td><Td className="num whitespace-nowrap">{dowOf(o.date)} {fmtD(o.date)}</Td><Td className="num">{o.hrs} h</Td><Td><span className="text-muted">{o.reason}</span><RejNote reason={o.rejReason} /></Td><Td><Pill tone={OT_TONE[o.status]}>{o.status}</Pill></Td>
              <Td>{o.status === 'Pending' && o.canDecide ? <div className="flex gap-1.5"><Button kind="s !h-7" icon="check" onClick={() => otAct(o, 'approve')}>Approve</Button><IconButton icon="x" label="Reject" onClick={() => otAct(o, 'reject')} /></div> : null}</Td></tr>)}
          </Table> : <EmptyRow>No overtime requests.</EmptyRow>}
          {detected.length ? <div className="px-4 pt-3 pb-4 border-t border-line"><SecLabel>Detected from check-outs, not yet claimed</SecLabel><ul className="divide-y divide-line">{detected.map(a => <li key={a.name + a.date} className="flex items-center gap-3 py-2"><PersonCell name={a.name} /><span className="text-[12px] text-muted flex-1">{fmtD(a.date)} · out {fmt12(a.out)} · about {otDetected(a)} h</span><Button kind="s !h-7" icon="plus" onClick={() => otRec(a)}>Record</Button></li>)}</ul></div> : null}
        </Card>
        <div className="flex flex-col gap-3">
          <Card title="Payroll cut-off">
            <div className="flex items-center gap-3"><label htmlFor="attLock" className="text-[12.5px] flex-1">{L ? `Attendance for ${fmtMY(L.slice(0, 7))} locks on` : 'Attendance lock date'}</label>{isHR() ? <input id="attLock" type="date" className="field !h-8 !w-40 text-[12.5px]" key={L} defaultValue={L} onBlur={e => setLock(e.target)} /> : <b className="text-[12.5px]">{L ? fmtDY(L) : 'Not set'}</b>}</div>
            <p className="text-[11.5px] text-muted mt-2">{!L ? 'No lock date is set: a month stays open until its payroll starts.' : TODAY > L ? 'Locked. Corrections now need an arrears request.' : `Open for ${daysBetween(TODAY, L)} more days. After that, corrections for the month are blocked.`}</p>
          </Card>
          <Card title="Missing punches and absences" sub="Working days with no attendance record and no leave">
            {exc.length ? <><ul className="divide-y divide-line -my-1">{exc.slice(0, 12).map(([n, iso, c]) => <li key={n + iso} className="flex items-center gap-3 py-2"><PersonCell name={n} /><span className="flex-1 text-[12px] text-muted">{dowOf(iso)} {fmtD(iso)} · no check-in or check-out</span>{c ? <Pill tone={CORR_TONE[c.status] || 'neu'}>{'Correction ' + c.status.toLowerCase()}</Pill> : role === 'manager' && n !== user.name ? <IconButton icon="bell-ring" label={'Ask ' + n + ' to regularise'} onClick={() => nudge(n, iso)} /> : n === user.name ? <IconButton icon="pencil" label="Request a correction" onClick={() => openModal(<CorrectionModal date={iso} />)} /> : null}<AttEditButton name={n} date={iso} /></li>)}</ul>{exc.length > 12 ? <p className="text-[11px] text-muted mt-2">{exc.length - 12} more</p> : null}</> : <div className="text-[12.5px] text-muted">No exceptions.</div>}
          </Card>
          <Card title="By department" flush>
            {deps.length ? <Table cols={['Department', { t: 'People' }, 'Avg worked', { t: 'Late' }, { t: 'Early' }, { t: 'Overtime' }]}>
              {deps.map(dep => { const r = recs.filter(a => (empByName(a.name) || {}).dep === dep), fl = r.map(attFlags); return <tr key={dep}><Td className="font-semibold">{dep}</Td><Td className="num text-center">{new Set(r.map(a => a.name)).size}</Td><Td className="num">{fmtHM(Math.round(fl.reduce((a, x) => a + x.worked, 0) / Math.max(1, r.length)))}</Td><Td className="num text-center">{fl.filter(x => x.late).length}</Td><Td className="num text-center">{fl.filter(x => x.early).length}</Td><Td className="num text-center">{db.ot.filter(o => o.status === 'Approved' && (empByName(o.name) || {}).dep === dep).reduce((a, o) => a + o.hrs, 0) + ' h'}</Td></tr>; })}
            </Table> : <EmptyRow>No data.</EmptyRow>}
          </Card>
        </div>
      </div>
    </>
  );
}
