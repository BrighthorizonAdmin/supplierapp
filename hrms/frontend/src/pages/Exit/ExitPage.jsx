import { useStore } from '../../store/store.js';
import { isHR, reportsUnder } from '../../utils/hr.js';
import { TODAY } from '../../data/constants.js';
import { daysBetween, fmtD, fmtDY, inr } from '../../utils/format.js';
import { openModal } from '../../utils/ui.js';
import { EX_TONE, exitActive, exitAct, exitCheck, exitLetter, exitWithdrawMine, fnfStatement } from '../../utils/exit.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Avatar from '../../components/common/Avatar.jsx';
import Button from '../../components/common/Button.jsx';
import { Progress, SecLabel } from '../../components/common/misc.jsx';
import { ResignModal, ExitNewModal, FnfModal, LwdModal, ApproveExitModal } from '../../components/modals/ExitModals.jsx';

function ExitCard({ x, db, me }) {
  const total = Math.max(1, daysBetween(x.applied, x.lwd)), served = Math.min(total, Math.max(0, daysBetween(x.applied, TODAY))), left = daysBetween(TODAY, x.lwd);
  const fnf = x.fnf || { status: 'Not started', amt: 0 }, done = x.checklist.filter(c => c.done).length, canTick = isHR() && x.status === 'Serving notice' && x.name !== me;
  return (
    <section className="panel p-4">
      <div className="flex items-start gap-3"><Avatar name={x.name} className="w-11 h-11 text-[13px]" /><div className="flex-1 min-w-0"><div className="font-display text-[15px] font-semibold">{x.name}</div><div className="text-[12px] text-muted">{`${x.des} · ${x.dep} · ${x.type}`}</div></div><Pill tone={EX_TONE[x.status]}>{x.status}</Pill></div>
      <div className="grid grid-cols-3 gap-2 mt-3">{[['Submitted', fmtD(x.applied)], ['Last working day', fmtD(x.lwd)], ['Days left', left >= 0 ? left : 0]].map(([a, b]) => <div key={a} className="rounded-[10px] bg-[rgb(var(--fill))] p-2.5"><div className="text-[11px] text-muted">{a}</div><div className="text-[13.5px] font-semibold num mt-0.5">{b}</div></div>)}</div>
      <div className="mt-3"><Progress pct={served / total * 100} /><div className="text-[11px] text-muted mt-1">{`${served} of ${total} notice days served · ${x.reason}`}</div></div>
      <div className="mt-3"><SecLabel>{`Exit checklist · ${done} of ${x.checklist.length}`}</SecLabel>
        <ul className="grid sm:grid-cols-2 gap-x-4">{x.checklist.map((c, i) => <li key={i}><label className={`flex items-center gap-2.5 py-1 text-[12.5px] ${c.done ? 'text-muted line-through' : ''}`}><input type="checkbox" className="w-4 h-4 accent-[rgb(var(--acc))]" checked={c.done} disabled={!canTick || /Full and final/.test(c.t)} title={/Full and final/.test(c.t) ? 'Ticked when the settlement is marked paid' : undefined} data-exit-item={c.t} onChange={ev => exitCheck(x.id, i, ev.target.checked)} />{c.t}</label></li>)}</ul>
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-line">
        <span className="text-[12px] text-muted">Settlement <Pill tone={fnf.status === 'Paid' ? 'good' : fnf.status === 'In progress' ? 'info' : 'neu'}>{fnf.status}</Pill> {fnf.amt ? <b className="text-ink num">{inr(fnf.amt)}</b> : null}</span><span className="flex-1" />
        {x.status === 'Pending approval' && isHR() && x.name !== me ? <><Button icon="x" onClick={() => exitAct(x.id, 'reject')}>Reject</Button><Button kind="p" icon="check" data-exit-approve={x.id} onClick={() => openModal(<ApproveExitModal id={x.id} />)}>Approve</Button></> : null}
        {x.loginDisabled && x.status !== 'Completed' ? <Pill tone="warn">Login disabled</Pill> : null}
        {isHR() && x.name !== me && ['Pending approval', 'Serving notice'].includes(x.status) ? <Button icon="calendar-clock" onClick={() => openModal(<LwdModal id={x.id} />)}>Change last day</Button> : null}
        {isHR() && x.name !== me ? <Button icon="undo-2" onClick={() => exitAct(x.id, 'withdraw')}>Withdraw</Button> : null}
        {x.status === 'Pending approval' && x.name === me ? <Button icon="undo-2" onClick={() => exitWithdrawMine(x.id)}>Withdraw my resignation</Button> : null}
        {(isHR() && x.name !== me && fnf.at) || (x.name === me && fnf.status === 'Paid') ? <Button icon="file-text" onClick={() => fnfStatement(x.id)}>Settlement statement</Button> : null}
        {isHR() && x.status === 'Completed' && x.name !== me && fnf.status !== 'Paid' ? <Button icon="indian-rupee" onClick={() => openModal(<FnfModal id={x.id} />)}>Settlement</Button> : null}
        {isHR() && x.status === 'Serving notice' && x.name !== me ? <><Button icon="indian-rupee" onClick={() => openModal(<FnfModal id={x.id} />)}>Settlement</Button>{done === x.checklist.length ? <Button kind="p" icon="door-open" onClick={() => exitAct(x.id, 'complete')}>Complete exit</Button> : null}</> : null}
      </div>
      <details className="mt-2"><summary className="text-[11.5px] text-muted cursor-pointer">{`History (${x.hist.length})`}</summary><ul className="mt-1 text-[11.5px] text-muted flex flex-col gap-0.5">{(x.hist || []).map((h, i) => <li key={i}>{h}</li>)}</ul></details>
    </section>
  );
}

