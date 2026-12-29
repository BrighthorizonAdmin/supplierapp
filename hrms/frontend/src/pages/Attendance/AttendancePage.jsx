import { useEffect, useState } from 'react';
import { useStore } from '../../store/store.js';
import { loadAttendance } from '../../store/sync.js';
import { attendanceApi, managerApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { act, submit } from '../../utils/act.js';
import { empByName, inScope, isHR, onLeave, approvedLeaveOn, canApproveFor } from '../../utils/hr.js';
import { TODAY } from '../../data/constants.js';
import { daysBetween, dowOf, fmtD, fmtDY, fmtHM, fmtMY, fmt12 } from '../../utils/format.js';
import { openModal, toast, useUiKey, tapTip } from '../../utils/ui.js';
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
import Modal from '../../components/common/Modal.jsx';
import Field from '../../components/common/Field.jsx';
import { CorrectionModal } from '../../components/modals/AttendanceModals.jsx';
import { AttRow, AttEditButton } from '../../components/attendance/AttendanceBits.jsx';

const CELL = { P: 't-good', LT: 't-good', HD: 't-warn', L: 't-warn', A: 't-bad', M: 't-bad', W: 't-info', H: 't-vio', O: 'bg-ink/[.04] text-muted', '': 'border border-dashed border-line' };
const CODE = { Present: 'P', Late: 'LT', 'Half day': 'HD', 'On leave': 'L', Absent: 'A', Holiday: 'H', 'Weekly off': 'O' };
const LABEL = { P: 'P', LT: 'P', HD: '½', L: 'L', A: 'A', M: 'M', H: 'H', W: 'W', O: '', '': '' };
const TITLE = { P: 'Present', LT: 'Late', HD: 'Half day', L: 'Leave', A: 'Absent', M: 'Missed check-out', H: 'Holiday', O: 'Weekly off' };

// Employee's own grid row from their records (an employee cannot call the manager summary)
function gridRows(people, days, db) {
  return people.map(p => {
    const cells = days.map(iso => { const r = db.attDays.find(a => a.name === p && a.date === iso); return r ? CODE[r.status] || 'P' : iso <= TODAY && dowOf(iso) === 'Sun' ? 'O' : approvedLeaveOn(p, iso) ? 'L' : ''; });
    return { p, key: p, cells, tips: days.map(iso => { const r = db.attDays.find(a => a.name === p && a.date === iso); return r ? `${r.status}${r.in ? ` · in ${fmt12(r.in)}` : ''}${r.out ? ` · out ${fmt12(r.out)}` : ''}` : undefined; }), present: cells.filter(v => v === 'P' || v === 'LT' || v === 'W').length + cells.filter(v => v === 'HD').length / 2 };
  });
}

// HR-050: the team grid from the server's month summary (GET /manager/attendance/summary?days=1): holidays, each person's
// weekly offs, approved leave, absent days with no record and missed check-outs all come from the server
function serverGridRows(items, days) {
  return items.map(r => {
    const d = r.days || {};
    const cells = days.map(iso => { const x = d[iso]; return !x ? '' : x.miss ? 'M' : x.c; });
    const tips = days.map(iso => {
      const x = d[iso]; if (!x) return undefined;
      if (x.c === 'H') return `Holiday${x.hol ? ` · ${x.hol}` : ''}`;
      if (x.noRecord) return 'Absent · no check-in or check-out';
      if (x.c === 'L' && !x.in) return `Leave${x.leave ? ` · ${x.leave}` : ''}${x.half ? ' (half day)' : ''}`;
      return `${TITLE[x.c] || x.c}${x.in ? ` · in ${fmt12(x.in)}` : ''}${x.out ? ` · out ${fmt12(x.out)}` : ''}${x.miss ? ' · no check-out' : ''}${x.early ? ` · left ${x.early} min early` : ''}`;
    });
    return { p: r.name, key: r.employeeId, cells, tips, present: r.present + r.halfDay / 2 };
  });
}
const avgWorked = r => (r.recordDays ? Math.round(r.workedHours * 60 / r.recordDays) : 0);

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

// HR-051: days Admin changed after they were locked, waiting for an arrears adjustment in payroll (HR, Admin)
function ArrearsCard() {
  const { db } = useStore();
  const [rows, setRows] = useState(null);
  const load = () => attendanceApi.arrears('open').then(r => setRows(r.items)).catch(() => setRows([]));
  useEffect(() => { load(); }, [db.attLog]);
  const settle = r => openModal(<Modal title={`Arrears settled · ${r.name}`} sub={`${fmtDY(r.date)}: say how the difference was paid or recovered.`} submit="Mark settled" onSubmit={d => submit(() => attendanceApi.settleArrears(r.id, d.note), { reload: [] }).then(ok => { load(); return ok; })}><Field name="note" label="How it was settled" req ph="e.g. Added to January 2027 payroll" /></Modal>);
  return (
    <Card title="Changed after the lock" sub="Locked days Admin changed, and leave approved or recorded on locked days. Settle each one in payroll as an arrears adjustment." flush>
      {rows && rows.length ? <ul className="divide-y divide-line px-4 pb-2">{rows.map(r => <li key={r.id} className="py-2 flex items-start gap-3" data-arrears={r.date}><div className="flex-1 min-w-0"><PersonCell name={r.name} /><div className="text-[11.5px] text-muted mt-0.5">{r.kind === 'Leave' ? `${r.leaveType} ${fmtD(r.date)}${r.to && r.to !== r.date ? ` – ${fmtD(r.to)}` : ''} (${r.days} day${r.days === 1 ? '' : 's'}, ${r.requestId})${r.leaveStatus === 'Cancelled' ? ' · cancelled after the lock' : ''}` : <>{fmtD(r.date)} · {r.before && r.before.checkIn ? `${fmt12(r.before.checkIn)}–${fmt12(r.before.checkOut)}` : 'no record'} → {fmt12(r.checkIn)}–{fmt12(r.checkOut)}</>} · by {r.by}: {r.reason}</div></div><Button kind="s !h-7" icon="check" onClick={() => settle(r)}>Settled</Button></li>)}</ul>
        : <div className="px-4 pb-4 text-[12.5px] text-muted">{rows ? 'Nothing waiting.' : 'Loading…'}</div>}
    </Card>
  );
}

export default function AttendancePage() {
  const { db, role, user } = useStore();
  const [f, setF] = useUiKey('att-f', 'All');
  // Office / Field / Offsite (decided 26 Dec 2026): HR and managers pick out field days and office check-ins made outside the radius
  const [mf, setMf] = useUiKey('att-mode', 'All');
  const [q, setQ] = useState('');
  const [depF, setDepF] = useState('');
  const [excAll, setExcAll] = useState(false); // HR-050: the missing-punch list can be opened in full
  const depOf = n => (empByName(n) || {}).dep;
  const inDep = a => !depF || depOf(a.name) === depF;
  const ym = db.attMonth, monthLabel = fmtMY(ym + '-01');
  const DAYS = monthDays(ym);
  // the check-in log lists every day with a check-in, today's open ones too, so HR sees field and outside-office check-ins at once
  const recs = (db.attDays || db.attLog).filter(a => a.in && inScope(a.name) && inDep(a)).sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
  const all = db.attDays.filter(a => inScope(a.name) && inDep(a));
  // HR-050: managers, HR and Admin read the month from the server summary; an employee sees only their own records
  const S = db.attSummary && db.attSummary.month === ym ? db.attSummary : null;
  const sItems = S ? S.items.filter(r => !depF || r.department === depF) : null;
  const depOptions = S ? [...new Set(S.items.map(r => r.department).filter(Boolean))].sort() : [...new Set(db.attDays.filter(a => inScope(a.name)).map(a => depOf(a.name)).filter(Boolean))].sort();
  const mineMissing = S && !S.items.some(r => r.name === user.name) && (!depF || depOf(user.name) === depF) && db.attDays.some(a => a.name === user.name);
  const grid = S ? [...serverGridRows(sItems, DAYS), ...(mineMissing ? gridRows([user.name], DAYS, db) : [])]
    : gridRows([...new Set([...all.map(a => a.name), ...(role === 'employee' ? [user.name] : [])])].sort(), DAYS, db);
  const list = recs.filter(a => { const x = attFlags(a); return f === 'All' || (f === 'Late' ? x.late : x.early); })
    .filter(a => mf === 'All' || (mf === 'Field' ? a.mode === 'Field' : mf === 'Outside' ? a.mode === 'Office' && a.locIn && a.locIn.atOffice === false : a.mode === 'Office')).filter(a => matches(q, a.name, a.date, dowOf(a.date), fmtD(a.date), fmt12(a.in), fmt12(a.out)));
  const people = [...new Set(recs.map(a => a.name))];
  const days = DAYS.filter(iso => iso <= TODAY && dowOf(iso) !== 'Sun' && !holidayOn(iso));
  const counted = all.filter(a => !['Weekly off', 'Holiday'].includes(a.status));
  const sum = k => (sItems || []).reduce((a, r) => a + (r[k] || 0), 0);
  // attendance = present days (half days count half) out of the working days that are over, leave days left out
  const sPresent = sum('present') + sum('halfDay') / 2, sBase = sum('present') + sum('halfDay') + sum('absent') + sum('noRecord');
  const presentN = counted.filter(a => ['Present', 'Late'].includes(a.status)).length + counted.filter(a => a.status === 'Half day').length / 2;
  const raw = recs, rawPeople = [...new Set(all.map(a => a.name))];
  const exc = [];
  if (S) sItems.forEach(r => Object.entries(r.days || {}).forEach(([iso, x]) => {
    const kind = x.noRecord ? 'none' : x.miss ? 'out' : x.c === 'A' ? 'absent' : null;
    if (kind) exc.push([r.name, iso, db.corrections.find(c => c.name === r.name && c.date === iso), kind, x, r.employeeId]);
  }));
  else rawPeople.forEach(n => days.forEach(iso => { const r = all.find(a => a.name === n && a.date === iso); if ((!r || r.status === 'Absent') && !onLeave(n, iso)) exc.push([n, iso, db.corrections.find(c => c.name === n && c.date === iso), 'none']); }));
  exc.sort((a, b) => b[1].localeCompare(a[1]) || a[0].localeCompare(b[0]));
  const EXC_TEXT = { none: () => 'no check-in or check-out', absent: () => 'marked absent', out: x => `checked in ${fmt12(x.in)}, no check-out` };
  const detected = raw.filter(a => otDetected(a) && !db.ot.some(o => o.name === a.name && o.date === a.date));
  const ots = db.ot.filter(o => inScope(o.name)).sort((a, b) => (a.status !== 'Pending') - (b.status !== 'Pending') || b.date.localeCompare(a.date));
  const deps = S ? [...new Set(sItems.map(r => r.department || '—'))].sort() : [...new Set(raw.map(a => (empByName(a.name) || {}).dep))];
  const depRows = dep => sItems.filter(r => (r.department || '—') === dep);
  const otHrs = dep => db.ot.filter(o => o.status === 'Approved' && o.date.startsWith(ym) && (empByName(o.name) || {}).dep === dep).reduce((a, o) => a + o.hrs, 0) + ' h';
  const L = db.settings.attLock;
  const exportIt = () => exportAttendance().then(done => toast(done ? 'Downloaded attendance-report.csv' : 'Nothing to export')).catch(err => toast(errorText(err)));
  const noAtt = !db.attLog.some(a => inScope(a.name)); /* the file has every record in scope */
  const go = n => { const d = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1), next = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; if (next > TODAY.slice(0, 7)) { toast('No attendance for future months yet'); return; } loadAttendance(next).catch(err => toast(errorText(err))); };
  const otRec = a => act(() => attendanceApi.addOvertime({ employeeId: (empByName(a.name) || {}).id, date: a.date, hours: otDetected(a), reason: `Checked out at ${fmt12(a.out)}` }), { reload: ['attendance'] });
  // POST /api/manager/attendance/regularise (reporting managers only): the employee is asked to submit a correction
  const nudge = (n, iso) => {
    const e = empByName(n);
    if (role !== 'manager' || !e) { toast('Only the reporting manager can ask someone to regularise a day'); return; }
    act(() => managerApi.regularise(e.id, iso, `No attendance recorded for ${fmtD(iso)}. Please submit a correction.`), { reload: ['corrections'] });
  };
  // HR-051: the cut-off day of every month, and moving one month's date later
  const LI = db.settings.attLockInfo || {}, monthEnd = TODAY.slice(0, 8) + String(new Date(+TODAY.slice(0, 4), +TODAY.slice(5, 7), 0).getDate()).padStart(2, '0');
  const setDay = el => { const v = +el.value; if (!v || v === LI.cutoffDay) return; if (window.confirm(`Lock attendance on day ${v} of every month? Days up to the cut-off lock once it has passed; the days after it stay open until the next month's cut-off.`)) act(() => attendanceApi.setLock({ day: v }), { reload: ['attendance'] }); else el.value = LI.cutoffDay || ''; };
  const moveLock = el => { const v = el.value; if (!v || v === L) return; if (window.confirm(`Move this month's cut-off to ${fmtD(v)}? It can only move later, never back.`)) act(() => attendanceApi.setLock({ date: v }), { reload: ['attendance'] }); else el.value = L || ''; };

  return (
    <>
      <PageHead title={`Attendance · ${monthLabel}`} sub="Attendance records from the server, measured against each person’s shift">
        <div className="flex items-center gap-1"><button type="button" className="icon-btn" aria-label="Previous month" onClick={() => go(-1)}><Icon name="chevron-left" /></button><span className="px-2 text-[12.5px] font-semibold">{monthLabel}</span><button type="button" className="icon-btn" aria-label="Next month" onClick={() => go(1)}><Icon name="chevron-right" /></button></div>
        <select aria-label="Department" className="h-7 px-2.5 rounded-[7px] text-[12px] font-medium btn-s" value={depF} onChange={e => setDepF(e.target.value)}><option value="">All departments</option>{depOptions.map(d => <option key={d} value={d}>{d}</option>)}</select>
        <Button icon="pencil" onClick={() => openModal(<CorrectionModal />)}>Request correction</Button>
        <Button icon="download" disabled={noAtt} title={noAtt ? 'Nothing to export' : undefined} onClick={exportIt}>Export</Button>
      </PageHead>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
        {[['Working days so far', String(days.length)], ['Average attendance', S ? (sBase ? `${(sPresent / sBase * 100).toFixed(1)}%` : '—') : counted.length ? `${(presentN / counted.length * 100).toFixed(1)}%` : '—'], ['Late check-ins', String(S ? sum('late') : all.filter(a => a.status === 'Late').length)], ['Attendance fixes pending', String(db.corrections.filter(c => ['Pending', 'Manager approved', 'Awaiting employee'].includes(c.status) && inScope(c.name)).length)]].map(([a, b]) => <div key={a} className="panel p-4"><div className="text-[12px] text-muted font-semibold">{a}</div><div className="font-display text-[21px] font-semibold mt-1 num">{b}</div></div>)}
      </div>
      <Card title="Team grid" sub="Hover over a cell (tap on a phone) to see check-in and check-out times">
        <div className="overflow-x-auto scroll-thin"><table className="text-[11.5px]">
          <thead><tr><th className="sticky left-0 bg-surface text-left pr-4 pb-2 font-semibold text-muted min-w-[150px]">Employee</th>{DAYS.map(iso => <th key={iso} className={`pb-2 font-semibold ${iso === TODAY ? 'text-acc' : 'text-muted'}`}><div className="text-[10px]">{dowOf(iso)[0]}</div><div className="num">{+iso.slice(8)}</div></th>)}<th className="pl-3 pb-2 text-muted font-semibold">Present</th></tr></thead>
          <tbody>{grid.length ? null : <tr><td colSpan={DAYS.length + 2} className="py-6 text-center text-muted">{S ? `Nobody to show for ${monthLabel}${depF ? ` in ${depF}` : ''}.` : `No attendance recorded for ${monthLabel}.`}</td></tr>}{grid.map(({ p, key, cells, tips, present }) => <tr key={key}><td className="sticky left-0 bg-surface pr-4 py-0.5"><div className="flex items-center gap-2"><Avatar name={p} className="w-6 h-6 text-[9px]" /><span className="font-semibold whitespace-nowrap">{p}</span></div></td>
            {cells.map((v, i) => <td key={i} className="p-0.5"><span title={tips[i]} onClick={tapTip(tips[i] && `${p}, ${fmtD(DAYS[i])}: ${tips[i]}`)} className={`w-7 h-7 rounded-md grid place-items-center text-[10.5px] font-bold ${CELL[v] || ''} ${DAYS[i] === TODAY ? 'ring-2 ring-acc' : ''}`}>{LABEL[v]}</span></td>)}
            <td className="pl-3 font-semibold num">{present}</td></tr>)}</tbody>
        </table></div>
        <div className="flex flex-wrap gap-3 mt-3 text-[11.5px] text-muted">
          {[['P', 'Present', 't-good'], ['½', 'Half day', 't-warn'], ['L', 'Leave', 't-warn'], ['A', 'Absent', 't-bad'], ['M', 'Missed check-out', 't-bad'], ['H', 'Holiday', 't-vio'], ['', 'Weekly off', 'bg-ink/[.04]']].map(([k, l, c]) => <span key={l} className="flex items-center gap-1.5"><span className={`w-5 h-5 rounded grid place-items-center text-[10px] font-bold ${c}`}>{k}</span>{l}</span>)}
          <span className="flex items-center gap-1.5"><span className="w-5 h-5 rounded ring-2 ring-acc" />Today</span>
        </div>
      </Card>
      <CorrectionsCard />
      <div className="grid xl:grid-cols-[1.4fr_1fr] gap-3 mt-3 items-start">
        <Card title="Check-in log" sub="From web and mobile check-ins, measured against each person’s shift" flush>
          <div className="px-4 pb-3 flex flex-wrap gap-2"><SearchBox placeholder="Search people or dates" id="attSearch" value={q} onChange={setQ} /><Seg uiKey="att-f" options={['All', 'Late', 'Early departure']} value={f} onChange={setF} /><Seg uiKey="att-mode" aria-label="Attendance type" options={[['Any type', 'All'], ['Office', 'Office'], ['Outside office', 'Outside'], ['Field / Offsite', 'Field']]} value={mf} onChange={setMf} /></div>
          {list.length ? <Table cols={['Employee', 'Date', 'In', 'Out', 'Break', 'Worked', '']}>{list.slice(0, 60).map(a => <AttRow key={a.name + a.date} a={a} withName />)}</Table> : <EmptyRow>No check-ins match.</EmptyRow>}
        </Card>
        <Card title="Monthly summary" sub={`${monthLabel} so far`} flush action={<Button icon="download" disabled={noAtt} title={noAtt ? 'Nothing to export' : undefined} onClick={exportIt}>Export</Button>}>
          {S ? (sItems.length ? <Table cols={['Employee', { t: 'Present' }, { t: 'Absent' }, { t: 'Leave' }, { t: 'Late' }, { t: 'Early' }, { t: 'Missed out' }, 'Avg worked']}>
            {sItems.map(r => { const ab = r.absent + r.noRecord; return <tr key={r.employeeId}><Td><PersonCell name={r.name} /></Td><Td className="num text-center">{r.present + r.halfDay / 2}</Td><Td className={`num text-center ${ab ? 'x-bad font-semibold' : 'text-muted'}`}>{ab || '—'}</Td><Td className="num text-center">{r.onLeave || '—'}</Td><Td className={`num text-center ${r.late ? 'x-warn font-semibold' : 'text-muted'}`}>{r.late || '—'}</Td><Td className={`num text-center ${r.early ? 'x-bad font-semibold' : 'text-muted'}`}>{r.early || '—'}</Td><Td className={`num text-center ${r.missedCheckOut ? 'x-bad font-semibold' : 'text-muted'}`}>{r.missedCheckOut || '—'}</Td><Td className="num">{r.recordDays ? fmtHM(avgWorked(r)) : '—'}</Td></tr>; })}
          </Table> : <EmptyRow>No data yet.</EmptyRow>)
          : people.length ? <Table cols={['Employee', { t: 'Days' }, 'Avg worked', { t: 'Late' }, { t: 'Early' }, 'Avg break']}>
            {people.map(n => { const r = recs.filter(a => a.name === n), fl = r.map(attFlags), lt = fl.filter(x => x.late).length, er = fl.filter(x => x.early).length; return <tr key={n}><Td><PersonCell name={n} /></Td><Td className="num text-center">{r.length}</Td><Td className="num">{fmtHM(Math.round(fl.reduce((a, x) => a + x.worked, 0) / Math.max(1, r.length)))}</Td><Td className={`num text-center ${lt ? 'x-warn font-semibold' : 'text-muted'}`}>{lt || '—'}</Td><Td className={`num text-center ${er ? 'x-bad font-semibold' : 'text-muted'}`}>{er || '—'}</Td><Td className="num text-muted">{Math.round(r.reduce((a, x) => a + (x.brk || 0), 0) / Math.max(1, r.length)) + ' min'}</Td></tr>; })}
          </Table> : <EmptyRow>No data yet.</EmptyRow>}
        </Card>
      </div>
      <div className="grid xl:grid-cols-[1.4fr_1fr] gap-3 mt-3 items-start">
        <Card title="Overtime" sub={`Working days are paid at the overtime rate in payroll settings, counted after ${db.settings.otMin} minutes past shift end. Weekly offs and holidays earn comp-off instead.`} flush>
          {ots.length ? <Table cols={['Employee', 'Date', 'Hours', 'Reason', 'Status', '']}>
            {ots.map(o => <tr key={o.id}><Td><PersonCell name={o.name} /></Td><Td className="num whitespace-nowrap">{dowOf(o.date)} {fmtD(o.date)}</Td><Td className="num">{o.hrs} h</Td><Td><span className="text-muted">{o.reason}</span><RejNote reason={o.rejReason} /></Td><Td><Pill tone={OT_TONE[o.status]}>{o.status}</Pill>{o.comp ? <div className="text-[11px] text-muted mt-0.5">{`${o.comp} day comp-off, use by ${fmtD(o.compBy)}`}</div> : null}</Td>
              <Td>{o.status === 'Pending' && o.canDecide ? <div className="flex gap-1.5"><Button kind="s !h-7" icon="check" onClick={() => otAct(o, 'approve')}>Approve</Button><IconButton icon="x" label="Reject" onClick={() => otAct(o, 'reject')} /></div> : null}</Td></tr>)}
          </Table> : <EmptyRow>No overtime requests.</EmptyRow>}
          {detected.length ? <div className="px-4 pt-3 pb-4 border-t border-line"><SecLabel>Detected from check-outs, not yet claimed</SecLabel><ul className="divide-y divide-line">{detected.map(a => <li key={a.name + a.date} className="flex items-center gap-3 py-2"><PersonCell name={a.name} /><span className="text-[12px] text-muted flex-1">{fmtD(a.date)} · out {fmt12(a.out)} · about {otDetected(a)} h</span><Button kind="s !h-7" icon="plus" onClick={() => otRec(a)}>Record</Button></li>)}</ul></div> : null}
        </Card>
        <div className="flex flex-col gap-3">
          <Card title="Payroll cut-off">
            <div className="flex items-center gap-3"><label htmlFor="attDay" className="text-[12.5px] flex-1">Cut-off day of each month</label>{isHR() ? <input id="attDay" type="number" min={1} max={31} className="field !h-8 !w-20 text-[12.5px]" key={'d' + (LI.cutoffDay || '')} defaultValue={LI.cutoffDay || ''} placeholder="—" onBlur={e => setDay(e.target)} /> : <b className="text-[12.5px]">{LI.cutoffDay || 'Not set'}</b>}</div>
            <div className="flex items-center gap-3 mt-2"><label htmlFor="attLock" className="text-[12.5px] flex-1">{`${fmtMY(TODAY.slice(0, 7))} locks on`}</label>{isHR() && (!L || TODAY <= L) ? <input id="attLock" type="date" className="field !h-8 !w-40 text-[12.5px]" key={L} defaultValue={L} min={L || TODAY.slice(0, 8) + '01'} max={monthEnd} onBlur={e => moveLock(e.target)} /> : <b className="text-[12.5px]">{L ? fmtDY(L) : 'Not set'}</b>}</div>
            <p className="text-[11.5px] text-muted mt-2">{!L ? 'No cut-off this month: the month stays open until its payroll starts.' : TODAY > L ? `Days up to ${fmtD(L)} are locked; corrections for them need an arrears adjustment. Later days stay open${LI.nextLockDate ? ` until ${fmtD(LI.nextLockDate)}` : ''}.` : `Open for ${daysBetween(TODAY, L)} more days. Then days up to ${fmtD(L)} lock; later days stay open${LI.nextLockDate ? ` until ${fmtD(LI.nextLockDate)}` : ''}.`}{LI.cutoffDay && LI.cutoffDayFrom > TODAY.slice(0, 7) ? ` Day ${LI.cutoffDay} applies from ${fmtMY(LI.cutoffDayFrom + '-01')}.` : ''} Only Admin can change a locked day.</p>
          </Card>
          {isHR() ? <ArrearsCard /> : null}
          <Card title="Missing punches and absences" sub="Past working days with no record and no leave, days marked absent, and check-ins without a check-out">
            {exc.length ? <><ul className="divide-y divide-line -my-1">{(excAll ? exc : exc.slice(0, 12)).map(([n, iso, c, kind, x]) => <li key={n + iso} className="flex items-center gap-3 py-2"><PersonCell name={n} /><span className="flex-1 text-[12px] text-muted">{dowOf(iso)} {fmtD(iso)} · {EXC_TEXT[kind](x)}</span>{c ? <Pill tone={CORR_TONE[c.status] || 'neu'}>{'Correction ' + c.status.toLowerCase()}</Pill> : role === 'manager' && n !== user.name ? <IconButton icon="bell-ring" label={'Ask ' + n + ' to regularise'} onClick={() => nudge(n, iso)} /> : n === user.name ? <IconButton icon="pencil" label="Request a correction" onClick={() => openModal(<CorrectionModal date={iso} />)} /> : null}<AttEditButton name={n} date={iso} /></li>)}</ul>{exc.length > 12 ? <button type="button" className="text-[11.5px] font-semibold text-acc mt-2" onClick={() => setExcAll(v => !v)}>{excAll ? 'Show fewer' : `Show all ${exc.length}`}</button> : null}</> : <div className="text-[12.5px] text-muted">No exceptions.</div>}
          </Card>
          <Card title="By department" flush>
            {S ? (deps.length ? <Table cols={['Department', { t: 'People' }, { t: 'Present' }, { t: 'Absent' }, 'Avg worked', { t: 'Late' }, { t: 'Early' }, { t: 'Overtime' }]}>
              {deps.map(dep => { const r = depRows(dep), s2 = k => r.reduce((a, x) => a + (x[k] || 0), 0), rd = s2('recordDays'); return <tr key={dep}><Td className="font-semibold">{dep}</Td><Td className="num text-center">{r.length}</Td><Td className="num text-center">{s2('present') + s2('halfDay') / 2}</Td><Td className="num text-center">{s2('absent') + s2('noRecord')}</Td><Td className="num">{rd ? fmtHM(Math.round(s2('workedHours') * 60 / rd)) : '—'}</Td><Td className="num text-center">{s2('late')}</Td><Td className="num text-center">{s2('early')}</Td><Td className="num text-center">{otHrs(dep)}</Td></tr>; })}
            </Table> : <EmptyRow>No data.</EmptyRow>)
            : deps.length ? <Table cols={['Department', { t: 'People' }, 'Avg worked', { t: 'Late' }, { t: 'Early' }, { t: 'Overtime' }]}>
              {deps.map(dep => { const r = recs.filter(a => (empByName(a.name) || {}).dep === dep), fl = r.map(attFlags); return <tr key={dep}><Td className="font-semibold">{dep}</Td><Td className="num text-center">{new Set(r.map(a => a.name)).size}</Td><Td className="num">{fmtHM(Math.round(fl.reduce((a, x) => a + x.worked, 0) / Math.max(1, r.length)))}</Td><Td className="num text-center">{fl.filter(x => x.late).length}</Td><Td className="num text-center">{fl.filter(x => x.early).length}</Td><Td className="num text-center">{otHrs(dep)}</Td></tr>; })}
            </Table> : <EmptyRow>No data.</EmptyRow>}
          </Card>
        </div>
      </div>
    </>
  );
}
