import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../../store/store.js';
import { inScope, isHR } from '../../utils/hr.js';
import { corrStep } from '../../utils/attendance.js';
import { TODAY, PAY_STEPS } from '../../data/constants.js';
import { reminders } from '../../utils/reminders.js';
import { addDays, dowOf, fmtD, fmtMY, inr } from '../../utils/format.js';
import { toast } from '../../utils/ui.js';
import { act } from '../../utils/act.js';
import { notificationsApi } from '../../api/services.js';
import { downloadCSV } from '../../utils/csv.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Kpi from '../../components/common/Kpi.jsx';
import Pill from '../../components/common/Pill.jsx';
import Tile from '../../components/common/Tile.jsx';
import Avatar from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button, { MoreLink } from '../../components/common/Button.jsx';
import { Progress } from '../../components/common/misc.jsx';
import Celebrations from '../../components/common/Celebrations.jsx';
import { leaveAct, needsMe } from '../Leave/leaveActions.js';
import { corrAct } from '../Attendance/AttendancePage.jsx';

// Today's attendance from GET /api/manager/dashboard (the team for a manager, everyone for HR and Admin)
function Donut({ st }) {
  const parts = [[st.present - st.late, 'var(--good)', 'Present'], [st.late, 'var(--info)', 'Late'], [st.onLeave, 'var(--warn)', 'On leave'], [st.absent, 'var(--bad)', 'Absent']];
  const total = Math.max(1, st.teamSize), C = 2 * Math.PI * 52; let off = 0;
  const arcs = parts.filter(([n]) => n > 0).map(([n, c]) => { const len = n / total * C; const el = <circle key={c} r="52" cx="70" cy="70" fill="none" stroke={`rgb(${c})`} strokeWidth="16" strokeDasharray={`${Math.max(len - 2, 0)} ${C}`} strokeDashoffset={-off} transform="rotate(-90 70 70)" />; off += len; return el; });
  return (
    <div className="flex flex-wrap items-center gap-6">
      <svg viewBox="0 0 140 140" className="w-36 h-36" role="img" aria-label={`${st.present} present, ${st.onLeave} on leave, ${st.absent} absent, ${st.notMarked} not checked in`}><circle r="52" cx="70" cy="70" fill="none" stroke="rgb(var(--ink) / .06)" strokeWidth="16" />{arcs}<text x="70" y="68" textAnchor="middle" className="fill-current font-display" fontSize="24" fontWeight="600">{st.present}</text><text x="70" y="86" textAnchor="middle" fill="rgb(var(--muted))" fontSize="10">of {st.teamSize} in</text></svg>
      <ul className="flex flex-col gap-2.5 text-[12.5px]">{parts.map(([n, c, l]) => <li key={l} className="flex items-center gap-2.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: `rgb(${c})` }} /><span className="w-28">{l}</span><b className="num">{n}</b></li>)}<li className="text-[11.5px] text-muted pt-1">Not checked in yet: {st.notMarked}</li></ul>
    </div>
  );
}

const COMING = { anniversary: 'award', birthday: 'cake', holiday: 'calendar-days', probation: 'hourglass', exit: 'log-out', joining: 'user-plus' };

export default function DashboardPage() {
  const { db, loading } = useStore();
  const st = (db.dash && db.dash.stats) || null;
  // HR-010: headcount, payroll status and "coming up" are worked out by the server (GET /api/manager/dashboard)
  const hc = (db.dash && db.dash.headcount) || { total: 0, probation: 0, byDepartment: [], byOffice: [] };
  const depts = hc.byDepartment.map(d => [d.name, d.count]), maxDep = Math.max(1, ...depts.map(d => d[1]));
  const offices = hc.byOffice.map(o => o.name).filter(n => n !== '—');
  const approvals = [
    ...db.leaves.filter(needsMe).map(l => ({ k: l.id, n: l.name, t: l.type + (l.mgrOk ? ' · manager approved' : ''), d: `${fmtD(l.from)}${l.to !== l.from ? ' – ' + fmtD(l.to) : ''} · ${l.reason}`, ok: () => leaveAct(l.id, 'Approved'), no: () => leaveAct(l.id, 'Rejected') })),
    ...db.corrections.filter(c => corrStep(c)).map(c => ({ k: c.id, n: c.name, t: 'Attendance fix', d: `${c.type} on ${fmtD(c.date)}`, ok: () => corrAct(c, 'Approved'), no: () => corrAct(c, 'Rejected') }))
  ];
  // HR-010: counted by the server with the same rule as "To approve" (an older server: the list below)
  const work = st ? st.teamSize - (st.holiday || 0) - (st.weeklyOff || 0) : 0; // people who should be working today
  const pend = st && st.pendingApprovals != null ? st.pendingApprovals : approvals.length;
  // Decided 12 Dec 2026: leave counts as away only once HR has given the final approval
  const away = db.leaves.filter(l => l.status === 'Approved' && l.from <= TODAY && l.to >= TODAY && inScope(l.name));
  const coming = (db.dash && db.dash.comingUp) || [], run = db.dash && db.dash.payroll;
  const R = reminders();
  const remind = r => act(() => notificationsApi.remind(r[5], r[6]));
  // "Send reminder" only where it reaches someone else: the person clicking never reminds themselves (a manager's own
  // probation review, approvals waiting only for them). The server decides, delegates and HR fallback included.
  const rk = r => r[5] + '|' + String(r[6] || '').toUpperCase(), keys = R.filter(r => r[5]).map(r => [r[5], r[6] || '']), sig = JSON.stringify(keys);
  const [reach, setReach] = useState({});
  useEffect(() => {
    if (!keys.length) return;
    let live = true;
    notificationsApi.remindPreview(keys.map(([kind, ref]) => ({ kind, ref }))).then(d => { if (live) setReach(Object.fromEntries(((d && d.items) || []).map(i => [i.kind + '|' + i.ref, i.others]))); }).catch(() => {});
    return () => { live = false; };
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const canRemind = r => r[5] && reach[rk(r)] !== 0;
  const exportIt = () => { downloadCSV('people-overview.csv', [['Measure', 'Value'], ['Headcount', hc.total], ['Present today', st ? st.present : ''], ['On leave today', st ? st.onLeave : ''], ['Pending approvals', pend], ...depts.map(([d, n]) => ['Headcount · ' + d, n])]); toast('Downloaded people-overview.csv'); };

  return (
    <>
      <PageHead title="People overview" sub={`${hc.total} employee${hc.total === 1 ? '' : 's'}${offices.length ? ` across ${offices.join(', ')}` : ''}`}>
        <Button icon="download" disabled={!hc.total} title={hc.total ? undefined : 'Nothing to export'} onClick={exportIt}>Export</Button>
        {isHR() ? <Link to="/hr-employees/new" className="btn btn-p"><Icon name="user-plus" />Add employee</Link> : null}
      </PageHead>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <Kpi n={0} label="Headcount" value={String(hc.total)} delta={`${hc.probation} on probation`} good icon="users" note="" />
        <Kpi n={1} label="Present today" value={st ? String(st.present) : '—'} delta={st && work ? `${Math.round(st.present / work * 100)}% of those working today` : '—'} good icon="user-check" note="attendance" />
        <Kpi n={2} label="On leave today" value={st ? String(st.onLeave) : '—'} delta={st ? `${st.notMarked} not in yet` : '—'} good={!st || !st.notMarked} icon="plane" note="" />
        <Kpi n={3} label="Pending approvals" value={String(pend)} delta={pend ? 'needs action' : 'all clear'} good={!pend} icon="inbox" note="" />
      </div>
      <div className="grid lg:grid-cols-3 gap-3 mt-3">
        <Card title="Attendance today" sub={st ? `${st.late} late check-in${st.late === 1 ? '' : 's'}${st.holiday || st.weeklyOff ? ` · ${(st.holiday || 0) + (st.weeklyOff || 0)} on a holiday or weekly off` : ''} · from the attendance records` : ''} action={<MoreLink to="hr-attendance">Details</MoreLink>}>{st ? <Donut st={st} /> : <div className="text-[12.5px] text-muted">{loading ? 'Loading…' : 'No attendance summary available.'}</div>}</Card>
        <Card title="Headcount by department" action={<MoreLink to="hr-org">Org chart</MoreLink>}>
          <div className="flex flex-col gap-3">{depts.length ? depts.slice(0, 6).map(([d, n]) => <div key={d}><div className="flex justify-between text-[12.5px] mb-1"><span className="font-semibold">{d}</span><span className="num text-muted">{n}</span></div><Progress pct={n / maxDep * 100} /></div>) : <div className="text-[12.5px] text-muted">No employees yet.</div>}</div>
        </Card>
        {isHR() ? <Card title="Payroll" action={<MoreLink to="hr-payroll">Open payroll</MoreLink>}>
          {run ? <div className="text-[12.5px]" data-dash-payroll=""><div className="font-display text-[17px] font-semibold num">{inr(run.net || 0)}</div><div className="text-muted">Net pay · {fmtMY(run.month)} · {run.employees || 0} employees</div><div className="mt-2"><Pill tone={run.step >= 5 ? 'good' : 'warn'}>{run.step >= 5 ? 'Salaries paid' : `Next: ${PAY_STEPS[run.step][0].toLowerCase()}`}</Pill></div>{run.excluded ? <div className="text-[11.5px] x-warn mt-2">{run.excluded} employee(s) left out: no salary information</div> : null}</div>
            : <div className="text-[12.5px] text-muted">No payroll run yet.</div>}
        </Card> : null}
      </div>
      <div className="grid lg:grid-cols-3 gap-3 mt-3">
        <Card title="Waiting for approval" className="lg:col-span-2" action={<MoreLink to="hr-leave">View all</MoreLink>}>
          <ul className="divide-y divide-line -my-1">{approvals.length ? approvals.map(a => <li key={a.k} className="flex items-center gap-3 py-2"><Avatar name={a.n} /><div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold">{a.n} · <span className="font-medium text-muted">{a.t}</span></div><div className="text-[11.5px] text-muted">{a.d}</div></div><button type="button" className="icon-btn" aria-label="Approve" onClick={a.ok}><Icon name="check" className="w-3.5 h-3.5" /></button><button type="button" className="icon-btn" aria-label="Reject" onClick={a.no}><Icon name="x" className="w-3.5 h-3.5" /></button></li>) : <li className="py-6 text-center text-muted text-[12.5px]">Nothing is waiting for you.</li>}</ul>
        </Card>
        <div className="flex flex-col gap-3">
          <Card title="Away today"><div className="flex flex-col gap-2.5">{away.length ? away.map(l => <div key={l.id} className="flex items-center gap-3"><Avatar name={l.name} className="w-7 h-7 text-[10px]" /><div className="text-[12.5px]"><div className="font-semibold">{l.name}</div><div className="text-[11.5px] text-muted">{`${l.type}${l.halfDay ? ' (half day)' : ''}${l.to > TODAY ? ` · back ${fmtD(addDays(l.to, 1))}` : ''}`}</div></div></div>) : <div className="text-[12.5px] text-muted">Nobody is on leave today.</div>}</div></Card>
          <Celebrations />
          <Card title="Coming up" sub="The next 30 days"><div className="flex flex-col gap-2.5 text-[12.5px]" data-coming="">{coming.length ? null : <div className="text-muted">Nothing in the next 30 days.</div>}{coming.slice(0, 10).map((x, i) => <div key={i} className="flex items-center gap-3"><span className="w-7 h-7 rounded-[8px] grid place-items-center bg-acc/10 text-acc"><Icon name={COMING[x.kind] || 'calendar'} className="w-3.5 h-3.5" /></span><span className="flex-1 min-w-0"><span className="block font-semibold">{x.name || x.text}</span>{x.name ? <span className="block text-[11.5px] text-muted">{x.kind === 'anniversary' ? `Work anniversary · ${x.text}` : x.text}</span> : null}</span><span className="text-muted text-[11.5px] whitespace-nowrap">{`${dowOf(x.date)} ${fmtD(x.date)}`}</span></div>)}{coming.length > 10 ? <div className="text-[11.5px] text-muted">{`and ${coming.length - 10} more`}</div> : null}</div></Card>
        </div>
      </div>
      <div className="mt-3">
        <Card title="Reminders" sub="Built from approvals, probation, exits, payroll and dates. “Send reminder” notifies the people who have to act, in the app.">
          {R.length ? <ul className="divide-y divide-line -my-1">{R.map((r, i) => { const [ic, c, t, sub, href] = r; return <li key={i} className="flex flex-wrap items-center gap-3 py-2"><Tile icon={ic} color={c} size="w-8 h-8" iconClass="w-4 h-4" /><div className="flex-1 min-w-[200px]"><div className="text-[12.5px] font-semibold">{t}</div><div className="text-[11.5px] text-muted">{sub}</div></div><MoreLink to={href}>Open</MoreLink>{canRemind(r) ? <Button kind="s !h-7" icon="bell-ring" onClick={() => remind(r)}>Send reminder</Button> : null}</li>; })}</ul> : <div className="text-[12.5px] text-muted">Nothing needs a reminder today.</div>}
        </Card>
      </div>
    </>
  );
}
