import { useState } from 'react';
import { useStore, update, audit, notify } from '../../store/store.js';
import { empByName, inScope, isHR, onLeave, canApproveFor } from '../../utils/hr.js';
import { TODAY } from '../../data/constants.js';
import { daysBetween, dowOf, fmtD, fmtDY, fmtHM, fmtMY, fmt12 } from '../../utils/format.js';
import { openModal, toast, useUiKey } from '../../utils/ui.js';
import { NOV, OT_TONE, CORR_TONE, attFlags, attLocked, canApproveCorr, holidayOn, otDetected, setAttTimes, exportAttendance } from '../../utils/attendance.js';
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

const GRID_PEOPLE = ['Sanjay Rao', 'Priya Sharma', 'Arjun Reddy', 'Kavya Nair', 'Rahul Verma', 'Neha Gupta', 'Karthik S', 'Ravi Teja', 'Deepa M', 'Anjali Das'];
const CELL = { P: 't-good', L: 't-warn', A: 't-bad', W: 't-info', H: 't-vio', O: 'bg-ink/[.04] text-muted', '': 'border border-dashed border-line' };
const DAYS = Array.from({ length: 30 }, (_, i) => i + 1);
const dow = d => ['S', 'M', 'T', 'W', 'T', 'F', 'S'][(d - 1) % 7]; // 1 Nov 2026 is a Sunday

// November team grid: the same sample pattern as the original (seeded, so it never changes between visits)
function gridRows(people) {
  let s = 11; const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  return people.map(p => {
    const cells = DAYS.map(d => {
      let v;
      if (d > 19) v = ''; else if ((d - 1) % 7 === 0) v = 'O';
      else if (p === 'Arjun Reddy' && d === 19) v = 'L';
      else if (p === 'Deepa M' && (d === 18 || d === 19)) v = 'L';
      else { const r = rnd(); v = r > .93 ? 'L' : r > .88 ? 'W' : r > .975 ? 'A' : 'P'; if (p === 'Rahul Verma' && d === 11) v = 'A'; }
      return v;
    });
    return { p, cells, present: cells.filter(v => v === 'P' || v === 'W').length };
  });
}

export function corrAct(c, s) {
  if (!canApproveCorr(c.name)) { toast('Only the Super Admin or HR Manager can change check-in and check-out times'); return; }
  update(db => { const x = db.corrections.find(z => z.id === c.id); if (!x || x.status !== 'Pending') return; x.status = s; if (s === 'Approved' && (x.in || x.out)) setAttTimes(db, x.name, x.date, x.in, x.out, `approved correction ${x.id}`); audit(db, 'Attendance', `${s} correction for ${x.name} on ${fmtD(x.date)} (${x.type})`, x.id); });
  toast(`${c.name}’s correction ${s.toLowerCase()}`);
}
function otAct(o, act) {
  if (act === 'reject') { openModal(<RejectModal onReject={reason => { update(db => { const x = db.ot.find(z => z.id === o.id); x.status = 'Rejected'; x.rejReason = reason; audit(db, 'Attendance', `Rejected ${x.hrs} h overtime for ${x.name}: ${reason}`, x.id); }); return 'Overtime rejected'; }} />); return; }
  if (attLocked(o.date)) { toast('That month is locked; approve it as an arrears adjustment'); return; }
  update(db => { db.ot.find(z => z.id === o.id).status = 'Approved'; audit(db, 'Attendance', `Approved ${o.hrs} h overtime for ${o.name} (${fmtD(o.date)})`, o.id); });
  toast(`${o.hrs} h overtime approved for ${o.name}`);
}

