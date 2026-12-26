import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore, getDB } from '../../store/store.js';
import { reload } from '../../store/sync.js';
import { empByName, leaveBal, onLeave, payslipFor, shiftOf, loanBal, canOpen } from '../../utils/hr.js';
import { ANN_CATS, COND_TONE, MON, ST_TONE, TK_ST, TODAY, assetIcon } from '../../data/constants.js';
import { daysBetween, dowOf, fmtD, fmtHM, fmtMY, fmt12, inr, nowHM, toMin } from '../../utils/format.js';
import { openModal, toast, useUiKey } from '../../utils/ui.js';
import Seg from '../../components/common/Seg.jsx';
import AttCalendar from '../../components/common/AttCalendar.jsx';
import { WEEK, atOffice, OT_TONE, breakMin, holidayOn, exportMyAttendance } from '../../utils/attendance.js';
import { attendanceApi, assetsApi } from '../../api/services.js';
import Modal, { FieldGrid } from '../../components/common/Modal.jsx';
import Field from '../../components/common/Field.jsx';
import { act, submit } from '../../utils/act.js';
import { paidRuns, downloadPayslip } from '../../utils/payslip.js';
import { errorText } from '../../api/client.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Table, { EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Tile from '../../components/common/Tile.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button, { IconButton, MoreLink } from '../../components/common/Button.jsx';
import { Progress, RejNote } from '../../components/common/misc.jsx';
import { openEmployee } from '../../components/modals/EmployeeProfileModal.jsx';
import { ApplyLeaveModal } from '../../components/modals/LeaveModals.jsx';
import { CorrectionModal, OtRequestModal } from '../../components/modals/AttendanceModals.jsx';
import { TicketModal, TicketViewModal } from '../../components/modals/HelpdeskModals.jsx';
import { CorrectionRequestModal } from '../../components/modals/EmployeeChangeModals.jsx';
import { ShiftChip, AttRow, ModeBadge } from '../../components/attendance/AttendanceBits.jsx';
import Celebrations from '../../components/common/Celebrations.jsx';

export const annFor = (db, n) => { const e = empByName(n) || {}; return db.ann.filter(a => a.aud === 'All company' || a.aud === e.dep || a.aud === `Office: ${e.loc}`).sort((a, b) => (b.pinned - a.pinned) || b.date.localeCompare(a.date)); };

// check in, break, check out at the server's time (POST /api/attendance/punch).
// HRM-008 / HR-045: check-in and check-out send the device location (GPS on a phone; up to 15 s to find it).
// The server refuses the punch without a location unless HR or Admin made it optional in Data & security.
// Location needs a secure page (https or localhost): browsers, Safari on iPhone included, refuse it on plain http.
const here = (timeout = 15000) => new Promise(res => {
  if (!window.isSecureContext || !navigator.geolocation) return res({ error: 'unsupported' });
  navigator.geolocation.getCurrentPosition(p => res({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }),
    e => res({ error: e.code === 1 ? 'denied' : e.code === 3 ? 'timeout' : 'unavailable' }), { enableHighAccuracy: true, timeout, maximumAge: 30000 });
});
// 'denied' with the permission saved as blocked (the browser will not ask again) vs just refused this time
const geoPermission = async () => { try { return (await navigator.permissions.query({ name: 'geolocation' })).state; } catch { return ''; } };
// mode: Office or Field / Offsite, chosen by the employee at check-in (decided 26 Dec 2026); both need the location
const punch = async (kind, retry = false, mode) => {
  if (kind === 'break') return act(() => attendanceApi.punch(kind), { reload: ['attendance'] });
  toast('Finding your location…');
  const loc = await here(retry ? 30000 : 15000);
  // no location: when it is required, explain and offer a retry; nothing is sent and no coordinates are made up
  if (loc.error && getDB().settings.requireLocation !== false) { openModal(<LocationHelpModal kind={kind} mode={mode} error={loc.error} blocked={loc.error === 'denied' && (await geoPermission()) === 'denied'} />); return; }
  return act(() => attendanceApi.punch(kind, loc, kind === 'in' ? mode || 'Office' : undefined), { reload: ['attendance'] });
};
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const LOC_TEXT = {
  denied: ['Location is blocked for this site', 'Your phone did not let this page use your location.'],
  unavailable: ['Your phone could not find its location', 'Location (GPS) may be switched off, or there is no signal here.'],
  timeout: ['Finding your location took too long', 'Weak GPS signal: move near a window or outdoors and try again. The next try waits longer.'],
  unsupported: ['This page cannot use your location', 'Location works only when the HR app is opened over a secure address (https). Ask HR for the https link.'],
};
function LocationHelpModal({ kind, mode, error, blocked }) {
  const [title, line] = LOC_TEXT[error] || LOC_TEXT.unavailable, ios = isIOS();
  const android = ['Turn on Location in the quick settings (swipe down from the top).', 'In Chrome, tap the icon left of the web address → Permissions (or Site settings) → Location → Allow.', 'If it stays blocked: Chrome ⋮ → Settings → Site settings → Location, and allow this site.'];
  const iphone = ['Settings → Privacy & Security → Location Services: On.', 'Settings → Privacy & Security → Location Services → Safari Websites: While Using the App.', 'In Safari, tap aA in the address bar → Website Settings → Location → Allow (or Ask).'];
  const steps = error === 'unsupported' ? [] : error === 'timeout' ? [] : ios ? iphone : android;
  return (
    <Modal title={title} sub={`Your location is needed to check ${kind}. Attendance is not marked until it is found.`} submit="Try again" onSubmit={() => { setTimeout(() => punch(kind, true, mode), 0); }}>
      <p className="text-[12.5px]" data-loc-error={error}>{line}{blocked ? ' The browser has saved "Block" for this site, so it will not ask again until you allow it:' : ''}</p>
      {steps.length ? <><div className="text-[12px] font-semibold mt-3 mb-1">{ios ? 'iPhone (Safari)' : 'Android (Chrome)'}</div><ol className="list-decimal pl-5 text-[12.5px] space-y-1">{steps.map(s => <li key={s}>{s}</li>)}</ol></> : null}
      <p className="text-[11.5px] text-muted mt-3">Then tap Try again. If it still fails, ask HR to record your attendance.</p>
    </Modal>
  );
}

