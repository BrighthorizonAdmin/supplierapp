import { useState } from 'react';
import { useStore } from '../../store/store.js';
import { isHR } from '../../utils/hr.js';
import { TK_ST, TODAY } from '../../data/constants.js';
import { daysBetween, fmtD } from '../../utils/format.js';
import { openModal, useUiKey } from '../../utils/ui.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import { PersonCell } from '../../components/common/Avatar.jsx';
import Icon from '../../components/common/Icon.jsx';
import Button from '../../components/common/Button.jsx';
import SearchBox, { matches } from '../../components/common/SearchBox.jsx';
import { TicketModal, TicketViewModal, TK_SLA, tkDue, tkActive, priTone } from '../../components/modals/HelpdeskModals.jsx';

const view = id => openModal(<TicketViewModal id={id} />);

export default function HelpdeskPage() {
  const { db, loading } = useStore();
  const [f, setF] = useUiKey('tk-f', 'Active');
  // the server sends only what this user may see: their own requests, those assigned to them, and the queues they handle
  const vis = db.tickets;
  const scopes = isHR() ? ['All', 'Assigned to me', 'Raised by me'] : vis.some(t => t.assignedToMe) ? ['Raised by me', 'Assigned to me'] : null;
  const [scopePick, setScope] = useUiKey('tk-scope', null);
  const scope = scopePick && (!scopes || scopes.includes(scopePick)) ? scopePick : scopes ? scopes[0] : 'Raised by me';
  const [q, setQ] = useState('');
  const sc = vis.filter(t => scope === 'Assigned to me' ? t.assignedToMe : scope === 'Raised by me' ? t.mine : true);
  const list = sc.filter(t => f === 'All' ? true : f === 'Active' ? tkActive(t) : t.status === f).filter(t => matches(q, t.id, t.subj, t.cat, t.by, t.assignee, t.pri, t.status, fmtD(t.created)));
  const n = s => vis.filter(t => t.status === s).length;
  const act = vis.filter(tkActive).sort((a, b) => tkDue(a).localeCompare(tkDue(b)));
  const late = act.filter(t => tkDue(t) < TODAY).length;

  return (
    <>
      <PageHead title="Helpdesk" sub="HR, payroll and IT requests. HR requests go to the HR team, IT requests to the Admin team; each has an owner, a status, comments and a full history.">
        <Button kind="p" icon="plus" onClick={() => openModal(<TicketModal />)}>New request</Button>
      </PageHead>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
        {[['Open', 'warn'], ['In progress', 'info'], ['Resolved', 'good'], ['Closed', 'neu']].map(([a, t]) => <div key={a} className="panel p-3.5"><div className="flex items-center gap-2"><span className={`w-2 h-2 rounded-full bg-${t}`} /><span className="text-[12px] text-muted font-medium">{a}</span></div><div className="font-display text-[21px] font-semibold mt-1 num">{n(a)}</div></div>)}
      </div>
      <Card flush>
        <div className="p-4 flex flex-wrap items-center gap-2 border-b border-line">
          <SearchBox placeholder="Search requests" id="tkSearch" value={q} onChange={setQ} />
          <Seg uiKey="tk-f" options={['Active', 'Open', 'In progress', 'Resolved', 'Closed', 'All']} value={f} onChange={setF} />
          {scopes ? <><span className="flex-1" /><Seg uiKey="tk-scope" options={scopes} value={scope} onChange={setScope} /></> : null}
        </div>
        {list.length ? <Table cols={['Request', 'Subject', 'Raised by', 'Assigned to', 'Priority', 'Status', 'Created', '']}>
          {list.map(t => <tr key={t.id} className="hover:bg-ink/[.02] cursor-pointer" onClick={() => view(t.id)}>
            <Td><span className="font-mono !text-ink font-semibold">{t.id}</span></Td>
            <Td><div className="font-semibold">{t.subj}{t.escalated ? <span className="ml-1.5 align-middle" data-escalated={t.id}><Pill tone="bad">Escalated</Pill></span> : null}</div><div className="text-[11.5px] text-muted">{t.cat}</div></Td>
            <Td><PersonCell name={t.by} /></Td><Td><PersonCell name={t.assignee} /></Td>
            <Td><Pill tone={priTone(t.pri)}>{t.pri}</Pill></Td><Td><Pill tone={TK_ST[t.status]}>{t.status}</Pill></Td>
            <Td className="num text-muted whitespace-nowrap">{fmtD(t.created)}</Td>
            <Td><span className="inline-flex items-center gap-1 text-muted text-[11.5px]"><Icon name="message-square" className="w-3.5 h-3.5" />{t.thread.length}</span></Td>
          </tr>)}
        </Table> : <EmptyRow>{!db.ticketsLoaded && loading ? 'Loading requests…' : 'No requests in this view.'}</EmptyRow>}
      </Card>
      <div className="mt-3">
        <Card title="Service levels" flush sub={`Targets: High ${TK_SLA.High} day, Medium ${TK_SLA.Medium} days, Low ${TK_SLA.Low} days. ${late} request${late === 1 ? '' : 's'} past target.`}>
          {act.length ? <Table cols={['Request', 'Priority', 'Owner', { t: 'Age' }, 'Resolve by', 'SLA']}>
            {act.map(t => { const due = tkDue(t); return <tr key={t.id} className="cursor-pointer hover:bg-ink/[.02]" onClick={() => view(t.id)}>
              <Td><span className="font-mono !text-ink font-semibold">{t.id}</span> <span className="text-muted">{t.subj}</span>{t.escalated ? <span className="ml-1.5 align-middle"><Pill tone="bad">Escalated</Pill></span> : null}</Td>
              <Td><Pill tone={priTone(t.pri)}>{t.pri}</Pill></Td><Td><PersonCell name={t.assignee} /></Td>
              <Td className="num text-center">{daysBetween(t.created, TODAY) + ' d'}</Td><Td className="num whitespace-nowrap">{fmtD(due)}</Td>
              <Td>{due < TODAY ? <Pill tone="bad">Overdue {daysBetween(due, TODAY)} d</Pill> : due === TODAY ? <Pill tone="warn">Due today</Pill> : <Pill tone="good">On track</Pill>}</Td>
            </tr>; })}
          </Table> : <EmptyRow>Nothing open.</EmptyRow>}
        </Card>
      </div>
    </>
  );
}