// Resignations. Admin, HR and managers see it as the Resigned tab in Employees (embedded); employees open their own from the sidebar.
export default function ExitPage({ embedded }) {
  const { db, user, role } = useStore();
  const me = user.name;
  const list = db.exits.filter(x => isHR() || x.name === me || (role === 'manager' && reportsUnder(me).includes(x.name)));
  const mineOpen = db.exits.some(x => x.name === me && exitActive(x));
  const active = list.filter(exitActive), past = list.filter(x => !exitActive(x));
  return (
    <>
      {embedded ? <div className="flex justify-end gap-2 mb-3">{isHR() ? <Button icon="door-open" onClick={() => openModal(<ExitNewModal />)}>Start a resignation</Button> : null}{!mineOpen && role !== 'admin' ? <Button kind="p" icon="log-out" onClick={() => openModal(<ResignModal />)}>Submit resignation</Button> : null}</div> : <PageHead title="Resignation" sub="Resignations, notice period, exit checklist, full and final settlement, and letters.">
        {isHR() ? <Button icon="door-open" onClick={() => openModal(<ExitNewModal />)}>Start a resignation</Button> : null}
        {!mineOpen && role !== 'admin' ? <Button kind="p" icon="log-out" onClick={() => openModal(<ResignModal />)}>Submit resignation</Button> : null}
      </PageHead>}
      {active.length ? <div className="grid lg:grid-cols-2 gap-3">{active.map(x => <ExitCard key={x.id} x={x} db={db} me={me} />)}</div> : <div className="panel"><EmptyRow>No resignations in progress.</EmptyRow></div>}
      <div className="mt-3">
        <Card title="Past resignations" flush>
          {past.length ? <Table cols={['Employee', 'Type', 'Last working day', 'Status', { t: 'Settlement', r: 1 }, 'Letters']}>
            {past.map(x => <tr key={x.id}>
              <Td><div className="flex items-center gap-2.5"><Avatar name={x.name} className="w-7 h-7 text-[10px]" /><div><div className="font-semibold">{x.name}</div><div className="text-[11px] text-muted">{x.des}</div></div></div></Td>
              <Td>{x.type}</Td><Td className="num whitespace-nowrap">{fmtDY(x.lwd)}</Td><Td><Pill tone={EX_TONE[x.status]}>{x.status}</Pill></Td>
              <Td className="text-right num">{x.fnf && x.fnf.amt ? inr(x.fnf.amt) : '—'}</Td>
              <Td>{x.status === 'Completed' && (isHR() || x.name === me) ? <div className="flex gap-1.5"><Button kind="s !h-7" icon="file-down" onClick={() => exitLetter(x.id, 'exp')}>Experience</Button><Button kind="s !h-7" icon="file-down" onClick={() => exitLetter(x.id, 'rel')}>Relieving</Button>{(isHR() && x.name !== me && x.fnf && x.fnf.at) || (x.name === me && x.fnf && x.fnf.status === 'Paid') ? <Button kind="s !h-7" icon="file-text" onClick={() => fnfStatement(x.id)}>F&amp;F statement</Button> : null}{isHR() && x.name !== me && (!x.fnf || x.fnf.status !== 'Paid') ? <Button kind="s !h-7" icon="indian-rupee" onClick={() => openModal(<FnfModal id={x.id} />)}>Settlement</Button> : null}</div> : null}</Td>
            </tr>)}
          </Table> : <EmptyRow>No past resignations.</EmptyRow>}
        </Card>
      </div>
    </>
  );
}
