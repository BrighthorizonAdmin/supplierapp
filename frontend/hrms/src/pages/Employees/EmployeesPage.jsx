import { useState } from 'react';
import { Link } from 'react-router-dom';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Button from '../../components/common/Button.jsx';
import Icon from '../../components/common/Icon.jsx';
import Avatar, { PersonCell } from '../../components/common/Avatar.jsx';
import Pill, { StatusPill } from '../../components/common/Pill.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import SearchBox, { matches } from '../../components/common/SearchBox.jsx';
import Seg from '../../components/common/Seg.jsx';
import { RejNote } from '../../components/common/misc.jsx';
import EmployeeProfileModal from '../../components/modals/EmployeeProfileModal.jsx';
import RejectModal from '../../components/modals/RejectModal.jsx';
import { BulkUpdateModal } from '../../components/modals/EmployeeChangeModals.jsx';
import { useStore, update, audit } from '../../store/store.js';
import { DEPTS, EMP_FIELDS, ST_TONE } from '../../data/constants.js';
import { inScope, isHR, empDocs, todayStatus, empByName, histAdd } from '../../utils/hr.js';
import { fmtDY } from '../../utils/format.js';
import { downloadCSV } from '../../utils/csv.js';
import { openModal, toast } from '../../utils/ui.js';

const TODAY_TONE = { Present: 'good', 'On leave': 'warn', 'On site': 'info' };
const docsShort = e => { const n = empDocs(e).length; return n ? `${n} file${n === 1 ? '' : 's'}` : <span className="text-muted">None</span>; };

export default function EmployeesPage() {
  const { db } = useStore();
  const [dept, setDept] = useState('All');
  const [view, setView] = useState('table');
  const [q, setQ] = useState('');
  const all = db.emp.filter(e => inScope(e.name));
  const list = all.filter(e => dept === 'All' || e.dep === dept);
  const n = d => all.filter(e => e.dep === d).length;
  const active = all.filter(e => e.st !== 'Exited');
  const open = e => openModal(<EmployeeProfileModal id={e.id} />);
  const text = e => [e.name, e.id, e.des, e.dep, e.mgr, e.loc, fmtDY(e.doj), e.st, todayStatus(e)].join(' ');
  const shown = list.filter(e => matches(q, text(e)));
  const exportCsv = () => { downloadCSV('employees.csv', [['ID', 'Name', 'Role', 'Department', 'Location', 'Reports to', 'Joining date', 'Documents', 'Status', 'Today', 'Email'], ...all.map(e => [e.id, e.name, e.des, e.dep, e.loc, e.mgr, e.doj, empDocs(e).length, e.st, todayStatus(e) || '', e.email])]); toast('Downloaded employees.csv'); };

  const rows = shown.map(e => { const t = todayStatus(e); return (
    <tr key={e.id} className={`hover:bg-ink/[.02] cursor-pointer ${e.st === 'Exited' ? 'opacity-50' : ''}`} onClick={() => open(e)}>
      <Td><div className="flex items-center gap-3"><Avatar name={e.name} className="w-8 h-8 text-[11px]" /><div><div className="font-semibold">{e.name}</div><div className="font-mono">{e.id}</div></div></div></Td>
      <Td>{e.des}</Td><Td>{e.dep}</Td>
      <Td>{e.mgr === '—' ? <span className="text-muted">—</span> : <div className="flex items-center gap-2 whitespace-nowrap"><Avatar name={e.mgr} className="w-6 h-6 text-[9px]" />{e.mgr}</div>}</Td>
      <Td>{e.loc}</Td><Td className="num text-muted whitespace-nowrap">{fmtDY(e.doj)}</Td><Td className="num whitespace-nowrap">{docsShort(e)}</Td>
      <Td><StatusPill status={e.st} /></Td>
      <Td>{t ? <Pill tone={TODAY_TONE[t]}>{t}</Pill> : <span className="text-muted">—</span>}</Td>
      <Td><button className="icon-btn" aria-label={`Open ${e.name}`} onClick={ev => { ev.stopPropagation(); open(e); }}><Icon name="ellipsis" /></button></Td>
    </tr>
  ); });
  const cards = <div className="p-4 grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">{shown.map(e => (
    <button key={e.id} className={`text-left rounded-[12px] p-4 shadow-[0_0_0_1px_var(--hair)] hover:bg-[rgb(var(--fill))] ${e.st === 'Exited' ? 'opacity-50' : ''}`} data-card="" onClick={() => open(e)}><div className="flex items-start justify-between"><Avatar name={e.name} className="w-11 h-11 text-[13px]" /><StatusPill status={e.st} /></div><div className="mt-3 font-semibold text-[13.5px]">{e.name}</div><div className="text-[12px] text-muted">{e.des}</div><div className="mt-3 pt-3 border-t border-line flex justify-between text-[11.5px] text-muted"><span>{e.dep} · {e.loc}</span><span className="font-mono">{e.id}</span></div></button>
  ))}</div>;

  return (
    <>
      <PageHead title="Employees" sub={`${active.length} people · ${all.filter(e => e.st === 'Probation').length} on probation · ${all.filter(e => e.st === 'On leave').length} on leave`}>
        <Button icon="download" data-export="employees" onClick={exportCsv}>Export</Button>
        {isHR() ? <Link to="/hr-employees/new" className="btn btn-p"><Icon name="user-plus" />Add employee</Link> : null}
      </PageHead>
      <Card flush>
        <div className="p-4 flex flex-wrap items-center gap-2 border-b border-line">
          <SearchBox placeholder="Search by name, ID or designation" id="empSearch" value={q} onChange={setQ} />
          <Seg uiKey="emp-dept" options={[[`All ${all.length}`, 'All'], ...DEPTS.filter(n).map(d => [`${d} ${n(d)}`, d])]} value={dept} onChange={setDept} />
          <span className="flex-1" />
          <Seg uiKey="emp-view" options={[[<Icon key="l" name="list" className="w-4 h-4" />, 'table'], [<Icon key="g" name="layout-grid" className="w-4 h-4" />, 'cards']]} value={view} onChange={setView} />
        </div>
        {!list.length ? <div className="p-10 text-center text-muted text-[12.5px]">No employees in this department yet.</div> : view === 'cards' ? cards
          : <Table cols={['Employee', EMP_FIELDS.des, EMP_FIELDS.dep, EMP_FIELDS.mgr, EMP_FIELDS.loc, EMP_FIELDS.doj, EMP_FIELDS.docs, EMP_FIELDS.st, 'Today', '']}>{rows}</Table>}
      </Card>
      {isHR() ? <CorrectionRequests db={db} /> : null}
    </>
  );
}

