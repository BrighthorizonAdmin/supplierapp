import { useState } from 'react';
import { useStore } from '../../store/store.js';
import { managerApi, worklogsApi } from '../../api/services.js';
import { act, submit } from '../../utils/act.js';
import { ST_TONE, TODAY } from '../../data/constants.js';
import { fmtD } from '../../utils/format.js';
import { openModal, useUiKey } from '../../utils/ui.js';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Seg from '../../components/common/Seg.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import Pill from '../../components/common/Pill.jsx';
import { PersonCell } from '../../components/common/Avatar.jsx';
import Button from '../../components/common/Button.jsx';
import Modal, { FieldGrid } from '../../components/common/Modal.jsx';
import Field from '../../components/common/Field.jsx';
import { StatRow } from '../../components/common/misc.jsx';
import SearchBox, { matches } from '../../components/common/SearchBox.jsx';
import RejectModal from '../../components/modals/RejectModal.jsx';

const sum = list => Math.round(list.reduce((a, w) => a + (w.hours || 0), 0) * 100) / 100;

// Own entry: POST /api/worklogs or PUT /api/worklogs/:id (an edited entry goes back to Submitted)
function LogModal({ w }) {
  const onSubmit = d => {
    const body = { date: d.date, start: d.start, end: d.end, task: d.task, project: d.project };
    return submit(() => (w ? worklogsApi.edit(w.id, body) : worklogsApi.add(body)), { reload: ['worklogs'] });
  };
  return (
    <Modal title={w ? 'Edit entry' : 'Log time'} sub={w && w.status === 'Rejected' ? `Rejected: ${w.comment}. Saving sends it for approval again.` : 'Your manager approves each entry.'} submit="Save" onSubmit={onSubmit}>
      <FieldGrid>
        <Field name="date" label="Date" type="date" req max={TODAY} value={w ? w.date : TODAY} />
        <Field name="project" label="Project" value={w ? w.project : ''} />
        <Field name="start" label="Start" type="time" req value={w ? w.start : '09:30'} />
        <Field name="end" label="End" type="time" req value={w ? w.end : '13:00'} />
        <Field name="task" label="What you worked on" type="textarea" req span value={w ? w.task : ''} />
      </FieldGrid>
    </Modal>
  );
}

export default function TimesheetsPage() {
  const { db, role } = useStore();
  const lead = role !== 'employee';
  const [tab, setTab] = useUiKey('ts-tab', lead ? 'Team' : 'Mine');
  const [f, setF] = useUiKey('ts-f', 'All');
  const [q, setQ] = useState('');
  const view = lead ? tab : 'Mine';
  const list = view === 'Mine' ? db.worklogs : db.teamLogs;
  const rows = list.filter(w => f === 'All' || w.status === f);
  const reject = w => openModal(<RejectModal onReject={reason => submit(() => managerApi.rejectEntry(w.id, reason), { reload: ['worklogs'] })} />);
  return (
    <>
      <PageHead title="Timesheets" sub="Time logged against work in the last 30 days. Approved entries cannot be changed.">
        <Button kind="p" icon="plus" onClick={() => openModal(<LogModal />)}>Log time</Button>
      </PageHead>
      <StatRow items={[['Hours logged', sum(list)], ['Waiting for approval', list.filter(w => w.status === 'Submitted').length], ['Approved hours', sum(list.filter(w => w.status === 'Approved'))], ['Rejected', list.filter(w => w.status === 'Rejected').length]]} />
      <Card flush>
        <div className="p-4 flex flex-wrap items-center gap-2 border-b border-line">
          {lead ? <Seg uiKey="ts-tab" options={[['Team', 'Team'], ['Mine', 'Mine']]} value={view} onChange={setTab} /> : null}
          <SearchBox placeholder="Search by person, task or project" id="tsSearch" value={q} onChange={setQ} />
          <Seg uiKey="ts-f" options={['All', 'Submitted', 'Approved', 'Rejected']} value={f} onChange={setF} />
        </div>
        {rows.length ? <Table cols={[...(view === 'Mine' ? [] : ['Employee']), 'Date', 'Time', { t: 'Hours', r: 1 }, 'Work', 'Status', '']}>
          {rows.map(w => matches(q, w.name, w.task, w.project) ? <tr key={w.id}>
            {view === 'Mine' ? null : <Td><PersonCell name={w.name} /></Td>}
            <Td className="num whitespace-nowrap">{fmtD(w.date)}</Td>
            <Td className="num whitespace-nowrap text-muted">{`${w.start} – ${w.end}`}</Td>
            <Td className="num text-right">{w.hours}</Td>
            <Td><div>{w.task}</div>{w.project ? <div className="text-[11px] text-muted">{w.project}</div> : null}{w.status === 'Rejected' && w.comment ? <div className="text-[11px] x-bad mt-0.5">Rejected: {w.comment}</div> : null}</Td>
            <Td><Pill tone={ST_TONE[w.status] || 'neu'}>{w.status}</Pill></Td>
            <Td className="text-right whitespace-nowrap">
              {view === 'Mine' && w.status !== 'Approved' ? <span className="inline-flex gap-1.5">
                <Button kind="s !h-7" icon="pencil" onClick={() => openModal(<LogModal w={w} />)}>Edit</Button>
                <Button kind="s !h-7" icon="trash-2" aria-label="Delete entry" onClick={() => act(() => worklogsApi.remove(w.id), { reload: ['worklogs'] })} />
              </span> : null}
              {view !== 'Mine' && w.status === 'Submitted' ? <span className="inline-flex gap-1.5">
                <Button kind="s !h-7" icon="x" onClick={() => reject(w)}>Reject</Button>
                <Button kind="p !h-7" icon="check" onClick={() => act(() => managerApi.approveEntry(w.id), { reload: ['worklogs'] })}>Approve</Button>
              </span> : null}
            </Td>
          </tr> : null)}
        </Table> : <EmptyRow>No timesheet entries here.</EmptyRow>}
      </Card>
    </>
  );
}
