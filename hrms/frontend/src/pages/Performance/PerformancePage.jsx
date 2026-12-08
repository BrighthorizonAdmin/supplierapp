import { useStore, getUser } from '../../store/store.js';
import { managerApi, performanceApi } from '../../api/services.js';
import { act } from '../../utils/act.js';
import { canApproveFor, inScope, isHR } from '../../utils/hr.js';
import { ST_TONE } from '../../data/constants.js';
import { fmtD, fmtDY } from '../../utils/format.js';
import { openModal, toast, useUiKey } from '../../utils/ui.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Avatar, { PersonCell } from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import { Progress, SecLabel, StatRow, Stars } from '../../components/common/misc.jsx';
import { GoalModal, SelfReviewModal, MgrReviewModal, ReviewViewModal, CycleModal, PipModal, PipCheckinModal, PipCloseModal, DevModal } from '../../components/modals/PerformanceModals.jsx';

// PATCH / DELETE /api/manager/performance/goals/:id: the manager (or HR / Admin) of the goal's owner.
// your own goal: PATCH /api/performance/goals/:id; a team member's: the manager API
const setProg = (g, v) => act(() => (g.name === getUser().name ? performanceApi.goalProgress(g.id, +v) : managerApi.updateGoal(g.id, { progress: +v })), { reload: ['performance'] });
const delGoal = g => act(() => managerApi.removeGoal(g.id), { reload: ['performance'], ok: 'Goal removed' });
const setDev = (id, v) => act(() => performanceApi.developmentStatus(id, v), { reload: ['performance'] });

function Goals({ db, people, canEdit }) {
  const gs = db.goals.filter(g => people.includes(g.name)), by = people.filter(n => gs.some(g => g.name === n));
  if (!by.length) return <div className="panel"><EmptyRow>No goals yet.</EmptyRow></div>;
  return (
    <div className="grid lg:grid-cols-2 gap-3">{by.map(n => {
      const mine = gs.filter(g => g.name === n), w = mine.reduce((a, g) => a + g.weight, 0), score = Math.round(mine.reduce((a, g) => a + g.prog * g.weight, 0) / Math.max(1, w));
      return (
        <Card key={n} title={<span className="inline-flex items-center gap-2"><Avatar name={n} className="w-6 h-6 text-[9px]" />{n}</span>} sub={`Weighted progress ${score}%`} action={canEdit(n) ? <IconButton icon="plus" label={'Add goal for ' + n} onClick={() => openModal(<GoalModal name={n} />)} /> : null}>
          <ul className="flex flex-col gap-3">{mine.map(g => <li key={g.id}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0"><div className="text-[12.5px] font-semibold">{g.title}</div><div className="text-[11.5px] text-muted">{`${g.kpi} · target ${g.target} · weight ${g.weight}% · due ${fmtD(g.due)}`}</div></div>
              <div className="flex items-center gap-1 shrink-0">
                {canEdit(n) ? <><label className="sr-only" htmlFor={`gp-${g.id}`}>Progress</label><select id={`gp-${g.id}`} className="field !h-7 !w-[78px] text-[12px] num" value={Math.round(g.prog / 10) * 10} onChange={ev => setProg(g, +ev.target.value)}>{Array.from({ length: 11 }, (_, i) => i * 10).map(v => <option key={v} value={v}>{`${v}%`}</option>)}</select></> : <span className="text-[12px] font-semibold num">{`${g.prog}%`}</span>}
                {canApproveFor(n) ? <IconButton icon="trash-2" label="Remove goal" onClick={() => delGoal(g)} /> : null}
              </div>
            </div>
            <div className="mt-1.5"><Progress pct={g.prog} className={g.prog >= 70 ? 'bg-good' : g.prog >= 40 ? 'bg-acc' : 'bg-warn'} /></div>
          </li>)}</ul>
          {w !== 100 ? <p className="text-[11px] x-warn mt-3">{`Weights add up to ${w}%, not 100%.`}</p> : null}
        </Card>);
    })}</div>
  );
}

