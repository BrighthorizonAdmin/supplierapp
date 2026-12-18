import { useEffect } from 'react';
import { useStore, getUser } from '../../store/store.js';
import { reload } from '../../store/sync.js';
import { managerApi, performanceApi } from '../../api/services.js';
import { act } from '../../utils/act.js';
import { canApproveFor, inScope, isHR } from '../../utils/hr.js';
import { fmtD } from '../../utils/format.js';
import { openModal, useUiKey } from '../../utils/ui.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Avatar, { PersonCell } from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import { Progress, SecLabel, StatRow, Stars } from '../../components/common/misc.jsx';
import { GoalModal, GoalEditModal, SelfReviewModal, MgrReviewModal, ReviewViewModal, AssignReviewerModal, CycleModal, PipModal, PipCheckinModal, PipCloseModal, DevModal } from '../../components/modals/PerformanceModals.jsx';

// Performance (HR-037 goals, HR-038 review cycles, HR-039 improvement plans and development actions).
// Everything shown comes from the server (loadPerformance in store/sync.js); every action calls the API and reloads.
const ownGoal = g => g.name === getUser().name;
const setProg = (g, v) => act(() => (ownGoal(g) ? performanceApi.updateGoal(g.id, { progress: +v }) : managerApi.updateGoal(g.id, { progress: +v })), { reload: ['performance'] });
const delGoal = g => act(() => (ownGoal(g) ? performanceApi.removeGoal(g.id) : managerApi.removeGoal(g.id)), { reload: ['performance'] });
const setDev = (id, v) => act(() => performanceApi.developmentStatus(id, v), { reload: ['performance'] });
const REV_TONE = { Completed: 'good', 'Manager review': 'info', 'Self-assessment': 'warn' };

function Goals({ db, people, canEdit, quarter }) {
  const gs = db.goals.filter(g => people.includes(g.name) && (!quarter || g.quarter === quarter));
  const groups = [...new Set(gs.map(g => `${g.name}|${g.quarter}`))].sort();
  if (!groups.length) return <div className="panel"><EmptyRow>{quarter ? `No goals for ${quarter}.` : 'No goals yet. Add one with “Add goal”.'}</EmptyRow></div>;
  return (
    <div className="grid lg:grid-cols-2 gap-3">{groups.map(k => {
      const [n, q] = k.split('|'), mine = gs.filter(g => g.name === n && g.quarter === q);
      const sum = (db.goalSummaries || []).find(s => s.name === n && s.quarter === q) || {};
      const w = sum.weightTotal ?? mine.reduce((a, g) => a + g.weight, 0), score = sum.weightedProgress ?? 0;
      return (
        <Card key={k} title={<span className="inline-flex items-center gap-2"><Avatar name={n} className="w-6 h-6 text-[9px]" />{n}<span className="text-[11.5px] text-muted font-normal">{q}</span></span>} sub={`Weighted progress ${score}% · weights ${w}%`}
          action={canEdit(n) ? <IconButton icon="plus" label={`Add goal for ${n} in ${q}`} onClick={() => openModal(<GoalModal name={n} quarter={q} />)} /> : null}>
          {/* HR-037: the weights of a person's goals for a quarter should total 100% */}
          {w !== 100 ? <div className="mb-3 rounded-[10px] t-warn p-2 text-[12px]" data-goal-weights={k}>{`Weights total ${w}%: ${w < 100 ? `${100 - w}% still to assign` : 'over 100%'}. They should add up to 100%.`}</div> : null}
          <ul className="flex flex-col gap-3" data-goal-group={k}>{mine.map(g => <li key={g.id} data-goal={g.id}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0"><div className="text-[12.5px] font-semibold">{g.title}{g.status === 'Completed' ? <> <Pill tone="good">Completed</Pill></> : null}</div><div className="text-[11.5px] text-muted">{[g.kpi, g.target && `target ${g.target}`, `weight ${g.weight}%`, g.due && `due ${fmtD(g.due)}`].filter(Boolean).join(' · ')}</div></div>
              <div className="flex items-center gap-1 shrink-0">
                {canEdit(n) ? <><label className="sr-only" htmlFor={`gp-${g.id}`}>Progress</label><select id={`gp-${g.id}`} className="field !h-7 !w-[78px] text-[12px] num" value={Math.round(g.prog / 10) * 10} onChange={ev => setProg(g, +ev.target.value)}>{Array.from({ length: 11 }, (_, i) => i * 10).map(v => <option key={v} value={v}>{v}%</option>)}</select>
                  {/* HR-037: on a goal the manager set, the employee updates progress only */}{ownGoal(g) && !g.setBySelf ? null : <IconButton icon="pencil" label={`Edit goal ${g.title}`} onClick={() => openModal(<GoalEditModal id={g.id} />)} />}</> : <span className="num text-[12px]">{g.prog}%</span>}
                {canApproveFor(n) || (ownGoal(g) && g.setBySelf) ? <IconButton icon="trash-2" label={`Remove goal ${g.title}`} onClick={() => delGoal(g)} /> : null}
              </div>
            </div>
            <div className="mt-1.5"><Progress pct={g.prog} className={g.prog >= 70 ? 'bg-good' : g.prog >= 40 ? 'bg-acc' : 'bg-warn'} /></div>
          </li>)}</ul>
          {w !== 100 ? <p className="text-[11px] x-warn mt-3" data-weights={w}>{`Weights for ${q} add up to ${w}%, not 100%.`}</p> : null}
        </Card>);
    })}</div>
  );
}