// "Today" card: shift, check-in / break / check-out and the live worked timer
function TodayCard({ e, me, db }) {
  const sh = shiftOf(e) || { name: '—', start: '', end: '', grace: 0 };
  // today's record from the server (GET /api/attendance/today), breaks included
  const p = db.punchToday && db.punchToday.in ? db.punchToday : null;
  const [pickMode, setMode] = useUiKey('punch-mode', 'Office'), mode = pickMode === 'Field' ? 'Field' : 'Office';
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 30000); return () => clearInterval(t); }, []);
  const late = p && sh.start ? toMin(p.in) - toMin(sh.start) : 0;
  const worked = p ? (p.out ? toMin(p.out) : toMin(nowHM())) - toMin(p.in) - breakMin(p) : 0;
  let status, action;
  if (!p) { status = onLeave(me, TODAY) ? <Pill tone="warn" icon="plane">On leave today</Pill> : <Pill tone="neu">Not checked in</Pill>; action = <><Seg uiKey="punch-mode" aria-label="Attendance type" options={[['Office', 'Office'], ['Field / Offsite', 'Field']]} value={mode} onChange={setMode} /><Button kind="p" icon="log-in" data-punch="" onClick={() => punch('in', false, mode)}>Check in</Button></>; }
  else if (!p.out) {
    const onBrk = (p.breaks || []).some(b => !b.e);
    status = onBrk ? <Pill tone="info" icon="coffee">On break</Pill> : late > sh.grace ? <Pill tone="warn" icon="clock">{`Late by ${late} min`}</Pill> : <Pill tone="good" icon="circle-check">Checked in</Pill>;
    action = <><Button kind="p" icon="log-out" data-punch="" onClick={() => punch('out')}>Check out</Button><Button icon="coffee" data-punch="" onClick={() => punch('break')}>{onBrk ? 'End break' : 'Start break'}</Button></>;
  } else { const early = sh.end ? toMin(sh.end) - toMin(p.out) : 0; status = early > 0 ? <Pill tone="warn" icon="clock">{`Left ${early} min early`}</Pill> : <Pill tone="good" icon="circle-check">Day complete</Pill>; action = <Button icon="check" disabled>Checked out</Button>; }
  return (
    <Card title="Today" sub={new Date(TODAY + 'T00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}>
      <div className="flex items-start justify-between gap-3"><div><div className="text-[11.5px] text-muted">{sh.name} shift</div><div className="font-display text-[17px] font-semibold num">{sh.start ? `${fmt12(sh.start)} – ${fmt12(sh.end)}` : 'Timings not set'}</div></div><span className="inline-flex flex-wrap items-center gap-1 justify-end">{status}{p && p.mode ? <ModeBadge a={{ mode: p.mode, locIn: p.locIn }} /> : null}</span></div>
      <div className="grid grid-cols-3 gap-2 mt-4">{[['Check-in', p ? fmt12(p.in) : '—'], ['Check-out', p && p.out ? fmt12(p.out) : '—'], ['Worked', p ? <span id="workedNow">{fmtHM(worked)}</span> : '—']].map(([a, b]) => <div key={a} className="rounded-[10px] bg-[rgb(var(--fill))] p-2.5"><div className="text-[11px] text-muted">{a}</div><div className="text-[14px] font-semibold num mt-0.5">{b}</div></div>)}</div>
      <div className="flex flex-wrap gap-2 mt-4">{action}<Button icon="pencil" onClick={() => openModal(<CorrectionModal />)}>Request correction</Button></div>
      <p className="text-[11px] text-muted mt-3">{`Breaks today ${p ? breakMin(p) : 0} min · grace period ${sh.grace} min. ${db.settings.requireLocation === false ? 'Check in and out from your phone\'s browser too: your location is recorded when the phone allows it.' : 'Your location is needed to check in and out: allow location for this site, and switch on GPS on a phone.'}`}</p>
    </Card>
  );
}

const Li = ({ a, b, s, extra }) => <li className="flex items-center gap-3 py-2"><div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold truncate">{a}</div><div className="text-[11.5px] text-muted">{b}</div>{extra}</div>{s}</li>;

export default function MyWorkspacePage() {
  const { db, user, loading } = useStore();
  // HR-013: coming back to the page refreshes all of it with one call (at sign-in the store has just loaded it)
  useEffect(() => { if (!loading) reload('workspace'); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const me = user.name;
  const e = empByName(me) || { name: me, des: user.role, dep: '—', mgr: '—', id: '—' };
  const sh = shiftOf(e);
  // this month from the attendance records on the server
  const ym = TODAY.slice(0, 7), monthName = MON[+ym.slice(5, 7) - 1];
  const myDays = db.attMonth === ym ? db.attDays.filter(a => a.name === me && a.date.startsWith(ym)) : [];
  const cnt = (...st) => myDays.filter(a => st.includes(a.status)).length;
  const workDays = db.attMonth === ym ? myDays.filter(a => !['Weekly off', 'Holiday'].includes(a.status)).length : 0;
  const month = [['Present', cnt('Present', 'Late') + cnt('Half day') / 2, 'good'], ['Absent', cnt('Absent'), 'info'], ['Leave', cnt('On leave'), 'warn'], ['Late check-ins', cnt('Late'), 'bad']];
  const reqs = [
    ...db.leaves.filter(l => l.name === me && l.status === 'Pending').map(l => ({ k: l.id, ic: 'plane', a: `${l.type} · ${fmtD(l.from)}${l.to !== l.from ? ' – ' + fmtD(l.to) : ''}`, b: `Waiting for ${l.mgrOk || !e.mgr || e.mgr === '—' ? 'HR' : e.mgr}`, s: <Pill tone="warn">{l.mgrOk ? 'Manager approved' : 'Pending'}</Pill> })),
    ...db.corrections.filter(c => c.name === me && ['Pending', 'Manager approved', 'Awaiting employee'].includes(c.status)).map(c => ({ k: c.id, ic: 'clock', a: `${c.type} · ${fmtD(c.date)}`, b: c.status === 'Awaiting employee' ? 'Your manager asked you to regularise this day' : 'Attendance correction', s: c.status === 'Awaiting employee' ? <Button kind="s !h-7" icon="pencil" onClick={() => openModal(<CorrectionModal request={c} />)}>Respond</Button> : <Pill tone={c.status === 'Pending' ? 'warn' : 'info'}>{c.status}</Pill> })),
    ...db.tickets.filter(t => t.mine && t.status !== 'Closed').map(t => ({ k: t.id, ic: 'life-buoy', a: `${t.id} · ${t.subj}`, b: `${t.cat} · ${t.assignee}`, s: <Pill tone={TK_ST[t.status]}>{t.status}</Pill>, tid: t.id }))
  ];
  const anns = annFor(db, me).slice(0, 3);
  const hols = [...db.holidays].filter(x => x.date >= TODAY && (!db.myState || x.state === db.myState) && atOffice(x, e.loc) && (!x.dept || x.dept === 'All departments' || x.dept === e.dep)).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3);
  const mine = db.attLog.filter(a => a.name === me).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 7);
  const ots = db.ot.filter(o => o.name === me), loans = db.myLoans, pcs = db.corrReqs.filter(r => r.name === me);
  const slip = ym => downloadPayslip(e.id, ym).then(() => toast('Payslip PDF downloaded')).catch(err => toast(errorText(err)));

  return (
    <>
      <PageHead title={`Hello, ${me.split(' ')[0]}`} sub={`${e.des} · ${e.dep} · ${e.id}${e.mgr && e.mgr !== '—' ? ' · reports to ' + e.mgr : ''}`}>
        <Button icon="circle-user" onClick={() => e.id !== '—' ? openEmployee(e.id) : toast('Your login is not linked to an employee record yet, so there is no profile to show. Ask HR or Admin to link it.')}>My profile</Button>
        <Button icon="life-buoy" onClick={() => openModal(<TicketModal />)}>Raise request</Button>
        <Button kind="p" icon="plus" onClick={() => openModal(<ApplyLeaveModal />)}>Apply leave</Button>
      </PageHead>
      <div className="grid lg:grid-cols-3 gap-3">
        <TodayCard e={e} me={me} db={db} />
        <Card title={`${monthName} so far`}>
          <div className="grid grid-cols-2 gap-2">{month.map(([a, b, t]) => <div key={a} className={`rounded-[10px] p-3 t-${t}`}><div className="text-[11px] font-medium opacity-80">{a}</div><div className="font-display text-[21px] font-semibold num">{b}</div></div>)}</div>
          <p className="text-[11px] text-muted mt-3">{workDays ? `${workDays} working day${workDays === 1 ? '' : 's'} recorded so far in ${monthName}.` : `No attendance recorded yet in ${monthName}.`}</p>
        </Card>
        <Card title="Leave balance" action={<MoreLink to="hr-leave">Leave</MoreLink>}>
          <div className="flex flex-col gap-3">{leaveBal(me).filter(([, , b]) => b > 0).map(([t, a, b]) => <div key={t}><div className="flex justify-between text-[12.5px] mb-1"><span className="font-semibold">{t}</span><span className="num text-muted">{a} of {b} days</span></div><Progress pct={a / b * 100} /></div>)}</div>
        </Card>
      </div>
      <div className="grid lg:grid-cols-3 gap-3 mt-3">
        <Card title="My requests" sub="Leave, attendance corrections and helpdesk requests still open" className="lg:col-span-2" action={<MoreLink to="hr-helpdesk">Helpdesk</MoreLink>}>
          {reqs.length ? <ul className="divide-y divide-line -my-1">{reqs.map(r => <li key={r.k} className={`flex items-center gap-3 py-2 ${r.tid ? 'cursor-pointer hover:bg-ink/[.02] -mx-2 px-2 rounded-[8px]' : ''}`} onClick={r.tid ? () => openModal(<TicketViewModal id={r.tid} />) : undefined}><Tile icon={r.ic} color="blue" /><div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold truncate">{r.a}</div><div className="text-[11.5px] text-muted">{r.b}</div></div>{r.s}</li>)}</ul> : <div className="py-6 text-center text-muted text-[12.5px]">No open requests.</div>}
        </Card>
        <Celebrations />
        <Card title="Announcements" action={<MoreLink to="hr-announce">All</MoreLink>}>
          {anns.length ? <ul className="flex flex-col gap-3">{anns.map(a => <li key={a.id}><div className="flex items-center gap-1.5"><Pill tone={ANN_CATS[a.cat] || 'neu'}>{a.cat}</Pill><span className="text-[11px] text-muted">{fmtD(a.date)}</span></div><div className="text-[12.5px] font-semibold mt-1">{a.title}</div><div className="text-[11.5px] text-muted line-clamp-2">{a.body}</div></li>)}</ul> : <div className="text-muted text-[12.5px]">No announcements.</div>}
        </Card>
      </div>
      <div className="grid lg:grid-cols-3 gap-3 mt-3">
        <Card title="My shift this week">
          <ul className="flex flex-col gap-1.5">{WEEK.map(iso => {
            // HR-013: the server's roster for me (shift by date, my shift's weekly offs, holidays of my office, leave); the old local guess only until it arrives
            const w = db.myWeek && db.myWeek.find(x => x.date === iso), cls = `flex items-center justify-between gap-3 text-[12.5px] ${iso === TODAY ? 'font-semibold text-acc' : ''}`, day = <span className="num">{`${dowOf(iso)} ${+iso.slice(8)} ${MON[+iso.slice(5, 7) - 1]}`}</span>;
            if (w) return <li key={iso} className={cls} data-week={w.kind}>{day}{w.kind === 'hol' ? <Pill tone="vio">{w.label}</Pill> : w.kind === 'off' ? <span className="text-[11.5px] text-muted">Weekly off</span> : w.kind === 'leave' ? <Pill tone="warn">{w.label}</Pill> : <ShiftChip s={db.shifts.find(s => s.id === w.shiftId) || sh} />}</li>;
            const hol = holidayOn(iso), lv = onLeave(me, iso); return <li key={iso} className={`flex items-center justify-between gap-3 text-[12.5px] ${iso === TODAY ? 'font-semibold text-acc' : ''}`}><span className="num">{`${dowOf(iso)} ${+iso.slice(8)} ${MON[+iso.slice(5, 7) - 1]}`}</span>{hol ? <Pill tone="vio">{hol.name}</Pill> : dowOf(iso) === 'Sun' ? <span className="text-[11.5px] text-muted">Weekly off</span> : lv ? <Pill tone="warn">{lv.type + (lv.status === 'Pending' ? ' (pending)' : '')}</Pill> : <ShiftChip s={sh} />}</li>; })}</ul>
        </Card>
        <Card title="Upcoming holidays" action={<MoreLink to="hr-holidays">Calendar</MoreLink>}>
          {hols.length ? <ul className="flex flex-col gap-2.5">{hols.map(x => <li key={x.id} className="flex items-center gap-3"><span className="w-10 h-10 rounded-[9px] bg-acc/10 grid place-items-center leading-none text-center"><span><span className="block text-[9.5px] font-semibold uppercase text-acc">{MON[+x.date.slice(5, 7) - 1]}</span><span className="block font-display text-[14px] font-semibold num">{+x.date.slice(8)}</span></span></span><span className="flex-1"><span className="block text-[12.5px] font-semibold">{x.name}</span><span className="block text-[11px] text-muted">{dowOf(x.date)} · {x.type}</span></span></li>)}</ul> : <div className="text-muted text-[12.5px]">No upcoming holidays.</div>}
        </Card>
        <Card title="Payslips" sub="Downloads a printable payslip" action={<MoreLink to="hr-docs">Documents</MoreLink>}>
          {paidRuns().length ? null : <div className="text-[12.5px] text-muted">No payslips yet. They appear here once salaries for a month are marked paid.</div>}<ul className="divide-y divide-line -my-1">{paidRuns().slice(0, 3).map(ym => <li key={ym} className="flex items-center gap-3 py-2"><Tile icon="file-text" color="green" /><div className="flex-1"><Link to={`/hr-payslip/${e.id}/${ym}`} className="block text-[12.5px] font-semibold hover:text-acc">{fmtMY(ym)}</Link><div className="text-[11.5px] text-muted num">Net {inr((db.myPayslips.find(p => p.month === ym) || {}).net || 0)}</div></div><IconButton icon="download" label={`Download payslip for ${fmtMY(ym)}`} onClick={() => slip(ym)} /></li>)}</ul>
        </Card>
      </div>
      <div className="grid lg:grid-cols-3 gap-3 mt-3">
        <div className="lg:col-span-3"><AttCalendar /></div>
        <Card title="Attendance history" sub="Late arrival and early departure are checked against your shift" className="lg:col-span-2" flush action={<Button icon="download" disabled={!mine.length} title={mine.length ? 'Download your attendance' : 'Nothing to export'} onClick={() => { if (exportMyAttendance()) toast('Downloaded my-attendance.csv'); }}>Export</Button>}>
          {mine.length ? <Table cols={['Date', 'In', 'Out', 'Break', 'Worked', '']}>{mine.map(a => <AttRow key={a.date} a={a} />)}</Table> : <EmptyRow>No check-ins recorded yet.</EmptyRow>}
        </Card>
        <div className="flex flex-col gap-3">
          <Card title="My assets" sub="Company equipment you hold" action={<Button icon="package-plus" onClick={() => openModal(<AssetRequestModal />)}>Request asset</Button>}>
            {(db.myAssets || []).length ? <ul className="divide-y divide-line -my-1" data-my-assets>{db.myAssets.map(a => <li key={a.tag} className="flex items-center gap-3 py-2"><Tile icon={assetIcon(a.type)} color="teal" /><div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold truncate">{a.model}</div><div className="text-[11.5px] text-muted">{a.tag}{a.since ? ` · since ${fmtD(a.since)}` : ''}</div></div>{a.cond ? <Pill tone={COND_TONE[a.cond]}>{a.cond}</Pill> : null}</li>)}</ul> : <div className="text-[12.5px] text-muted">No assets assigned to you.</div>}
          </Card>
          <Card title="My goals" action={canOpen('hr-perf') ? <MoreLink to="hr-perf">Performance</MoreLink> : null}>
            {(db.goals || []).filter(g => g.name === me).length ? <ul className="flex flex-col gap-3">{db.goals.filter(g => g.name === me).map(g => <li key={g.id}><div className="flex justify-between gap-3 text-[12.5px]"><span className="font-semibold truncate">{g.title}</span><span className="num text-muted">{g.prog}%</span></div><div className="mt-1"><Progress pct={g.prog} /></div></li>)}</ul> : <div className="text-[12.5px] text-muted">No goals set for you yet.</div>}
          </Card>
        </div>
      </div>
      <div className="grid lg:grid-cols-3 gap-3 mt-3">
        <Card title="Overtime" action={<Button icon="plus" onClick={() => openModal(<OtRequestModal />)}>Claim</Button>}>
          {ots.length ? <ul className="divide-y divide-line -my-1">{ots.map(o => <Li key={o.id} a={`${fmtD(o.date)} · ${o.hrs} h${o.comp ? ` · ${o.comp} day comp-off, use by ${fmtD(o.compBy)}` : ''}`} b={o.reason} s={<Pill tone={OT_TONE[o.status]}>{o.status}</Pill>} extra={<RejNote reason={o.rejReason} />} />)}</ul> : <div className="text-[12.5px] text-muted">No overtime claimed.</div>}
        </Card>
        <Card title="Loans and advances" action={<Button icon="life-buoy" onClick={() => openModal(<TicketModal cat="Payroll query" subj="Request for a salary advance" />)}>Ask HR</Button>}>
          {loans.length ? <ul className="divide-y divide-line -my-1">{loans.map(l => <Li key={l.id} a={l.type} b={`${inr(l.emi)} a month from ${fmtMY(l.start)}`} s={<span className="text-right"><span className="block text-[12.5px] font-semibold num">{inr(loanBal(l))}</span><span className="block text-[10.5px] text-muted">left of {inr(l.amt)}</span></span>} />)}</ul> : <div className="text-[12.5px] text-muted">None.</div>}
        </Card>
        <Card title="Changes to my records" action={e.id !== '—' ? <Button icon="file-pen" onClick={() => openModal(<CorrectionRequestModal id={e.id} />)}>Request</Button> : null}>
          {pcs.length ? <ul className="divide-y divide-line -my-1">{pcs.map(r => <Li key={r.id} a={r.label} b={`${r.val} · ${fmtD(r.date)}`} s={<Pill tone={ST_TONE[r.status]}>{r.status}</Pill>} extra={<RejNote reason={r.rejReason} />} />)}</ul> : <div className="text-[12.5px] text-muted">Bank, PAN and similar details are changed by HR after checking proof.</div>}
        </Card>
      </div>
    </>
  );
}

// ask for equipment (POST /api/assets/requests): it becomes a helpdesk request for the Admin team
function AssetRequestModal() {
  const onSubmit = d => submit(() => assetsApi.request({ subject: `${d.type} request`, details: d.details, priority: d.priority }), { reload: ['tickets'] });
  return (
    <Modal title="Request an asset" sub="Goes to the Admin team as a helpdesk request. You can follow it under My requests." submit="Send request" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="type" label="What do you need?" type="select" options={['Laptop', 'Mobile phone', 'Monitor', 'ID card', 'Other']} />
        <Field name="priority" label="Priority" type="select" options={['Low', 'Medium', 'High']} value="Medium" />
        <Field name="details" label="Details" type="textarea" req span ph="e.g. My laptop battery no longer charges" />
      </FieldGrid>
    </Modal>
  );
}
