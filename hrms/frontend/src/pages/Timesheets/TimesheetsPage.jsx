import { useEffect, useState } from 'react';
import { useStore } from '../../store/store.js';
import { managerApi, worklogsApi } from '../../api/services.js';
import { act, submit } from '../../utils/act.js';
import { ST_TONE, TODAY } from '../../data/constants.js';
import { addDays, fmtD } from '../../utils/format.js';
import { downloadCSV } from '../../utils/csv.js';
import { recordExport } from '../../utils/exportLog.js';
import { loadWorklogs, liveToday } from '../../store/sync.js';
import { errorText } from '../../api/client.js';
import { toast } from '../../utils/ui.js';
import { openModal, useUiKey } from '../../utils/ui.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import { PersonCell } from '../../components/common/Avatar.jsx';
import Button from '../../components/common/Button.jsx';
import Modal, { FieldGrid } from '../../components/common/Modal.jsx';
import Field from '../../components/common/Field.jsx';
import { StatRow } from '../../components/common/misc.jsx';
import SearchBox, { matches } from '../../components/common/SearchBox.jsx';
import RejectModal from '../../components/modals/RejectModal.jsx';

const sum = list => Math.round(list.reduce((a, w) => a + (w.hours || 0), 0) * 100) / 100;

// Own entry: POST /api/worklogs or PUT /api/worklogs/:id (an edited entry goes back to Submitted)
function LogModal({ w }) {
  const onSubmit = d => {
    const body = { date: d.date, start: d.start, end: d.end, task: d.task, project: d.project, client: d.client };
    return submit(() => (w ? worklogsApi.edit(w.id, body) : worklogsApi.add(body)), { reload: ['worklogs'] });
  };
  return (
    <Modal title={w ? 'Edit entry' : 'Log time'} sub={w && w.status === 'Rejected' ? `Rejected: ${w.comment}. Saving sends it for approval again.` : 'Your manager approves each entry.'} submit="Save" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="date" label="Date" type="date" req max={TODAY} value={w ? w.date : TODAY} />
        <Field name="client" label="Client" value={w ? w.client : ''} ph="Optional" />
        <Field name="project" label="Project" value={w ? w.project : ''} />
        <Field name="start" label="Start" type="time" req value={w ? w.start : '09:30'} />
        <Field name="end" label="End" type="time" req value={w ? w.end : '13:00'} hint="Earlier than the start = next morning (night work)" />
        <Field name="task" label="What you worked on" type="textarea" req span value={w ? w.task : ''} />
      </FieldGrid>
    </Modal>
  );
}