function Reviews({ db, people, cyc, setCyc, me }) {
  const cycles = db.perfCycles || [];
  const [st, setSt] = useUiKey('perf-rev-st', '');
  const rs = db.reviews.filter(r => r.cycle === cyc && people.includes(r.name) && (!st || r.status === st)).sort((a, b) => a.name.localeCompare(b.name));
  const cinfo = cycles.find(c => c.name === cyc);
  const action = r => r.name === me && r.status === 'Self-assessment' ? <Button kind="p !h-7" icon="pencil" onClick={() => openModal(<SelfReviewModal id={r.id} />)}>Write self-assessment</Button>
    : (canApproveFor(r.name) || (r.reviewer && r.reviewer === me)) && r.name !== me && r.status === 'Manager review' ? <Button kind="p !h-7" icon="clipboard-check" onClick={() => openModal(<MgrReviewModal id={r.id} />)}>Review</Button>
    : isHR() && !r.reviewer && r.status !== 'Completed' && r.name !== me ? <Button kind="s !h-7" icon="user-plus" data-assign-reviewer={r.id} onClick={() => openModal(<AssignReviewerModal id={r.id} />)}>Assign reviewer</Button>
    : <Button kind="s !h-7" onClick={() => openModal(<ReviewViewModal id={r.id} />)}>View</Button>;
  return (
    <Card title={cyc ? `${cyc} review cycle` : 'Review cycles'} flush sub={cinfo ? `${cinfo.completed} of ${cinfo.total} completed (${cinfo.pct}%)${cinfo.noReviewer ? ` · ${cinfo.noReviewer} without a manager to review them (HR reviews, or assign someone)` : ''} · self-assessment first, then the reviewer` : 'Self-assessment first, then the reviewer'}
      action={<div className="flex items-center gap-2">
        {cycles.length ? <select aria-label="Cycle" className="field !h-8 !w-auto text-[12.5px]" value={cyc || ''} onChange={ev => setCyc(ev.target.value)}>{cycles.map(c => <option key={c.name}>{c.name}</option>)}</select> : null}
        <select aria-label="Status" className="field !h-8 !w-auto text-[12.5px]" value={st} onChange={ev => setSt(ev.target.value)}><option value="">All statuses</option>{['Self-assessment', 'Manager review', 'Completed'].map(s => <option key={s}>{s}</option>)}</select>
        {isHR() ? <Button icon="refresh-cw" onClick={() => openModal(<CycleModal />)}>Start new cycle</Button> : null}
      </div>}>
      {!cyc ? <EmptyRow>No review cycle has been started yet.{isHR() ? ' Start one with “Start new cycle”.' : ''}</EmptyRow>
        : rs.length ? <Table cols={['Employee', 'Reviewer', 'Self rating', 'Manager rating', 'Status', '']}>
          {rs.map(r => <tr key={r.id} data-review={r.id}><Td><PersonCell name={r.name} /></Td><Td className="whitespace-nowrap text-muted">{r.reviewer || 'HR'}</Td><Td><Stars n={r.selfR} /></Td><Td><Stars n={r.mgrR} /></Td><Td><Pill tone={REV_TONE[r.status] || 'neu'}>{r.status}</Pill></Td><Td>{action(r)}</Td></tr>)}
        </Table> : <EmptyRow>No reviews in this cycle for you{st ? ` with status ${st}` : ''}.</EmptyRow>}
    </Card>
  );
}

