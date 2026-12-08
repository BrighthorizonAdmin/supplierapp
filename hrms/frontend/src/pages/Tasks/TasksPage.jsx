import { useState } from 'react';
import { useStore } from '../../store/store.js';
import { managerApi, tasksApi } from '../../api/services.js';
import { act, submit } from '../../utils/act.js';
import { isHR, reportsUnder } from '../../utils/hr.js';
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
import { Progress, StatRow } from '../../components/common/misc.jsx';
import SearchBox, { matches } from '../../components/common/SearchBox.jsx';

const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
const PRI_TONE = { Low: 'neu', Medium: 'info', High: 'warn', Urgent: 'bad' };
const open = t => t.status === 'To do' || t.status === 'In progress';

// Assign (POST /api/manager/tasks) or edit (PATCH /api/manager/tasks/:id). The server checks the person is in the caller's team.
function TaskModal({ t, people }) {
  const onSubmit = d => {
    const body = { title: d.title, description: d.description, priority: d.priority, due: d.due };
    if (t) return submit(() => managerApi.updateTask(t.id, { ...body, status: d.status }), { reload: ['tasks'] });
    return submit(() => managerApi.createTask({ ...body, employeeId: d.employeeId }), { reload: ['tasks'] });
  };
  return (
    <Modal title={t ? 'Edit task' : 'Assign a task'} sub={t ? `Assigned to ${t.name}` : 'The person sees it under their tasks.'} submit={t ? 'Save' : 'Assign'} onSubmit={onSubmit}>
      <FieldGrid>
        {t ? null : <Field name="employeeId" label="Assign to" type="select" req span options={people} />}
        <Field name="title" label="Title" req span value={t ? t.title : ''} />
        <Field name="description" label="Details" type="textarea" span value={t ? t.desc : ''} />
        <Field name="priority" label="Priority" type="select" options={PRIORITIES} value={t ? t.priority : 'Medium'} />
        <Field name="due" label="Due date" type="date" req value={t ? t.due : TODAY} />
        {t ? <Field name="status" label="Status" type="select" options={['To do', 'In progress', 'Done']} value={t.status} /> : null}
      </FieldGrid>
    </Modal>
  );
}

// The assignee's own update (PATCH /api/tasks/:id/status).
function ProgressModal({ t }) {
  return (
    <Modal title="Update progress" sub={t.title} submit="Save" onSubmit={d => submit(() => tasksApi.setStatus(t.id, d.status, Number(d.progress)), { reload: ['tasks'] })}>
      <FieldGrid>
        <Field name="status" label="Status" type="select" options={['To do', 'In progress', 'Done']} value={t.status} />
        <Field name="progress" label="Progress (%)" type="number" min={0} max={100} step={5} value={t.progress} />
      </FieldGrid>
    </Modal>
  );
}

export default function TasksPage() {
  const { db, user, role } = useStore();
  const me = user.name;
  const lead = role !== 'employee';
  const [tab, setTab] = useUiKey('task-tab', lead ? 'Team' : 'Mine');
  const [f, setF] = useUiKey('task-f', 'Open');
  const [q, setQ] = useState('');
  const team = lead ? (isHR() ? db.emp.filter(e => e.name !== me && e.st !== 'Exited') : db.emp.filter(e => reportsUnder(me).includes(e.name) && e.st !== 'Exited')) : [];
  const people = team.map(e => [e.id, `${e.name} · ${e.des}`]);
  const view = lead ? tab : 'Mine';
  const list = db.tasks.filter(t => (view === 'Mine' ? t.name === me : t.name !== me));
  const rows = list.filter(t => f === 'All' || (f === 'Open' ? open(t) : f === 'Overdue' ? t.overdue : t.status === f));
  const count = s => list.filter(t => t.status === s).length;
  return (
    <>
      <PageHead title="Tasks" sub={lead ? 'Work you assign to your team and the tasks assigned to you.' : 'Tasks your manager has assigned to you.'}>
        {lead && people.length ? <Button kind="p" icon="plus" onClick={() => openModal(<TaskModal people={people} />)}>Assign a task</Button> : null}
      </PageHead>
      <StatRow items={[['To do', count('To do')], ['In progress', count('In progress')], ['Overdue', list.filter(t => t.overdue).length, '', list.some(t => t.overdue) ? 'bad' : ''], ['Done', count('Done')]]} />
      <Card flush>
        <div className="p-4 flex flex-wrap items-center gap-2 border-b border-line">
          {lead ? <Seg uiKey="task-tab" options={[['Team', 'Team'], ['Mine', 'Mine']]} value={view} onChange={setTab} /> : null}
          <SearchBox placeholder="Search tasks or people" id="taskSearch" value={q} onChange={setQ} />
          <Seg uiKey="task-f" options={['Open', 'Overdue', 'Done', 'Cancelled', 'All']} value={f} onChange={setF} />
        </div>
        {rows.length ? <Table cols={[view === 'Mine' ? 'Assigned by' : 'Assigned to', 'Task', 'Priority', 'Due', 'Progress', 'Status', '']}>
          {rows.map(t => matches(q, t.title, t.desc, t.name, t.by) ? <tr key={t.id}>
            <Td><PersonCell name={view === 'Mine' ? t.by : t.name} /></Td>
            <Td><div className="font-semibold">{t.title}</div>{t.desc ? <div className="text-[11.5px] text-muted max-w-[340px] truncate">{t.desc}</div> : null}</Td>
            <Td><Pill tone={PRI_TONE[t.priority] || 'neu'}>{t.priority}</Pill></Td>
            <Td className={`num whitespace-nowrap ${t.overdue ? 'x-bad font-semibold' : ''}`}>{fmtD(t.due)}</Td>
            <Td><div className="w-24"><Progress pct={t.progress} /></div><div className="text-[11px] text-muted num mt-0.5">{t.progress}%</div></Td>
            <Td><Pill tone={ST_TONE[t.status] || 'neu'}>{t.status}</Pill></Td>
            <Td className="text-right whitespace-nowrap">
              {view === 'Mine' && open(t) ? <Button kind="s !h-7" icon="pencil" onClick={() => openModal(<ProgressModal t={t} />)}>Update</Button> : null}
              {view !== 'Mine' && open(t) ? <span className="inline-flex gap-1.5">
                <Button kind="s !h-7" icon="pencil" onClick={() => openModal(<TaskModal t={t} />)}>Edit</Button>
                <Button kind="s !h-7" icon="x" onClick={() => act(() => managerApi.cancelTask(t.id), { reload: ['tasks'] })}>Cancel</Button>
              </span> : null}
            </Td>
          </tr> : null)}
        </Table> : <EmptyRow>{view === 'Mine' ? 'No tasks here.' : 'No team tasks here.'}</EmptyRow>}
      </Card>
    </>
  );
}