export default function TimesheetsPage() {
  const { db, role } = useStore();
  const lead = role !== 'employee';
  const [tab, setTab] = useUiKey('ts-tab', lead ? 'Team' : 'Mine');
  const entries = l => `${l.length} entr${l.length === 1 ? 'y' : 'ies'}`;
  const [f, setF] = useUiKey('ts-f', 'All');
  const [q, setQ] = useState('');
  const view = lead ? tab : 'Mine';
  // HR-055: the time record by employee and date: any range (up to a year), one person or everyone, exported as CSV
  const now = liveToday(), from = db.wlFrom || addDays(now, -30), to = db.wlTo || now;
  const [who, setWho] = useState('');
  const setRange = (a, b) => { if (!a || !b || a > b) { toast('Choose a start date on or before the end date'); return; } if ((Date.parse(b) - Date.parse(a)) / 864e5 > 366) { toast('Choose at most one year'); return; } loadWorklogs(a, b, true).catch(err => toast(errorText(err))); }; // a picked range is kept
  const all = view === 'Mine' ? db.worklogs : db.teamLogs;
  const people = [...new Set(db.teamLogs.map(w => w.name))].sort();
  const list = view === 'Mine' || !who ? all : all.filter(w => w.name === who);
  const rows = list.filter(w => f === 'All' || w.status === f);
  const exportIt = () => (view === 'Mine' ? Promise.resolve() : recordExport('timesheets', `${from} to ${to}`, list.length)).then(() => { downloadCSV(`timesheets-${from}-to-${to}.csv`, [['Employee', 'Employee ID', 'Date', 'Start', 'End', 'Next day', 'Hours', 'Client', 'Project', 'Task', 'Status'], ...[...list].sort((a, b) => a.date.localeCompare(b.date) || (a.name || '').localeCompare(b.name || '') || a.start.localeCompare(b.start)).map(w => [w.name, w.empId || '', w.date, w.start, w.end, w.overnight ? 'Yes' : '', w.hours, w.client, w.project, w.task, w.status])]); toast('Downloaded the time record'); }).catch(err => toast(errorText(err)));
  const reject = w => openModal(<RejectModal onReject={reason => submit(() => managerApi.rejectEntry(w.id, reason), { reload: ['worklogs'] })} />);
  return (
    <>
      <PageHead title="Timesheets" sub={`Time logged from ${fmtD(from)} to ${fmtD(to)}. Approved entries cannot be changed.`}>
        <input type="date" aria-label="From" className="field !h-8 !w-36 text-[12.5px]" key={'f' + from} defaultValue={from} max={now} onChange={e => setRange(e.target.value, to)} />
        <input type="date" aria-label="To" className="field !h-8 !w-36 text-[12.5px]" key={'t' + to} defaultValue={to} max={now} onChange={e => setRange(from, e.target.value)} />
        <Button icon="download" disabled={!list.length} title={list.length ? undefined : 'Nothing to export'} onClick={exportIt}>Export</Button>
        <Button kind="p" icon="plus" onClick={() => openModal(<LogModal />)}>Log time</Button>
      </PageHead>
      {/* every card in hours, with the number of entries under it (the waiting and rejected cards used to count entries) */}
      <StatRow items={[['Hours logged', `${sum(list.filter(w => w.status !== 'Rejected'))} h`, entries(list.filter(w => w.status !== 'Rejected'))], ['Waiting for approval', `${sum(list.filter(w => w.status === 'Submitted'))} h`, entries(list.filter(w => w.status === 'Submitted'))], ['Approved', `${sum(list.filter(w => w.status === 'Approved'))} h`, entries(list.filter(w => w.status === 'Approved'))], ['Rejected', `${sum(list.filter(w => w.status === 'Rejected'))} h`, entries(list.filter(w => w.status === 'Rejected'))]]} />
      <Card flush>
        <div className="p-4 flex flex-wrap items-center gap-2 border-b border-line">
          {lead ? <Seg uiKey="ts-tab" options={[['Team', 'Team'], ['Mine', 'Mine']]} value={view} onChange={setTab} /> : null}
          <SearchBox placeholder="Search by person, task, client or project" id="tsSearch" value={q} onChange={setQ} />
          <Seg uiKey="ts-f" options={['All', 'Submitted', 'Approved', 'Rejected']} value={f} onChange={setF} />
          {view !== 'Mine' ? <select aria-label="Employee" className="h-7 px-2.5 rounded-[7px] text-[12px] font-medium btn-s" value={who} onChange={e => setWho(e.target.value)}><option value="">Everyone</option>{people.map(n => <option key={n} value={n}>{n}</option>)}</select> : null}
        </div>
        {rows.length ? <Table cols={[...(view === 'Mine' ? [] : ['Employee']), 'Date', 'Time', { t: 'Hours', r: 1 }, 'Work', 'Status', '']}>
          {rows.map(w => matches(q, w.name, w.task, w.project, w.client) ? <tr key={w.id}>
            {view === 'Mine' ? null : <Td><PersonCell name={w.name} /></Td>}
            <Td className="num whitespace-nowrap">{fmtD(w.date)}</Td>
            <Td className="num whitespace-nowrap text-muted">{`${w.start} – ${w.end}`}{w.overnight ? <span className="text-[10.5px] ml-1" title="Ends the next morning">(+1 day)</span> : null}</Td>
            <Td className="num text-right">{w.hours}</Td>
            <Td><div>{w.task}</div>{w.client || w.project ? <div className="text-[11px] text-muted">{[w.client, w.project].filter(Boolean).join(' · ')}</div> : null}{w.status === 'Rejected' && w.comment ? <div className="text-[11px] x-bad mt-0.5">Rejected: {w.comment}</div> : null}</Td>
            <Td><Pill tone={ST_TONE[w.status] || 'neu'}>{w.status}</Pill></Td>
            <Td className="text-right whitespace-nowrap">
              {view === 'Mine' && w.status !== 'Approved' ? <span className="inline-flex gap-1.5">
                <Button kind="s !h-7" icon="pencil" onClick={() => openModal(<LogModal w={w} />)}>Edit</Button>
                <Button kind="s !h-7" icon="trash-2" aria-label="Delete entry" onClick={() => act(() => worklogsApi.remove(w.id), { reload: ['worklogs'] })} />
              </span> : null}
              {view !== 'Mine' && w.status === 'Submitted' ? <span className="inline-flex gap-1.5">
                <Button kind="s !h-7" icon="x" onClick={() => reject(w)}>Reject</Button>
                <Button kind="p !h-7" icon="check" onClick={() => act(() => managerApi.approveEntry(w.id), { reload: ['worklogs'] })}>Approve</Button>
              </span> : null}
            </Td>
          </tr> : null)}
        </Table> : <EmptyRow>No timesheet entries here.</EmptyRow>}
      </Card>
      {view !== 'Mine' ? <ShiftActivity from={from} to={to} who={who} /> : null}
      <ActivitySummary list={list} team={view !== 'Mine'} />
    </>
  );
}