function History({ db, people }) {
  const rs = db.reviews.filter(r => r.status === 'Completed' && people.includes(r.name)).sort((a, b) => a.name.localeCompare(b.name) || b.cycle.localeCompare(a.cycle));
  return (
    <Card title="Review history" flush sub="Completed reviews; click one to see the self-assessment, the review and every step">
      {rs.length ? <Table cols={['Employee', 'Cycle', 'Self', 'Manager', 'Reviewed by', 'Manager comment']}>
        {rs.map(r => <tr key={r.id} className="cursor-pointer hover:bg-ink/[.02]" onClick={() => openModal(<ReviewViewModal id={r.id} />)}><Td><PersonCell name={r.name} /></Td><Td className="whitespace-nowrap">{r.cycle}</Td><Td><Stars n={r.selfR} /></Td><Td><Stars n={r.mgrR} /></Td><Td className="whitespace-nowrap text-muted">{r.reviewedBy || '—'}</Td><Td><span className="line-clamp-2 text-muted">{r.mgrT}</span></Td></tr>)}
      </Table> : <EmptyRow>No completed reviews yet.</EmptyRow>}
    </Card>
  );
}

function Development({ db, people, me, role }) {
  const pips = db.pips.filter(p => people.includes(p.name) && (isHR() || canApproveFor(p.name) || p.name === me));
  const devs = db.devs.filter(d => people.includes(d.name));
  const lead = isHR() || role === 'manager';
  return (
    <div className="grid xl:grid-cols-[1.2fr_1fr] gap-3 items-start">
      <Card title="Performance improvement plans" sub="Visible only to the employee, their managers and HR" action={lead ? <Button icon="plus" onClick={() => openModal(<PipModal />)}>Start a plan</Button> : null}>
        {pips.length ? <div className="flex flex-col gap-3">{pips.map(p => (
          <div key={p.id} className="rounded-[12px] p-4 shadow-[0_0_0_1px_var(--hair)]" data-pip={p.id}>
            <div className="flex items-start gap-3"><Avatar name={p.name} className="w-9 h-9 text-[11px]" /><div className="flex-1 min-w-0"><div className="font-semibold text-[13px]">{p.name}</div><div className="text-[11.5px] text-muted">{`${fmtD(p.start)} – ${fmtD(p.end)}${p.by ? ` · started by ${p.by}` : ''}`}</div></div><Pill tone={p.status === 'Active' ? 'warn' : p.status === 'Completed' ? 'good' : 'bad'}>{p.status}</Pill></div>
            <p className="text-[12.5px] mt-2">{p.reason}</p>
            <ul className="mt-2 flex flex-col gap-1 text-[12.5px]">{p.actions.map((a, i) => <li key={i} className="flex gap-2"><Icon name="circle-check" className="w-3.5 h-3.5 text-muted mt-0.5 shrink-0" />{a}</li>)}</ul>
            {p.checkins.length ? <div className="mt-3"><SecLabel>Check-ins</SecLabel>{p.checkins.map((k, i) => <div key={i} className="text-[12px] py-1"><b className="font-semibold">{fmtD(k.date)}</b>{` · ${k.by}: ${k.note}`}</div>)}</div> : null}
            {p.status === 'Active' && canApproveFor(p.name) ? <div className="flex gap-2 mt-3"><Button kind="s !h-7" icon="message-square" onClick={() => openModal(<PipCheckinModal id={p.id} />)}>Add check-in</Button><Button kind="s !h-7" icon="flag" onClick={() => openModal(<PipCloseModal id={p.id} />)}>Record outcome</Button></div> : null}
          </div>))}</div> : <div className="text-[12.5px] text-muted">No improvement plans.</div>}
      </Card>
      <Card title="Development actions" flush action={<Button icon="plus" onClick={() => openModal(<DevModal />)}>Add</Button>}>
        {devs.length ? <Table cols={['Employee', 'Action', 'Due', 'Status']}>
          {devs.map(d => <tr key={d.id} data-dev={d.id}><Td><PersonCell name={d.name} /></Td><Td><div className="font-medium">{d.action}</div><div className="text-[11px] text-muted">{d.kind}</div></Td><Td className="num text-muted whitespace-nowrap">{fmtD(d.due)}</Td>
            <Td>{d.name === me || canApproveFor(d.name) ? <select className="field !h-7 !w-32 text-[12px]" aria-label="Status" value={d.status} data-dev-status={d.id} onChange={ev => setDev(d.id, ev.target.value)}>{/* HR-039: an action someone else assigned is dropped by them, HR or Admin, not by the employee */}{['Planned', 'In progress', 'Done', ...(d.name === me && d.by && d.by !== me && d.status !== 'Dropped' ? [] : ['Dropped'])].map(s => <option key={s}>{s}</option>)}</select> : <Pill tone="neu">{d.status}</Pill>}</Td></tr>)}
        </Table> : <EmptyRow>No development actions.</EmptyRow>}
      </Card>
    </div>
  );
}