function Reviews({ db, people, cyc, me }) {
  // the server creates a review record on the first self-assessment or manager review; until then the cycle shows a placeholder row
  const saved = db.reviews.filter(r => r.cycle === cyc && people.includes(r.name));
  const open = people.filter(n => (n === me || canApproveFor(n)) && !saved.some(r => r.name === n)).map(n => ({ id: `new:${n}`, name: n, cycle: cyc, status: 'Self-assessment', selfR: 0, mgrR: 0, selfT: '', mgrT: '' }));
  const rs = [...saved, ...open];
  const act = r => r.name === me && r.status === 'Self-assessment' ? <Button kind="p !h-7" icon="pencil" onClick={() => openModal(<SelfReviewModal r={r} />)}>Write self-assessment</Button>
    : canApproveFor(r.name) && r.status === 'Manager review' ? <Button kind="p !h-7" icon="clipboard-check" onClick={() => openModal(<MgrReviewModal r={r} />)}>Review</Button>
    : r.status !== 'Self-assessment' ? <Button kind="s !h-7" onClick={() => openModal(<ReviewViewModal r={r} />)}>View</Button>
    : <span className="text-[11.5px] text-muted">Waiting for self-assessment</span>;
  return (
    <Card title={`${cyc} review cycle`} flush sub="Employee self-assessment first, then the reporting manager" action={isHR() ? <Button icon="refresh-cw" onClick={() => openModal(<CycleModal />)}>Start new cycle</Button> : null}>
      {rs.length ? <Table cols={['Employee', 'Self rating', 'Manager rating', 'Status', '']}>
        {rs.map(r => <tr key={r.id}><Td><PersonCell name={r.name} /></Td><Td><Stars n={r.selfR} /></Td><Td><Stars n={r.mgrR} /></Td><Td><Pill tone={r.status === 'Completed' ? 'good' : r.status === 'Manager review' ? 'info' : 'warn'}>{r.status}</Pill></Td><Td>{act(r)}</Td></tr>)}
      </Table> : <EmptyRow>No reviews in this cycle for you.</EmptyRow>}
    </Card>
  );
}

function History({ db, people }) {
  const rs = db.reviews.filter(r => r.status === 'Completed' && people.includes(r.name)).sort((a, b) => a.name.localeCompare(b.name) || b.cycle.localeCompare(a.cycle));
  return (
    <Card title="Review history" flush>
      {rs.length ? <Table cols={['Employee', 'Cycle', 'Self', 'Manager', 'Manager comment']}>
        {rs.map(r => <tr key={r.id} className="cursor-pointer hover:bg-ink/[.02]" onClick={() => openModal(<ReviewViewModal r={r} />)}><Td><PersonCell name={r.name} /></Td><Td className="whitespace-nowrap">{r.cycle}</Td><Td><Stars n={r.selfR} /></Td><Td><Stars n={r.mgrR} /></Td><Td><span className="text-muted">{r.mgrT}</span></Td></tr>)}
      </Table> : <EmptyRow>No completed reviews yet.</EmptyRow>}
    </Card>
  );
}

