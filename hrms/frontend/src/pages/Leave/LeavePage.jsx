import { useState } from 'react';
import { useStore } from '../../store/store.js';
import { isHR, inScope, leaveTypes, leaveBal, leaveLiability, lvDays, empByName, noManager } from '../../utils/hr.js';
import { TODAY, LV_ST } from '../../data/constants.js';
import { addDays, fmtD, fmtDY, inr } from '../../utils/format.js';
import { openModal, toast, useUiKey } from '../../utils/ui.js';
import { saveResponse } from '../../utils/docs.js';
import { leavesApi } from '../../api/services.js';
import { act } from '../../utils/act.js';
import { errorText } from '../../api/client.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import Avatar, { PersonCell } from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import SearchBox, { matches } from '../../components/common/SearchBox.jsx';
import { Progress, RejNote } from '../../components/common/misc.jsx';
import { ApplyLeaveModal, RecordLeaveModal, EditLeaveModal, LeavePolicyModal, LeaveLedgerModal, DelegateModal, YearEndModal } from '../../components/modals/LeaveModals.jsx';
import { leaveAct, lvRange, needsMe, canApproveAny } from './leaveActions.js';

// My leave balance: one tile per leave type (remaining of entitlement, with days used).
function BalanceTiles({ name }) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-3">
      {leaveBal(name).filter(([, , b]) => b > 0).map(([t, a, b]) => (
        <div key={t} className="panel p-3.5">
          <div className="text-[12px] text-muted font-medium">{t}</div>
          <div className="font-display text-[21px] font-semibold mt-1 num">{a} <span className="text-[13px] text-muted font-body font-normal">/ {b}</span></div>
          <div className="mt-3"><Progress pct={a / b * 100} /></div>
          <div className="text-[11px] text-muted mt-1.5 num">{b - a} used · {a} left</div>
        </div>
      ))}
    </div>
  );
}

function Actions({ l, me }) {
  // HR-058: dates can be changed only before the manager's step; after it the request can still be withdrawn
  if (l.status === 'Pending' && l.name === me) return <div className="flex gap-1.5">{l.srv === 'Pending' ? <Button kind="s !h-7" icon="pencil" onClick={() => openModal(<EditLeaveModal id={l.id} />)}>Edit</Button> : null}<button type="button" className="btn btn-s !h-7" onClick={() => leaveAct(l.id, 'Cancelled')}>Withdraw</button></div>;
  if (needsMe(l)) return <div className="flex gap-1.5"><Button kind="s !h-7" icon="check" onClick={() => leaveAct(l.id, 'Approved')}>Approve</Button><button type="button" className="icon-btn" aria-label="Reject" onClick={() => leaveAct(l.id, 'Rejected')}><Icon name="x" /></button></div>;
  // approved leave is cancelled by HR or Admin for someone else (POST /api/leaves/:id/hr-cancel); nobody cancels their own approved leave.
  // HR-058: past and payroll-locked leave too (locked days: longer reason, flagged for arrears)
  if (l.status === 'Approved' && isHR() && l.name !== me) return <button type="button" className="btn btn-s !h-7" onClick={() => leaveAct(l.id, 'Cancelled')}>Cancel</button>;
  if (l.status === 'Rejected' && l.name === me) return <Button kind="s !h-7" icon="rotate-ccw" onClick={() => openModal(<ApplyLeaveModal type={l.type} from={l.from > TODAY ? l.from : addDays(TODAY, 1)} to={l.to > TODAY ? l.to : addDays(TODAY, 1)} />)}>Resubmit</Button>;
  return null;
}

