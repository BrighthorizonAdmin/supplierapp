import { useStore } from '../../store/store.js';
import { canApproveFor, isHR } from '../../utils/hr.js';
import { TODAY } from '../../data/constants.js';
import { daysBetween, fmtDY, inr } from '../../utils/format.js';
import { openModal } from '../../utils/ui.js';
import { EX_TONE, exitActive, exitAct, exitCheck, exitLetter } from '../../utils/exit.js';
import Pill from '../common/Pill.jsx';
import Button from '../common/Button.jsx';
import { Progress, SecLabel } from '../common/misc.jsx';
import { FnfModal } from '../modals/ExitModals.jsx';

// One resignation or exit: notice period, checklist, settlement, approvals and letters.
// Shown on the employee page under Resignation.
export default function ExitCard({ x }) {
  const { db, user } = useStore();
  const me = user.name;
  const held = db.assets.filter(a => a.holder === x.name && a.status === 'Assigned');
  const total = Math.max(1, daysBetween(x.applied, x.lwd)), served = Math.min(total, Math.max(0, daysBetween(x.applied, TODAY))), left = daysBetween(TODAY, x.lwd);
  const done = x.checklist.filter(c => c.done).length, canTick = isHR() && x.status === 'Serving notice', open = exitActive(x);
  return (
    <section className="panel p-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-0"><div className="font-display text-[14px] font-semibold">{x.type}</div><div className="text-[12px] text-muted">{x.reason}</div></div>
        <Pill tone={EX_TONE[x.status]}>{x.status}</Pill>
      </div>
      <div className="grid grid-cols-3 gap-2 mt-3">{[['Submitted', fmtDY(x.applied)], ['Last working day', fmtDY(x.lwd)], open ? ['Days left', left >= 0 ? left : 0] : ['Settlement', x.fnf.amt ? inr(x.fnf.amt) : x.fnf.status]].map(([a, b]) => <div key={a} className="rounded-[10px] bg-[rgb(var(--fill))] p-2.5"><div className="text-[11px] text-muted">{a}</div><div className="text-[13.5px] font-semibold num mt-0.5">{b}</div></div>)}</div>
      {open ? <div className="mt-3"><Progress pct={served / total * 100} /><div className="text-[11px] text-muted mt-1">{`${served} of ${total} notice days served`}</div></div> : null}
      <div className="mt-4"><SecLabel>{`Exit checklist · ${done} of ${x.checklist.length}`}</SecLabel>
        <ul className="grid sm:grid-cols-2 gap-x-4">{x.checklist.map((c, i) => <li key={i}><label className={`flex items-center gap-2.5 py-1 text-[12.5px] ${c.done ? 'text-muted line-through' : ''}`}><input type="checkbox" className="w-4 h-4 accent-[rgb(var(--acc))]" checked={c.done} disabled={!canTick} onChange={ev => exitCheck(x.id, i, ev.target.checked)} />{c.t}{i === 1 && held.length ? <>{' '}<span className="no-underline x-warn text-[11px] font-semibold">{`${held.length} still held`}</span></> : null}</label></li>)}</ul>
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-line">
        <span className="text-[12px] text-muted">Settlement <Pill tone={x.fnf.status === 'Paid' ? 'good' : x.fnf.status === 'In progress' ? 'info' : 'neu'}>{x.fnf.status}</Pill> {x.fnf.amt ? <b className="text-ink num">{inr(x.fnf.amt)}</b> : null}</span><span className="flex-1" />
        {x.status === 'Pending approval' && canApproveFor(x.name) ? <><Button icon="x" onClick={() => exitAct(x.id, 'reject')}>Reject</Button><Button kind="p" icon="check" onClick={() => exitAct(x.id, 'approve')}>Approve</Button></> : null}
        {open && x.name === me ? <Button icon="undo-2" onClick={() => exitAct(x.id, 'withdraw')}>Withdraw resignation</Button> : null}
        {isHR() && x.status === 'Serving notice' ? <><Button icon="indian-rupee" onClick={() => openModal(<FnfModal id={x.id} />)}>Settlement</Button>{done === x.checklist.length ? <Button kind="p" icon="door-open" onClick={() => exitAct(x.id, 'complete')}>Complete exit</Button> : <span className="text-[11.5px] text-muted">Finish the checklist to complete the exit</span>}</> : null}
        {x.status === 'Completed' && (isHR() || x.name === me) ? <><Button icon="file-down" onClick={() => exitLetter(x.id, 'exp')}>Experience letter</Button><Button icon="file-down" onClick={() => exitLetter(x.id, 'rel')}>Relieving letter</Button></> : null}
      </div>
      <details className="mt-2"><summary className="text-[11.5px] text-muted cursor-pointer">{`History (${x.hist.length})`}</summary><ul className="mt-1 text-[11.5px] text-muted flex flex-col gap-0.5">{x.hist.map((h, i) => <li key={i}>{h}</li>)}</ul></details>
    </section>
  );
}
