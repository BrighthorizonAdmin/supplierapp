import { Link } from 'react-router-dom';
import { useStore } from '../../store/store.js';
import { isHR } from '../../utils/hr.js';
import { TODAY } from '../../data/constants.js';
import { daysBetween, fmtD, inr } from '../../utils/format.js';
import { openModal } from '../../utils/ui.js';
import { onboardingApi } from '../../api/services.js';
import { act } from '../../utils/act.js';
import { IconButton } from '../../components/common/Button.jsx';
import PageHead from '../../components/common/PageHead.jsx';
import { EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Avatar from '../../components/common/Avatar.jsx';
import Button from '../../components/common/Button.jsx';
import { Progress, StatRow } from '../../components/common/misc.jsx';
import OnboardModal, { CompleteJoinerModal } from '../../components/modals/OnboardModal.jsx';
import { openEmployee } from '../../components/modals/EmployeeProfileModal.jsx';

export const obPct = o => o.progress ?? Math.round(o.tasks.filter(t => t.done).length / o.tasks.length * 100);

const tick = (id, i, done) => act(() => onboardingApi.tick(id, i, done), { reload: ['onboarding'] });

function JoinerCard({ o, role }) {
  const p = obPct(o), d = daysBetween(TODAY, o.doj);
  return (
    <section className={`panel p-4 ${o.empId ? 'opacity-70' : ''}`}>
      <div className="flex items-start gap-3"><Avatar name={o.name} className="w-11 h-11 text-[13px]" />
        <div className="flex-1 min-w-0"><div className="font-display text-[15px] font-semibold">{o.name}</div><div className="text-[12px] text-muted">{`${o.des} · ${o.dep} · ${o.loc}${o.type && o.type !== 'Full-time' ? ` · ${o.type}${o.endDate ? ` until ${fmtD(o.endDate)}` : ''}` : ''}`}</div><div className="text-[11.5px] text-muted mt-0.5">{`Reports to ${o.mgr} · ${d > 0 ? `joins ${fmtD(o.doj)} (in ${d} day${d === 1 ? '' : 's'})` : d === 0 ? 'joins today' : `joined ${fmtD(o.doj)}`}`}</div></div>
        {o.empId ? <Pill tone="good">Completed</Pill> : <><Pill tone={p === 100 ? 'good' : d <= 3 ? 'warn' : 'info'}>{`${p}%`}</Pill>{o.open ? <span className="text-[11.5px] text-muted whitespace-nowrap" data-ob-open={o.id}>{`${o.open} open`}</span> : null}{isHR() ? <IconButton icon="pencil" label={`Edit ${o.name}`} onClick={() => openModal(<OnboardModal id={o.id} />)} /> : null}</>}</div>
      {/* HR-035: details that would stop the employee record being created, shown before the checklist is finished */}
      {!o.empId && isHR() && o.needsFix && o.needsFix.length ? <div className="mt-3 rounded-[10px] t-warn p-2.5 text-[12px]" data-ob-fix={o.id}><b className="font-semibold">Fix before creating the employee record:</b> {o.needsFix.join('; ')}. Use Edit.</div> : null}
      <div className="mt-3"><Progress pct={p} className={p === 100 ? 'bg-good' : 'bg-acc'} /></div>
      <ul className="mt-3 grid sm:grid-cols-2 gap-x-4">{o.tasks.map((t, i) => <li key={i}><label className={`flex items-center gap-2.5 py-1 text-[12.5px] ${t.done ? 'text-muted' : ''}`}><input type="checkbox" className="w-4 h-4 accent-[rgb(var(--acc))]" checked={t.done} disabled={!t.canTick} onChange={ev => tick(o.id, t.i ?? i, ev.target.checked)} /><span className={t.done ? 'line-through' : ''}>{t.t}</span><span className="ml-auto pl-2 text-[10.5px] text-muted no-underline whitespace-nowrap">{t.owner || ''}</span></label></li>)}</ul>
      <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-line">
        {o.empId ? <><span className="text-[12px] text-muted">Employee record</span><Button kind="s !h-7" icon="user" onClick={() => openEmployee(o.empId)}>{o.empId}</Button></>
          : <>{!o.tasks[4].done && role === 'admin' ? <Link to="/hr-assets" className="text-[12px] text-acc hover:underline">Pick a laptop in Assets</Link> : null}<span className="flex-1" />{isHR() ? (p === 100 ? <Button kind="p" icon="user-check" onClick={() => openModal(<CompleteJoinerModal id={o.id} />)}>Create employee record</Button> : <span className="text-[11.5px] text-muted">Finish the checklist to create the employee record</span>) : null}</>}
      </div>
    </section>
  );
}

export default function OnboardingPage() {
  const { db, role, loading } = useStore();
  // the server sends HR and Admin every joiner, a manager only those who will report to them
  const list = db.onboard.filter(o => o.status !== 'Cancelled').sort((a, b) => (!!a.empId - !!b.empId) || a.doj.localeCompare(b.doj));
  const active = list.filter(o => !o.empId);
  return (
    <>
      <PageHead title="Onboarding" sub="Joiners from recruitment, with a checklist for documents, accounts, equipment and induction.">
        {isHR() ? <Button kind="p" icon="user-plus" onClick={() => openModal(<OnboardModal />)}>Add joiner</Button> : null}
      </PageHead>
      <StatRow items={[
        ['Joining in the next 14 days', active.filter(o => daysBetween(TODAY, o.doj) >= 0 && daysBetween(TODAY, o.doj) <= 14).length],
        ['In progress', active.length],
        ['Open checklist items', active.reduce((a, o) => a + o.tasks.filter(t => !t.done).length, 0)],
        ['Completed this year', list.filter(o => o.empId).length]
      ]} />
      {list.length ? <div className="grid lg:grid-cols-2 gap-3">{list.map(o => <JoinerCard key={o.id} o={o} role={role} />)}</div> : <div className="panel"><EmptyRow>{!db.onboardLoaded && loading ? 'Loading joiners…' : isHR() ? 'No joiners right now. Hired candidates appear here automatically.' : 'Nobody is joining your team right now.'}</EmptyRow></div>}
    </>
  );
}