// HR-055: active time against the shift, per person: shift hours, hours at work (attendance) and hours logged (timesheets)
// GET /api/manager/timesheets/activity; a click on a person opens their day-by-day view
const pctTone = v => (v == null ? 'text-muted' : v < 80 ? 'x-bad font-semibold' : v < 95 ? 'x-warn font-semibold' : '');
function ShiftActivity({ from, to, who }) {
  const { db } = useStore();
  const [r, setR] = useState(null), [err, setErr] = useState('');
  const short = (Date.parse(to) - Date.parse(from)) / 864e5 <= 92;
  useEffect(() => { if (!short) return; setR(null); setErr(''); managerApi.activity({ from, to }).then(setR).catch(e => setErr(errorText(e))); }, [from, to, db.teamLogs]);
  const items = r ? r.items.filter(x => !who || x.name === who) : [];
  const days = x => openModal(<DayModal person={x} from={from} to={to} />);
  return (
    <div className="mt-3">
      <Card title="Activity against shift" sub={`Shift hours on working days, hours at work (check-in to check-out, breaks out) and hours logged, ${fmtD(from)} to ${fmtD(to)}`} flush>
        {!short ? <div className="px-4 pb-4 text-[12.5px] text-muted">Choose a range of at most 92 days to compare with shifts.</div>
          : err ? <div className="px-4 pb-4 text-[12.5px] x-bad">{err}</div> : !r ? <div className="px-4 pb-4 text-[12.5px] text-muted">Loading…</div>
          : items.length ? <Table cols={['Employee', { t: 'Working days', r: 1 }, { t: 'Shift h', r: 1 }, { t: 'At work h', r: 1 }, { t: 'At work %', r: 1 }, { t: 'Logged h', r: 1 }, { t: 'Logged %', r: 1 }, { t: 'Approved h', r: 1 }, '']}>
            {items.map(x => <tr key={x.employeeId} data-activity={x.employeeId}><Td><PersonCell name={x.name} /></Td><Td className="num text-right">{x.workingDays}</Td><Td className="num text-right">{x.shiftHours}</Td><Td className="num text-right">{x.attendedHours}</Td><Td className={`num text-right ${pctTone(x.attendedPct)}`}>{x.attendedPct == null ? '—' : x.attendedPct + '%'}</Td><Td className="num text-right">{x.loggedHours}</Td><Td className={`num text-right ${pctTone(x.loggedPct)}`}>{x.loggedPct == null ? '—' : x.loggedPct + '%'}</Td><Td className="num text-right">{x.approvedHours}</Td><Td className="text-right"><Button kind="s !h-7" icon="calendar-days" onClick={() => days(x)}>Days</Button></Td></tr>)}
          </Table> : <EmptyRow>Nobody in this range.</EmptyRow>}
      </Card>
    </div>
  );
}
function DayModal({ person, from, to }) {
  const [r, setR] = useState(null);
  useEffect(() => { managerApi.activity({ from, to, employeeId: person.employeeId }).then(x => setR(x.items[0] || { days: [] })).catch(e => toast(errorText(e))); }, []);
  return (
    <Modal wide title={`${person.name} · day by day`} sub={`${fmtD(from)} to ${fmtD(to)}`}>
      {!r ? <div className="text-[12.5px] text-muted">Loading…</div> : <div className="max-h-[60vh] overflow-y-auto scroll-thin" data-activity-days><Table cols={['Date', 'Day', 'Shift', { t: 'Shift h', r: 1 }, 'In – out', { t: 'At work h', r: 1 }, { t: 'Logged h', r: 1 }]}>
        {r.days.map(d => <tr key={d.date}><Td className="num whitespace-nowrap">{fmtD(d.date)}</Td><Td className={d.kind === 'Working day' ? '' : 'text-muted'}>{d.kind}</Td><Td className="text-muted whitespace-nowrap">{d.shift}</Td><Td className="num text-right">{d.shiftHours || '—'}</Td><Td className="num whitespace-nowrap text-muted">{d.checkIn ? `${d.checkIn} – ${d.checkOut || '?'}` : '—'}</Td><Td className="num text-right">{d.attendedHours || '—'}</Td><Td className={`num text-right ${d.shiftHours && d.loggedHours < d.shiftHours * 0.8 ? 'x-warn font-semibold' : ''}`}>{d.loggedHours || '—'}</Td></tr>)}
      </Table></div>}
    </Modal>
  );
}