export function CorrectionsCard() {
  const { db } = useStore();
  const rows = db.corrections.filter(c => inScope(c.name));
  return (
    <div className="mt-3"><Card title="Correction requests" sub="Approved corrections update the attendance record and are written to the audit log" flush>
      {rows.length ? <Table cols={['Employee', 'Date', 'Issue', 'Corrected times', 'Reason', 'Status', '']}>
        {rows.map(c => <tr key={c.id}><Td><PersonCell name={c.name} /></Td><Td className="num whitespace-nowrap">{fmtD(c.date)}</Td><Td>{c.type}</Td>
          <Td className="num whitespace-nowrap">{c.in || c.out ? `${fmt12(c.in)} – ${fmt12(c.out)}` : <span className="text-muted">—</span>}</Td>
          <Td><span className="text-muted">{c.reason}</span></Td><Td><Pill tone={CORR_TONE[c.status]}>{c.status}</Pill></Td>
          <Td>{c.status === 'Pending' && canApproveCorr(c.name) ? <div className="flex gap-1.5"><Button kind="s !h-7" icon="check" onClick={() => corrAct(c, 'Approved')}>Approve</Button><button type="button" className="icon-btn" aria-label="Reject" onClick={() => corrAct(c, 'Rejected')}><Icon name="x" /></button></div> : null}</Td></tr>)}
      </Table> : <EmptyRow>No correction requests.</EmptyRow>}
    </Card></div>
  );
}