// HR: changes to restricted profile fields that employees asked for
function CorrectionRequests({ db }) {
  const reqs = db.corrReqs.slice().sort((a, b) => (a.status !== 'Pending') - (b.status !== 'Pending') || b.date.localeCompare(a.date));
  const approve = r => { update(d => { const x = d.corrReqs.find(z => z.id === r.id), e = d.emp.find(z => z.name === x.name); e[x.field] = x.val; x.status = 'Approved'; histAdd(d, e.id, 'Profile correction', `${x.label} updated after checking ${x.file || 'the request'}`); audit(d, 'People', `Approved ${x.name}'s correction to ${x.label}`, x.id); }); toast(`${r.name}'s ${r.label.toLowerCase()} updated`); };
  const reject = r => openModal(<RejectModal onReject={reason => { update(d => { const x = d.corrReqs.find(z => z.id === r.id); x.status = 'Rejected'; x.rejReason = reason; audit(d, 'People', `Rejected ${x.name}'s correction to ${x.label}: ${reason}`, x.id); }); return 'Correction rejected'; }} />);
  return (
    <div className="mt-3">
      <Card title="Profile correction requests" sub="Employees ask for changes to restricted fields; HR checks the proof before the record changes" flush action={<Button icon="list-checks" data-modal="bulk" onClick={() => openModal(<BulkUpdateModal />)}>Bulk update</Button>}>
        {reqs.length ? <Table cols={['Employee', 'Field', 'Current', 'Requested', 'Reason and proof', 'Status', '']}>{reqs.map(r => (
          <tr key={r.id}>
            <Td><PersonCell name={r.name} /></Td><Td className="whitespace-nowrap">{r.label}</Td><Td><span className="text-muted">{r.old || '—'}</span></Td><Td><b className="font-semibold">{r.val}</b></Td>
            <Td><div className="text-muted">{r.reason}</div>{r.file ? <div className="text-[11px] inline-flex items-center gap-1 mt-0.5"><Icon name="paperclip" className="w-3 h-3" />{r.file}</div> : null}</Td>
            <Td><Pill tone={ST_TONE[r.status]}>{r.status}</Pill><RejNote reason={r.rejReason} /></Td>
            <Td>{r.status === 'Pending' ? <div className="flex gap-1.5"><button type="button" className="btn btn-s !h-7" onClick={() => approve(r)}><Icon name="check" />Approve</button><button type="button" className="icon-btn" aria-label="Reject" title="Reject" onClick={() => reject(r)}><Icon name="x" /></button></div> : null}</Td>
          </tr>
        ))}</Table> : <EmptyRow>No correction requests.</EmptyRow>}
      </Card>
    </div>
  );
}
