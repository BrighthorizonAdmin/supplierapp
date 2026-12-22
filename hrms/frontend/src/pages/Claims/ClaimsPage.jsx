import { useState } from 'react';
import { useStore } from '../../store/store.js';
import { isHR } from '../../utils/hr.js';
import { fmtD, inr } from '../../utils/format.js';
import { openModal, toast, useUiKey } from '../../utils/ui.js';
import { CL_TONE, claimAct, claimCan, claimLimits, downloadBill } from '../../utils/claims.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import { PersonCell } from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button, { IconButton } from '../../components/common/Button.jsx';
import SearchBox, { matches } from '../../components/common/SearchBox.jsx';
import { KvRow, StatRow } from '../../components/common/misc.jsx';
import ClaimModal from '../../components/modals/ClaimModal.jsx';


export default function ClaimsPage() {
  const { db, role, user, loading } = useStore();
  const me = user.name;
  const tabs = [['My claims', 'mine'], ...(role !== 'employee' ? [['To approve', 'appr']] : []), ...(isHR() ? [['All claims', 'all']] : role === 'manager' ? [['Team claims', 'all']] : [])];
  const [tabPick, setTab] = useUiKey('cl-tab', null);
  const tab = tabs.some(t => t[1] === tabPick) ? tabPick : role === 'employee' ? 'mine' : 'appr';
  const [q, setQ] = useState(''), [st, setSt] = useUiKey('cl-status', 'All');
  // Team claims (a manager): their reporting tree only – their own claims are under My claims
  const inTab = c => tab === 'mine' ? c.name === me : tab === 'appr' ? claimCan(c) : (role === 'manager' && !isHR() ? c.name !== me : true);
  const STATUS = { Waiting: ['Manager approval', 'Finance approval'], Approved: ['Approved'], 'Added to salary': ['Added to salary'], Paid: ['Paid'], Rejected: ['Rejected'], Withdrawn: ['Withdrawn'] };
  const list = db.claims.filter(inTab).filter(c => st === 'All' || (STATUS[st] || []).includes(c.status)).filter(c => matches(q, c.id, c.name, c.cat, c.desc, c.status, c.bill)).sort((a, b) => b.date.localeCompare(a.date));
  const mine = db.claims.filter(c => c.name === me), sum = a => inr(a.reduce((x, c) => x + c.amt, 0));
  const open = mine.filter(c => ['Manager approval', 'Finance approval', 'Approved', 'Added to salary'].includes(c.status)), waiting = db.claims.filter(claimCan);
  const Act = ({ c }) => claimCan(c) ? <div className="flex gap-1.5"><Button kind="s !h-7" icon="check" onClick={() => claimAct(c.id, 'approve')}>Approve</Button><IconButton icon="x" label="Reject" onClick={() => claimAct(c.id, 'reject')} /></div>
    : c.canPay ? <Button kind="s !h-7" icon="banknote" onClick={() => claimAct(c.id, 'pay')}>Pay with salary</Button>
    : c.canWithdraw ? <button type="button" className="btn btn-s !h-7" onClick={() => claimAct(c.id, 'withdraw')}>Withdraw</button> : null;

  return (
    <>
      <PageHead title="Reimbursements" sub="Submit bills, track approvals and get paid with your salary. Manager approval first, then Finance.">
        <Button kind="p" icon="plus" onClick={() => openModal(<ClaimModal />)}>New claim</Button>
      </PageHead>
      <StatRow items={[['My claims in progress', open.length, sum(open)], ['Waiting for me', waiting.length, sum(waiting), waiting.length ? 'warn' : ''], ['Approved, not yet paid', db.claims.filter(c => ['Approved', 'Added to salary'].includes(c.status) && (isHR() || c.name === me)).length, 'Paid with the salary it is added to'], ['Paid to me this year', sum(mine.filter(c => c.status === 'Paid')), `${mine.filter(c => c.status === 'Paid').length} claims`]]} />
      <div className="grid xl:grid-cols-[1fr_320px] gap-3 items-start">
        <Card flush>
          <div className="p-4 flex flex-wrap items-center gap-2 border-b border-line"><SearchBox placeholder="Search claims" id="clSearch" value={q} onChange={setQ} /><Seg uiKey="cl-tab" options={tabs} value={tab} onChange={setTab} />
            <select aria-label="Status" data-claim-status className="field !h-8 !w-auto text-[12.5px]" value={st} onChange={e => setSt(e.target.value)}>{['All', 'Waiting', 'Approved', 'Added to salary', 'Paid', 'Rejected', 'Withdrawn'].map(s => <option key={s} value={s}>{s === 'All' ? 'All statuses' : s}</option>)}</select></div>
          {list.length ? <Table cols={['Claim', 'Employee', 'Expense', 'Date', 'Bill', { t: 'Amount', r: 1 }, 'Status', '']}>
            {list.map(c => <tr key={c.id}>
              <Td><span className="font-mono !text-ink font-semibold">{c.id}</span></Td><Td><PersonCell name={c.name} /></Td>
              <Td><div className="font-medium">{c.cat}</div><div className="text-[11.5px] text-muted">{c.desc}</div></Td>
              <Td className="num text-muted whitespace-nowrap">{fmtD(c.date)}</Td>
              <Td>{c.bill ? <button type="button" className="inline-flex items-center gap-1 text-[11.5px] text-acc hover:underline" onClick={() => downloadBill(c.id, c.bill)}><Icon name="paperclip" className="w-3 h-3" />{c.bill}</button> : <span className="text-[11.5px] x-bad">No bill</span>}</Td>
              <Td className="text-right num font-semibold">{inr(c.amt)}</Td>
              <Td><Pill tone={CL_TONE[c.status]}>{c.status}</Pill>{c.paidIn ? <div className="text-[10.5px] text-muted mt-0.5" data-paid-in>{c.paidIn}</div> : null}<div className="text-[10.5px] text-muted mt-0.5" title={c.hist.join('\n')}>{c.hist[c.hist.length - 1].split(' · ').slice(1).join(' · ')}</div>{c.rejReason ? <div className="text-[10.5px] x-bad mt-0.5">{c.rejReason}</div> : null}</Td>
              <Td><Act c={c} /></Td>
            </tr>)}
          </Table> : <EmptyRow>{!db.claimsLoaded && loading ? 'Loading claims…' : tab === 'appr' ? 'No claims waiting for you.' : q || st !== 'All' ? 'No claims match the search or status.' : 'No claims yet.'}</EmptyRow>}
        </Card>
        <div className="flex flex-col gap-3">
          <Card title="Limits per claim"><div className="divide-y divide-line">{Object.entries(claimLimits()).map(([k, v]) => <KvRow key={k} label={k}>{inr(v)}</KvRow>)}</div><p className="text-[11px] text-muted mt-2">A bill is needed for every claim. Above the limit, raise a helpdesk request.</p></Card>
        </div>
      </div>
    </>
  );
}