export default function AttendancePage() {
  const { db } = useStore();
  const [f, setF] = useUiKey('att-f', 'All');
  const [q, setQ] = useState('');
  const grid = gridRows(GRID_PEOPLE.filter(inScope));
  const recs = db.attLog.filter(a => inScope(a.name)).sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
  const list = recs.filter(a => { const x = attFlags(a); return f === 'All' || (f === 'Late' ? x.late : x.early); }).filter(a => matches(q, a.name, a.date, dowOf(a.date), fmtD(a.date), fmt12(a.in), fmt12(a.out)));
  const people = [...new Set(recs.map(a => a.name))];
  const days = NOV.filter(iso => iso <= '2026-11-18' && dowOf(iso) !== 'Sun' && !holidayOn(iso));
  // the original's later layer works from the unsorted log, which decides the order of these lists
  const raw = db.attLog.filter(a => inScope(a.name)), rawPeople = [...new Set(raw.map(a => a.name))];
  const exc = []; rawPeople.forEach(n => days.forEach(iso => { if (!recs.some(a => a.name === n && a.date === iso) && !onLeave(n, iso)) exc.push([n, iso, db.corrections.find(c => c.name === n && c.date === iso)]); }));
  const detected = raw.filter(a => otDetected(a) && !db.ot.some(o => o.name === a.name && o.date === a.date));
  const ots = db.ot.filter(o => inScope(o.name)).sort((a, b) => (a.status !== 'Pending') - (b.status !== 'Pending') || b.date.localeCompare(a.date));
  const deps = [...new Set(raw.map(a => (empByName(a.name) || {}).dep))];
  const L = db.settings.attLock;
  const exportIt = () => { exportAttendance(); toast('Downloaded attendance.csv'); };
  const otRec = a => { update(d => { const id = 'OT' + (++d.seq.ot); d.ot.unshift({ id, name: a.name, date: a.date, hrs: otDetected(a), reason: `Checked out at ${fmt12(a.out)}`, status: 'Pending' }); audit(d, 'Attendance', `Recorded overtime for ${a.name} on ${fmtD(a.date)}`, id); }); toast('Overtime recorded for approval'); };
  const nudge = (n, iso) => { update(d => notify(d, 'clock', `Reminder to ${n}: regularise attendance for ${fmtD(iso)}`)); toast('Reminder sent'); };
  const setLock = v => { if (!v) return; update(d => { d.settings.attLock = v; audit(d, 'Attendance', `Set attendance lock date to ${fmtD(v)}`); }); toast(`Attendance locks on ${fmtDY(v)}`); };

  return (
    <>
      <PageHead title="Attendance · November 2026" sub="Check-ins from web and the mobile app, geo-tagged for field sales">
        <div className="flex items-center gap-1"><button type="button" className="icon-btn" aria-label="Previous month" onClick={() => toast('Only November 2026 has sample data')}><Icon name="chevron-left" /></button><span className="px-2 text-[12.5px] font-semibold">Nov 2026</span><button type="button" className="icon-btn" aria-label="Next month" onClick={() => toast('Only November 2026 has sample data')}><Icon name="chevron-right" /></button></div>
        <button type="button" className="h-7 px-2.5 rounded-[7px] text-[12px] font-medium inline-flex items-center gap-1 btn-s">All departments<Icon name="chevrons-up-down" className="w-3 h-3 opacity-70" /></button>
        <Button icon="pencil" onClick={() => openModal(<CorrectionModal />)}>Request correction</Button>
        <Button icon="download" onClick={exportIt}>Export</Button>
      </PageHead>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
        {[['Working days so far', '16'], ['Average attendance', '93.4%'], ['Late check-ins', '23'], ['Attendance fixes pending', String(db.corrections.filter(c => c.status === 'Pending' && inScope(c.name)).length)]].map(([a, b]) => <div key={a} className="panel p-4"><div className="text-[12px] text-muted font-semibold">{a}</div><div className="font-display text-[21px] font-semibold mt-1 num">{b}</div></div>)}
      </div>
      <Card title="Team grid" sub="Hover a cell to see check-in and check-out times">
        <div className="overflow-x-auto scroll-thin"><table className="text-[11.5px]">
          <thead><tr><th className="sticky left-0 bg-surface text-left pr-4 pb-2 font-semibold text-muted min-w-[150px]">Employee</th>{DAYS.map(d => <th key={d} className={`pb-2 font-semibold ${d === 19 ? 'text-acc' : 'text-muted'}`}><div className="text-[10px]">{dow(d)}</div><div className="num">{d}</div></th>)}<th className="pl-3 pb-2 text-muted font-semibold">Present</th></tr></thead>
          <tbody>{grid.map(({ p, cells, present }) => <tr key={p}><td className="sticky left-0 bg-surface pr-4 py-0.5"><div className="flex items-center gap-2"><Avatar name={p} className="w-6 h-6 text-[9px]" /><span className="font-semibold whitespace-nowrap">{p}</span></div></td>
            {cells.map((v, i) => <td key={i} className="p-0.5"><span className={`w-7 h-7 rounded-md grid place-items-center text-[10.5px] font-bold ${CELL[v]} ${i + 1 === 19 ? 'ring-2 ring-acc' : ''}`}>{v === 'O' ? '' : v}</span></td>)}
            <td className="pl-3 font-semibold num">{present}</td></tr>)}</tbody>
        </table></div>
        <div className="flex flex-wrap gap-3 mt-3 text-[11.5px] text-muted">
          {[['P', 'Present', 't-good'], ['W', 'Work from home', 't-info'], ['L', 'Leave', 't-warn'], ['A', 'Absent', 't-bad'], ['', 'Weekly off', 'bg-ink/[.04]']].map(([k, l, c]) => <span key={l} className="flex items-center gap-1.5"><span className={`w-5 h-5 rounded grid place-items-center text-[10px] font-bold ${c}`}>{k}</span>{l}</span>)}
          <span className="flex items-center gap-1.5"><span className="w-5 h-5 rounded ring-2 ring-acc" />Today</span>
        </div>
      </Card>
      <CorrectionsCard />
      <div className="grid xl:grid-cols-[1.4fr_1fr] gap-3 mt-3 items-start">
        <Card title="Check-in log" sub="From web and mobile check-ins, measured against each person’s shift" flush>
          <div className="px-4 pb-3 flex flex-wrap gap-2"><SearchBox placeholder="Search people or dates" id="attSearch" value={q} onChange={setQ} /><Seg uiKey="att-f" options={['All', 'Late', 'Early departure']} value={f} onChange={setF} /></div>
          {list.length ? <Table cols={['Employee', 'Date', 'In', 'Out', 'Break', 'Worked', '']}>{list.slice(0, 60).map(a => <AttRow key={a.name + a.date} a={a} withName />)}</Table> : <EmptyRow>No check-ins match.</EmptyRow>}
        </Card>
        <Card title="Monthly summary" sub="November 2026 so far" flush action={<Button icon="download" onClick={exportIt}>Export</Button>}>
          {people.length ? <Table cols={['Employee', { t: 'Days' }, 'Avg worked', { t: 'Late' }, { t: 'Early' }, 'Avg break']}>
            {people.map(n => { const r = recs.filter(a => a.name === n), fl = r.map(attFlags), lt = fl.filter(x => x.late).length, er = fl.filter(x => x.early).length; return <tr key={n}><Td><PersonCell name={n} /></Td><Td className="num text-center">{r.length}</Td><Td className="num">{fmtHM(Math.round(fl.reduce((a, x) => a + x.worked, 0) / Math.max(1, r.length)))}</Td><Td className={`num text-center ${lt ? 'x-warn font-semibold' : 'text-muted'}`}>{lt || '—'}</Td><Td className={`num text-center ${er ? 'x-bad font-semibold' : 'text-muted'}`}>{er || '—'}</Td><Td className="num text-muted">{Math.round(r.reduce((a, x) => a + (x.brk || 0), 0) / Math.max(1, r.length)) + ' min'}</Td></tr>; })}
          </Table> : <EmptyRow>No data yet.</EmptyRow>}
        </Card>
      </div>
      <div className="grid xl:grid-cols-[1.4fr_1fr] gap-3 mt-3 items-start">
        <Card title="Overtime" sub={`Paid at 1.5× the hourly rate once approved. Counted after ${db.settings.otMin} minutes past shift end.`} flush>
          {ots.length ? <Table cols={['Employee', 'Date', 'Hours', 'Reason', 'Status', '']}>
            {ots.map(o => <tr key={o.id}><Td><PersonCell name={o.name} /></Td><Td className="num whitespace-nowrap">{dowOf(o.date)} {fmtD(o.date)}</Td><Td className="num">{o.hrs} h</Td><Td><span className="text-muted">{o.reason}</span><RejNote reason={o.rejReason} /></Td><Td><Pill tone={OT_TONE[o.status]}>{o.status}</Pill></Td>
              <Td>{o.status === 'Pending' && canApproveFor(o.name) ? <div className="flex gap-1.5"><Button kind="s !h-7" icon="check" onClick={() => otAct(o, 'approve')}>Approve</Button><IconButton icon="x" label="Reject" onClick={() => otAct(o, 'reject')} /></div> : null}</Td></tr>)}
          </Table> : <EmptyRow>No overtime requests.</EmptyRow>}
          {detected.length ? <div className="px-4 pt-3 pb-4 border-t border-line"><SecLabel>Detected from check-outs, not yet claimed</SecLabel><ul className="divide-y divide-line">{detected.map(a => <li key={a.name + a.date} className="flex items-center gap-3 py-2"><PersonCell name={a.name} /><span className="text-[12px] text-muted flex-1">{fmtD(a.date)} · out {fmt12(a.out)} · about {otDetected(a)} h</span><Button kind="s !h-7" icon="plus" onClick={() => otRec(a)}>Record</Button></li>)}</ul></div> : null}
        </Card>
        <div className="flex flex-col gap-3">
          <Card title="Payroll cut-off">
            <div className="flex items-center gap-3"><label htmlFor="attLock" className="text-[12.5px] flex-1">Attendance for {fmtMY(L.slice(0, 7))} locks on</label>{isHR() ? <input id="attLock" type="date" className="field !h-8 !w-40 text-[12.5px]" defaultValue={L} onChange={e => setLock(e.target.value)} /> : <b className="text-[12.5px]">{fmtDY(L)}</b>}</div>
            <p className="text-[11.5px] text-muted mt-2">{TODAY > L ? 'Locked. Corrections now need an arrears request.' : `Open for ${daysBetween(TODAY, L)} more days. After that, corrections for the month are blocked.`}</p>
          </Card>
          <Card title="Missing punches and absences" sub="Working days with no attendance record and no leave">
            {exc.length ? <><ul className="divide-y divide-line -my-1">{exc.slice(0, 12).map(([n, iso, c]) => <li key={n + iso} className="flex items-center gap-3 py-2"><PersonCell name={n} /><span className="flex-1 text-[12px] text-muted">{dowOf(iso)} {fmtD(iso)} · no check-in or check-out</span>{c ? <Pill tone={c.status === 'Pending' ? 'warn' : c.status === 'Approved' ? 'good' : 'bad'}>{'Correction ' + c.status.toLowerCase()}</Pill> : <IconButton icon="bell-ring" label={'Ask ' + n + ' to regularise'} onClick={() => nudge(n, iso)} />}<AttEditButton name={n} date={iso} /></li>)}</ul>{exc.length > 12 ? <p className="text-[11px] text-muted mt-2">{exc.length - 12} more</p> : null}</> : <div className="text-[12.5px] text-muted">No exceptions.</div>}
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
