import { Link } from 'react-router-dom';
import { useStore, update, notify } from '../../store/store.js';
import { canApproveFor, isHR } from '../../utils/hr.js';
import { canApproveCorr } from '../../utils/attendance.js';
import { reminders } from '../../utils/reminders.js';
import { fmtD } from '../../utils/format.js';
import { toast } from '../../utils/ui.js';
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
import { leaveAct } from '../Leave/leaveActions.js';
import { corrAct } from '../Attendance/AttendancePage.jsx';

const PARTS = [[41, 'var(--good)', 'Present'], [4, 'var(--warn)', 'On leave'], [3, 'var(--info)', 'Work from home']];
const DEPTS = [['Sales', 18], ['Support', 9], ['Engineering', 8], ['Operations & warehouse', 7], ['Finance & admin', 6]];

function Donut() {
  const C = 2 * Math.PI * 52; let off = 0;
  const arcs = PARTS.map(([n, c]) => { const len = n / 48 * C; const el = <circle key={c} r="52" cx="70" cy="70" fill="none" stroke={`rgb(${c})`} strokeWidth="16" strokeDasharray={`${len - 2} ${C}`} strokeDashoffset={-off} transform="rotate(-90 70 70)" />; off += len; return el; });
  return (
    <div className="flex flex-wrap items-center gap-6">
      <svg viewBox="0 0 140 140" className="w-36 h-36" role="img" aria-label="41 present, 4 on leave, 3 working from home">{arcs}<text x="70" y="68" textAnchor="middle" className="fill-current font-display" fontSize="24" fontWeight="600">41</text><text x="70" y="86" textAnchor="middle" fill="rgb(var(--muted))" fontSize="10">of 48 in</text></svg>
      <ul className="flex flex-col gap-2.5 text-[12.5px]">{PARTS.map(([n, c, l]) => <li key={l} className="flex items-center gap-2.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: `rgb(${c})` }} /><span className="w-28">{l}</span><b className="num">{n}</b></li>)}<li className="text-[11.5px] text-muted pt-1">Late check-ins: 5 · Not checked in: 0</li></ul>
    </div>
  );
}

export default function DashboardPage() {
  const { db } = useStore();
  const approvals = [
    ...db.leaves.filter(l => l.status === 'Pending' && canApproveFor(l.name)).map(l => ({ k: l.id, n: l.name, t: l.type, d: `${fmtD(l.from)}${l.to !== l.from ? ' – ' + fmtD(l.to) : ''} · ${l.reason}`, ok: () => leaveAct(l.id, 'Approved'), no: () => leaveAct(l.id, 'Rejected') })),
    ...db.corrections.filter(c => c.status === 'Pending' && canApproveCorr(c.name)).map(c => ({ k: c.id, n: c.name, t: 'Attendance fix', d: `${c.type} on ${fmtD(c.date)}`, ok: () => corrAct(c, 'Approved'), no: () => corrAct(c, 'Rejected') }))
  ];
  const R = reminders();
  const remind = r => { update(d => notify(d, 'bell-ring', `Reminder sent: ${r[2]}`)); toast('Reminder sent by email and in the app'); };
  const exportIt = () => { downloadCSV('people-overview.csv', [['Measure', 'Value'], ['Headcount', 48], ['Present today', 41], ['On leave today', 4], ['Pending approvals', approvals.length], ...DEPTS.map(([d, n]) => ['Headcount · ' + d, n])]); toast('Downloaded people-overview.csv'); };

  return (
    <>
      <PageHead title="People overview" sub="48 employees across Hyderabad, Bengaluru, Chennai and Pune">
        <Button icon="download" onClick={exportIt}>Export</Button>
        {isHR() ? <Link to="/hr-employees/new" className="btn btn-p"><Icon name="user-plus" />Add employee</Link> : null}
      </PageHead>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <Kpi n={0} label="Headcount" value="48" delta="+3" good icon="users" vals={[42, 43, 43, 44, 45, 45, 48]} note="this quarter" />
        <Kpi n={1} label="Present today" value="41" delta="85%" good icon="user-check" vals={[39, 42, 40, 43, 41, 44, 41]} note="attendance" />
        <Kpi n={2} label="On leave today" value="4" delta="+1" good={false} icon="plane" note="vs yesterday" />
        <Kpi n={3} label="Pending approvals" value={String(approvals.length)} delta={approvals.length ? 'needs action' : 'all clear'} good={!approvals.length} icon="inbox" note="" />
      </div>
      <div className="grid lg:grid-cols-3 gap-3 mt-3">
        <Card title="Attendance today" sub="Updated 2:14 PM from web and mobile check-ins" action={<MoreLink to="hr-attendance">Details</MoreLink>}><Donut /></Card>
        <Card title="Headcount by department" action={<MoreLink to="hr-org">Org chart</MoreLink>}>
          <div className="flex flex-col gap-3">{DEPTS.map(([d, n]) => <div key={d}><div className="flex justify-between text-[12.5px] mb-1"><span className="font-semibold">{d}</span><span className="num text-muted">{n}</span></div><Progress pct={n / 18 * 100} /></div>)}</div>
        </Card>
        <Card title="November payroll" action={<MoreLink to="hr-payroll">Open payroll</MoreLink>}>
          <div className="flex items-center justify-between"><div><div className="font-display text-[21px] font-semibold num">₹24,02,350</div><div className="text-[11.5px] text-muted">net pay · 48 employees</div></div><Pill tone="warn">In review</Pill></div>
          <ol className="mt-3 flex flex-col gap-2 text-[12.5px]">{[['Attendance locked', 1], ['Incentives added', 1], ['HR review', 0], ['Finance approval', -1], ['Bank transfer · 30 Nov', -1]].map(([s, d]) => <li key={s} className="flex items-center gap-2.5">{d === 1 ? <Icon name="circle-check" className="w-4 h-4 x-good" /> : d === 0 ? <Icon name="circle-dot" className="w-4 h-4 text-acc" /> : <Icon name="circle" className="w-4 h-4 text-muted" />}<span className={d === -1 ? 'text-muted' : 'font-semibold'}>{s}</span></li>)}</ol>
        </Card>
      </div>
      <div className="grid lg:grid-cols-3 gap-3 mt-3">
        <Card title="Waiting for approval" className="lg:col-span-2" action={<MoreLink to="hr-leave">View all</MoreLink>}>
          <ul className="divide-y divide-line -my-1">{approvals.length ? approvals.map(a => <li key={a.k} className="flex items-center gap-3 py-2"><Avatar name={a.n} /><div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold">{a.n} · <span className="font-medium text-muted">{a.t}</span></div><div className="text-[11.5px] text-muted">{a.d}</div></div><button type="button" className="icon-btn" aria-label="Approve" onClick={a.ok}><Icon name="check" className="w-3.5 h-3.5" /></button><button type="button" className="icon-btn" aria-label="Reject" onClick={a.no}><Icon name="x" className="w-3.5 h-3.5" /></button></li>) : <li className="py-6 text-center text-muted text-[12.5px]">Nothing is waiting for you.</li>}</ul>
        </Card>
        <div className="flex flex-col gap-3">
          <Card title="Away today"><div className="flex flex-col gap-2.5">{[['Arjun Reddy', 'Earned leave · back 23 Nov'], ['Deepa M', 'Sick leave'], ['Anjali Das', 'Half day (afternoon)'], ['Vikram Joshi', 'Work from home']].map(([n, s]) => <div key={n} className="flex items-center gap-3"><Avatar name={n} className="w-7 h-7 text-[10px]" /><div className="text-[12.5px]"><div className="font-semibold">{n}</div><div className="text-[11.5px] text-muted">{s}</div></div></div>)}</div></Card>
          <Card title="Coming up"><div className="flex flex-col gap-2.5 text-[12.5px]">{[['cake', 'Neha Gupta’s birthday', 'Sat 21 Nov'], ['calendar-days', 'Guru Nanak Jayanti (optional)', 'Tue 24 Nov'], ['award', 'Fatima Shaikh · 7 years', 'Mon 30 Nov']].map(([ic, a, b]) => <div key={a} className="flex items-center gap-3"><span className="w-7 h-7 rounded-[8px] grid place-items-center bg-acc/10 text-acc"><Icon name={ic} className="w-3.5 h-3.5" /></span><span className="flex-1 font-semibold">{a}</span><span className="text-muted text-[11.5px]">{b}</span></div>)}</div></Card>
        </div>
      </div>
      <div className="mt-3">
        <Card title="Automated reminders" sub="Built from approvals, probation, onboarding, exits, reviews, payroll and dates. Sent every morning at 9 AM by email and in the app.">
          {R.length ? <ul className="divide-y divide-line -my-1">{R.map((r, i) => { const [ic, c, t, sub, href] = r; return <li key={i} className="flex flex-wrap items-center gap-3 py-2"><Tile icon={ic} color={c} size="w-8 h-8" iconClass="w-4 h-4" /><div className="flex-1 min-w-[200px]"><div className="text-[12.5px] font-semibold">{t}</div><div className="text-[11.5px] text-muted">{sub}</div></div><MoreLink to={href}>Open</MoreLink><Button kind="s !h-7" icon="bell-ring" onClick={() => remind(r)}>Send reminder</Button></li>; })}</ul> : <div className="text-[12.5px] text-muted">Nothing needs a reminder today.</div>}
        </Card>
      </div>
    </>
  );
}