export default function LeavePage() {
  const { db, role, user } = useStore();
  const me = user.name, canAppr = canApproveAny();
  let [tab, setTab] = useUiKey('leave-tab', canAppr ? 'To approve' : 'My requests');
  if (!canAppr && tab === 'To approve') tab = 'My requests';
  const [q, setQ] = useState(''), [type, setType] = useState('All');

  const list = db.leaves
    .filter(l => tab === 'To approve' ? needsMe(l) : tab === 'My requests' ? l.name === me : l.status !== 'Pending' && inScope(l.name))
    .filter(l => type === 'All' || l.type === type)
    .filter(l => { const e = empByName(l.name) || {}; return matches(q, l.name, e.id, e.dep, l.type, l.reason, l.status); });
  const toApprove = db.leaves.filter(needsMe).length;
  const away = db.leaves.filter(l => ['Approved', 'Pending'].includes(l.status) && l.to >= TODAY && l.from <= addDays(TODAY, 30) && inScope(l.name)).sort((a, b) => a.from.localeCompare(b.from));
  const types = [...new Set([...leaveTypes(), ...db.leaves.map(l => l.type)])];

  const dg = db.delegations.filter(d => isHR() || d.from === me || d.to === me);
  const liab = leaveLiability(), tot = liab.reduce((a, x) => a + x.amt, 0);
  const delDg = id => act(() => leavesApi.removeDelegation(id), { reload: ['leaves'] });

  return (
    <>
      <PageHead title="Leave" sub={`Policy year Jan – Dec ${TODAY.slice(0, 4)} · the reporting manager approves first, then HR gives the final approval`}>
        <Button icon="scroll-text" onClick={() => openModal(<LeaveLedgerModal people={role === 'employee' ? [] : db.emp.filter(e => e.st !== 'Exited' && e.name !== me && inScope(e.name)).map(e => ({ id: e.id, name: e.name }))} />)}>Leave ledger</Button>
        <Button icon="book-open" onClick={() => openModal(<LeavePolicyModal />)}>Leave policy</Button>
        {isHR() ? <Button icon="clipboard-check" onClick={() => openModal(<RecordLeaveModal />)}>Record leave</Button> : null}
        <Button kind="p" icon="plus" onClick={() => openModal(<ApplyLeaveModal />)}>Apply leave</Button>
      </PageHead>
      <BalanceTiles name={me} />
      <div className="grid xl:grid-cols-[1fr_300px] gap-3 items-start">
        <Card title="Requests" flush>
          <div className="px-4 pb-3 flex flex-wrap items-center gap-2">
            <Seg uiKey="leave-tab" options={[...(canAppr ? [[`To approve ${toApprove}`, 'To approve']] : []), ['My requests', 'My requests'], ['History', 'History']]} value={tab} onChange={setTab} />
            <span className="flex-1" />
            <SearchBox placeholder="Search name, ID, department" id="leaveSearch" value={q} onChange={setQ} />
            <select aria-label="Leave type" className="field !h-7 !w-auto text-[12.5px]" value={type} onChange={e => setType(e.target.value)}>
              <option value="All">All types</option>{types.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          {list.length ? (
            <Table cols={['Employee', 'Type', 'Dates', { t: 'Days' }, 'Reason', 'Status', '']}>
              {list.map(l => { const e = empByName(l.name) || {}; return (
                <tr key={l.id} data-leave={l.id} className="hover:bg-ink/[.02]">
                  <Td><div className="flex items-center gap-2.5 whitespace-nowrap"><Avatar name={l.name} className="w-7 h-7 text-[10px]" /><div><div className="font-semibold">{l.name}</div>{e.id ? <div className="text-[11px] text-muted">{e.id} · {e.dep}</div> : null}</div></div></Td>
                  <Td className="whitespace-nowrap">{l.type}</Td>
                  <Td className="num whitespace-nowrap">{lvRange(l)}</Td>
                  <Td className="num text-center">{lvDays(l)}</Td>
                  <Td><span className="text-muted">{l.reason}</span><RejNote reason={l.rejReason} />{l.attachment ? <button type="button" className="ml-1.5 inline-flex items-center gap-1 text-[11px] text-acc hover:underline" onClick={() => leavesApi.attachment(l.id).then(r => saveResponse(r)).catch(err => toast(errorText(err)))}><Icon name="paperclip" className="w-3 h-3" />Document</button> : null}</Td>
                  <Td><Pill tone={LV_ST[l.status] || 'neu'}>{l.status}</Pill>
                    {l.status === 'Pending' && l.mgrOk ? <div className="text-[10.5px] text-muted mt-0.5">Manager approved · with HR</div> : null}
                    {l.status === 'Pending' && !l.mgrOk && noManager(l.name) ? <div className="text-[10.5px] text-muted mt-0.5">No manager · with HR</div> : null}
                    {l.status !== 'Pending' && l.by ? <div className="text-[10.5px] text-muted mt-0.5">by {l.by}</div> : null}</Td>
                  <Td><Actions l={l} me={me} /></Td>
                </tr>); })}
            </Table>
          ) : <div className="p-10 text-center text-muted text-[12.5px] border-t border-line">{q || type !== 'All' ? 'No requests match.' : tab === 'To approve' ? 'No requests waiting for you.' : 'Nothing here yet.'}</div>}
        </Card>
        <Card title={role === 'employee' ? 'My upcoming leave' : 'Who is away · next 30 days'}>
          {away.length ? <ul className="flex flex-col gap-2.5">{away.map(l => <li key={l.id} className="flex items-center gap-2.5"><Avatar name={l.name} className="w-7 h-7 text-[10px]" /><div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold truncate">{l.name}</div><div className="text-[11px] text-muted">{l.type} · {lvRange(l)}</div></div>{l.status === 'Pending' ? <Pill tone="warn">Pending</Pill> : null}</li>)}</ul> : <div className="text-[12.5px] text-muted">Nobody is away.</div>}
        </Card>
      </div>
      <div className="grid lg:grid-cols-2 gap-3 mt-3 items-start">
        <Card title="Approval delegation" sub="While a manager is away, a substitute approves their team’s requests." action={role !== 'employee' ? <Button icon="user-cog" onClick={() => openModal(<DelegateModal />)}>Delegate my approvals</Button> : null}>
          {dg.length ? <ul className="divide-y divide-line -my-1">{dg.map(d => (
            <li key={d.id} className="flex items-center gap-3 py-2"><Avatar name={d.from} className="w-7 h-7 text-[10px]" /><Icon name="arrow-right" className="w-3.5 h-3.5 text-muted" /><Avatar name={d.to} className="w-7 h-7 text-[10px]" />
              <div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold">{d.from} → {d.to}</div><div className="text-[11.5px] text-muted">{fmtD(d.start)} – {fmtD(d.end)}{d.note ? ' · ' + d.note : ''}</div></div>
              {d.start <= TODAY && d.end >= TODAY ? <Pill tone="good">Active</Pill> : d.end < TODAY ? <Pill tone="neu">Ended</Pill> : <Pill tone="info">Scheduled</Pill>}
              {d.from === me || isHR() ? <IconButton icon="trash-2" label="Remove delegation" onClick={() => delDg(d.id)} /> : null}
            </li>))}</ul> : <div className="text-[12.5px] text-muted">No delegations.</div>}
        </Card>
        {isHR() ? (
          <Card title="Leave liability and year-end">
            <div className="flex items-end justify-between gap-3"><div><div className="font-display text-[21px] font-semibold num">{inr(tot)}</div><div className="text-[11.5px] text-muted">Unused earned leave × basic per day, {liab.length} employees</div></div><Button icon="calendar-check" onClick={() => openModal(<YearEndModal />)}>Year-end processing</Button></div>
            <div className="mt-3"><Table cols={['Employee', { t: 'Earned left', r: 1 }, { t: 'Per day', r: 1 }, { t: 'Liability', r: 1 }]}>
              {[...liab].sort((a, b) => b.amt - a.amt).slice(0, 5).map(x => <tr key={x.e.id}><Td><PersonCell name={x.e.name} /></Td><Td className="text-right num">{x.bal}</Td><Td className="text-right num text-muted">{inr(x.perDay)}</Td><Td className="text-right num font-semibold">{inr(x.amt)}</Td></tr>)}
            </Table></div>
            <p className="text-[11px] text-muted mt-2">{(el => (el.credit === 'Monthly' ? `Earned leave is credited at ${Math.round(el.days / 12 * 100) / 100} days a month.` : `Earned leave: ${el.days} days, credited on 1 January.`))(db.leavePolicy.find(p => p.t === 'Earned leave') || { days: 15 })}{db.settings.yearEnd ? ' Year-end close last run ' + fmtDY(db.settings.yearEnd) + '.' : ''}</p>
          </Card>
        ) : null}
      </div>
    </>
  );
}
