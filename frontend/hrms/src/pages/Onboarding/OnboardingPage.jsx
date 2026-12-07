import { Link } from 'react-router-dom';
import { useStore, update, audit } from '../../store/store.js';
import { isHR } from '../../utils/hr.js';
import { TODAY } from '../../data/constants.js';
import { daysBetween, fmtD, fmtMY } from '../../utils/format.js';
import { openModal, toast } from '../../utils/ui.js';
import PageHead from '../../components/common/PageHead.jsx';
import { EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Avatar from '../../components/common/Avatar.jsx';
import Button from '../../components/common/Button.jsx';
import { Progress, StatRow } from '../../components/common/misc.jsx';
import OnboardModal from '../../components/modals/OnboardModal.jsx';
import EmployeeProfileModal from '../../components/modals/EmployeeProfileModal.jsx';

const OB_OWNER = { 'Offer letter signed': 'HR', 'Identity and address documents collected': 'HR', 'Bank, PAN and UAN details captured': 'Finance', 'Work email and HRMS login created': 'IT', 'Laptop and ID card allocated': 'IT · Admin', 'Shift and reporting manager assigned': 'HR', 'Induction and policy walkthrough': 'HR', 'Buddy assigned for the first week': 'Manager' };
export const obPct = o => Math.round(o.tasks.filter(t => t.done).length / o.tasks.length * 100);

const tick = (id, i, done) => update(db => { db.onboard.find(o => o.id === id).tasks[i].done = done; });
// checklist complete: create the employee record and a login invite
function createEmp(id) {
  const r = update(db => {
    const o = db.onboard.find(z => z.id === id); if (obPct(o) < 100) return null;
    const eid = 'BV-' + (++db.seq.emp);
    db.emp.push({ id: eid, name: o.name, des: o.des, dep: o.dep, mgr: o.mgr, loc: o.loc, doj: o.doj, j: fmtMY(o.doj), st: 'Probation', email: o.name.toLowerCase().replace(/[^a-z]+/g, '.') + '@yourcompany.in', phone: '', ctc: o.ctc, ec: '', ecPhone: '', bank: '', ifsc: '', pan: '', uan: '' });
    o.empId = eid;
    if (!db.users.some(u => u.name === o.name)) db.users.push({ name: o.name, role: o.dep === 'Sales' ? 'Sales Executive' : 'Support', access: 'HR self-service', status: 'Invited' });
    audit(db, 'Onboarding', `Created employee record ${eid} for ${o.name}`, eid); return [o.name, eid];
  });
  if (r) toast(`${r[0]} added as ${r[1]}; login invite sent`);
}

function JoinerCard({ o, me }) {
  const p = obPct(o), d = daysBetween(TODAY, o.doj), can = !o.empId && (isHR() || o.mgr === me);
  return (
    <section className={`panel p-4 ${o.empId ? 'opacity-70' : ''}`}>
      <div className="flex items-start gap-3"><Avatar name={o.name} className="w-11 h-11 text-[13px]" />
        <div className="flex-1 min-w-0"><div className="font-display text-[15px] font-semibold">{o.name}</div><div className="text-[12px] text-muted">{`${o.des} · ${o.dep} · ${o.loc}`}</div><div className="text-[11.5px] text-muted mt-0.5">{`Reports to ${o.mgr} · ${d > 0 ? `joins ${fmtD(o.doj)} (in ${d} day${d === 1 ? '' : 's'})` : d === 0 ? 'joins today' : `joined ${fmtD(o.doj)}`}`}</div></div>
        {o.empId ? <Pill tone="good">Completed</Pill> : <Pill tone={p === 100 ? 'good' : d <= 3 ? 'warn' : 'info'}>{`${p}%`}</Pill>}</div>
      <div className="mt-3"><Progress pct={p} className={p === 100 ? 'bg-good' : 'bg-acc'} /></div>
      <ul className="mt-3 grid sm:grid-cols-2 gap-x-4">{o.tasks.map((t, i) => <li key={i}><label className={`flex items-center gap-2.5 py-1 text-[12.5px] ${t.done ? 'text-muted' : ''}`}><input type="checkbox" className="w-4 h-4 accent-[rgb(var(--acc))]" checked={t.done} disabled={!can} onChange={ev => tick(o.id, i, ev.target.checked)} /><span className={t.done ? 'line-through' : ''}>{t.t}</span><span className="ml-auto pl-2 text-[10.5px] text-muted no-underline whitespace-nowrap">{OB_OWNER[t.t] || ''}</span></label></li>)}</ul>
      <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-line">
        {o.empId ? <><span className="text-[12px] text-muted">Employee record</span><Button kind="s !h-7" icon="user" onClick={() => openModal(<EmployeeProfileModal id={o.empId} />)}>{o.empId}</Button></>
          : <>{!o.tasks[4].done && isHR() ? <Link to="/hr-assets" className="text-[12px] text-acc hover:underline">Pick a laptop in Assets</Link> : null}<span className="flex-1" />{isHR() ? (p === 100 ? <Button kind="p" icon="user-check" onClick={() => createEmp(o.id)}>Create employee record</Button> : <span className="text-[11.5px] text-muted">Finish the checklist to create the employee record</span>) : null}</>}
      </div>
    </section>
  );
}

export default function OnboardingPage() {
  const { db, user } = useStore();
  const list = db.onboard.filter(o => isHR() || o.mgr === user.name).sort((a, b) => (!!a.empId - !!b.empId) || a.doj.localeCompare(b.doj));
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
      {list.length ? <div className="grid lg:grid-cols-2 gap-3">{list.map(o => <JoinerCard key={o.id} o={o} me={user.name} />)}</div> : <div className="panel"><EmptyRow>No joiners right now.</EmptyRow></div>}
    </>
  );
}