// Activity summary: hours per person (team view), per client or per project over the chosen range
function ActivitySummary({ list, team }) {
  const [by, setBy] = useUiKey('ts-by', team ? 'Person' : 'Project');
  const k = team || by !== 'Person' ? by : 'Project';
  const groups = [...list.reduce((m, w) => { const g = k === 'Person' ? w.name : k === 'Client' ? (w.client || 'No client') : (w.project || 'No project'); const x = m.get(g) || { g, rows: [] }; x.rows.push(w); return m.set(g, x); }, new Map()).values()]
    .map(x => ({ ...x, hrs: sum(x.rows.filter(w => w.status !== 'Rejected')), days: new Set(x.rows.map(w => w.date)).size, last: x.rows.reduce((a, w) => (w.date > a ? w.date : a), ''), pend: x.rows.filter(w => w.status === 'Submitted').length }))
    .sort((a, b) => b.hrs - a.hrs);
  const max = Math.max(1, ...groups.map(x => x.hrs));
  return (
    <div className="mt-3">
      <Card title="Activity summary" sub={`Hours by ${k.toLowerCase()}, same range`} flush action={<Seg uiKey="ts-by" options={team ? ['Person', 'Client', 'Project'] : ['Client', 'Project']} value={k} onChange={setBy} />}>
        {groups.length ? <Table cols={[k, { t: 'Hours', r: 1 }, '', { t: 'Days logged', r: 1 }, { t: 'Entries', r: 1 }, { t: 'Waiting', r: 1 }, 'Last entry']}>{groups.map(x => (
          <tr key={x.g}>
            <Td>{k === 'Person' ? <PersonCell name={x.g} /> : x.g}</Td>
            <Td className="num text-right font-semibold">{x.hrs}</Td>
            <Td className="w-[30%]"><div className="h-2 rounded-full bg-[rgb(var(--fill))]"><div className="h-2 rounded-full bg-acc" style={{ width: `${(x.hrs / max) * 100}%` }} /></div></Td>
            <Td className="num text-right">{x.days}</Td><Td className="num text-right">{x.rows.length}</Td>
            <Td className="num text-right">{x.pend || <span className="text-muted">0</span>}</Td>
            <Td className="num text-muted whitespace-nowrap">{fmtD(x.last)}</Td>
          </tr>
        ))}</Table> : <EmptyRow>No time logged yet.</EmptyRow>}
      </Card>
    </div>
  );
}