// 5.7: improvement plans and development actions
function Development({ db, people, me, role }) {
  const pips = db.pips.filter(p => people.includes(p.name) && (isHR() || canApproveFor(p.name) || p.name === me));
  const devs = db.devs.filter(d => people.includes(d.name));
  const lead = isHR() || role === 'manager';
  return (
    <div className="grid xl:grid-cols-[1.2fr_1fr] gap-3 items-start">
      <Card title="Performance improvement plans" sub="Visible only to the employee, their managers and HR" action={lead ? <Button icon="plus" onClick={() => openModal(<PipModal />)}>Start a plan</Button> : null}>
        {pips.length ? <div className="flex flex-col gap-3">{pips.map(p => (
          <div key={p.id} className="rounded-[12px] p-4 shadow-[0_0_0_1px_var(--hair)]">
            <div className="flex items-start gap-3"><Avatar name={p.name} className="w-9 h-9 text-[11px]" /><div className="flex-1 min-w-0"><div className="font-semibold text-[13px]">{p.name}</div><div className="text-[11.5px] text-muted">{`${fmtD(p.start)} – ${fmtDY(p.end)}`}</div></div><Pill tone={ST_TONE[p.status] || 'neu'}>{p.status}</Pill></div>
            <p className="text-[12.5px] mt-2">{p.reason}</p>
            <ul className="mt-2 flex flex-col gap-1 text-[12.5px]">{p.actions.map((a, i) => <li key={i} className="flex gap-2"><Icon name="circle-check" className="w-3.5 h-3.5 text-muted mt-0.5 shrink-0" />{a}</li>)}</ul>
            {p.checkins.length ? <div className="mt-3"><SecLabel>Check-ins</SecLabel>{p.checkins.map((k, i) => <div key={i} className="text-[12px] py-1"><b className="font-semibold">{fmtD(k.date)}</b>{` · ${k.by}: ${k.note}`}</div>)}</div> : null}
            {p.status === 'Active' && canApproveFor(p.name) ? <div className="flex gap-2 mt-3"><Button kind="s !h-7" icon="message-square" onClick={() => openModal(<PipCheckinModal id={p.id} />)}>Add check-in</Button><Button kind="s !h-7" icon="flag" onClick={() => openModal(<PipCloseModal id={p.id} />)}>Close plan</Button></div> : null}
          </div>))}</div> : <div className="text-[12.5px] text-muted">No improvement plans.</div>}
      </Card>
      <Card title="Development actions" flush action={<Button icon="plus" onClick={() => openModal(<DevModal />)}>Add</Button>}>
        {devs.length ? <Table cols={['Employee', 'Action', 'Due', 'Status']}>
          {devs.map(d => <tr key={d.id}><Td><PersonCell name={d.name} /></Td><Td><div className="font-medium">{d.action}</div><div className="text-[11px] text-muted">{d.kind}</div></Td><Td className="num text-muted whitespace-nowrap">{fmtD(d.due)}</Td>
            <Td>{d.name === me || canApproveFor(d.name) ? <select className="field !h-7 !w-32 text-[12px]" aria-label="Status" value={d.status} onChange={ev => setDev(d.id, ev.target.value)}>{['Planned', 'In progress', 'Done'].map(s => <option key={s}>{s}</option>)}</select> : <Pill tone={ST_TONE[d.status]}>{d.status}</Pill>}</Td></tr>)}
        </Table> : <EmptyRow>No development actions.</EmptyRow>}
      </Card>
    </div>
  );
}

export default function PerformancePage() {
  const { db, user, role } = useStore();
  const [tab, setTab] = useUiKey('perf-tab', 'Goals');
  const cyc = db.settings.cycle, me = user.name;
  const people = db.emp.filter(e => e.st !== 'Exited' && inScope(e.name)).map(e => e.name);
  const canEdit = n => n === me || canApproveFor(n); // own goals (PATCH /api/performance/goals/:id) and the team's (manager API)
  const goals = db.goals.filter(g => people.includes(g.name));
  const due = s => db.reviews.filter(r => r.cycle === cyc && people.includes(r.name) && r.status === s).length;
  return (
    <>
      <PageHead title="Performance" sub="Quarterly goals with KPIs and weights, self-assessment, manager feedback and history.">
        <Seg uiKey="perf-tab" options={['Goals', 'Reviews', 'History', 'Development']} value={tab} onChange={setTab} />
        <Button kind="p" icon="target" onClick={() => openModal(<GoalModal name={me} />)}>Add goal</Button>
      </PageHead>
      <StatRow items={[
        ['Goals tracked', goals.length],
        ['Average progress', Math.round(goals.reduce((a, g, _, arr) => a + g.prog / arr.length, 0)) + '%'],
        [`Self-assessments due · ${cyc}`, due('Self-assessment')],
        ['Manager reviews due', due('Manager review')]
      ]} />
      {tab === 'Goals' ? <Goals db={db} people={people} canEdit={canEdit} />
        : tab === 'Reviews' ? <Reviews db={db} people={people} cyc={cyc} me={me} />
        : tab === 'Development' ? <Development db={db} people={people} me={me} role={role} />
        : <History db={db} people={people} />}
    </>
  );
}