export default function PerformancePage() {
  const { db, user, role, loading } = useStore();
  const [tab, setTab] = useUiKey('perf-tab', 'Goals');
  useEffect(() => { reload('performance'); }, []);
  const [cycSel, setCyc] = useUiKey('perf-cycle', '');
  const [quarter, setQuarter] = useUiKey('perf-quarter', '');
  const cyc = cycSel || db.settings.cycle || '', me = user.name;
  const people = db.emp.filter(e => e.st !== 'Exited' && inScope(e.name)).map(e => e.name);
  const canEdit = n => n === me || canApproveFor(n);
  const goals = db.goals.filter(g => people.includes(g.name) && (!quarter || g.quarter === quarter));
  const quarters = [...new Set(db.goals.map(g => g.quarter).filter(Boolean))].sort();
  const due = s => db.reviews.filter(r => r.cycle === cyc && people.includes(r.name) && r.status === s).length;
  if (!db.perfLoaded && loading) return <><PageHead title="Performance" /><div className="panel"><EmptyRow>Loading performance…</EmptyRow></div></>;
  return (
    <>
      <PageHead title="Performance" sub="Quarterly goals with KPIs and weights, review cycles (self-assessment, manager rating and comment), improvement plans and development.">
        <Seg uiKey="perf-tab" options={['Goals', 'Reviews', 'History', 'Development']} value={tab} onChange={setTab} />
        <Button kind="p" icon="target" onClick={() => openModal(<GoalModal name={me} quarter={quarter || undefined} />)}>Add goal</Button>
      </PageHead>
      <StatRow items={[
        ['Goals tracked', goals.length],
        ['Average progress', (goals.length ? Math.round(goals.reduce((a, g) => a + g.prog, 0) / goals.length) : 0) + '%'],
        [`Self-assessments due${cyc ? ' · ' + cyc : ''}`, due('Self-assessment')],
        ['Manager reviews due', due('Manager review')],
      ]} />
      {tab === 'Goals' ? <>
        {quarters.length ? <div className="flex justify-end mb-2"><select aria-label="Quarter" className="field !h-8 !w-auto text-[12.5px]" value={quarter} onChange={ev => setQuarter(ev.target.value)}><option value="">All quarters</option>{quarters.map(q => <option key={q}>{q}</option>)}</select></div> : null}
        <Goals db={db} people={people} canEdit={canEdit} quarter={quarter} />
      </> : tab === 'Reviews' ? <Reviews db={db} people={people} cyc={cyc} setCyc={setCyc} me={me} />
        : tab === 'Development' ? <Development db={db} people={people} me={me} role={role} />
        : <History db={db} people={people} />}
    </>
  );
}
