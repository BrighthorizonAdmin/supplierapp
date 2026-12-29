import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Button from '../../components/common/Button.jsx';
import Icon from '../../components/common/Icon.jsx';
import Avatar, { PersonCell } from '../../components/common/Avatar.jsx';
import Pill, { StatusPill } from '../../components/common/Pill.jsx';
import Table, { Td, EmptyRow } from '../../components/common/Table.jsx';
import SearchBox from '../../components/common/SearchBox.jsx';
import Seg from '../../components/common/Seg.jsx';
import { RejNote } from '../../components/common/misc.jsx';
import { openEmployee } from '../../components/modals/EmployeeProfileModal.jsx';
import DocumentsPage from '../Documents/DocumentsPage.jsx';
import ExitPage from '../Exit/ExitPage.jsx';
import RejectModal from '../../components/modals/RejectModal.jsx';
import { BulkUpdateModal } from '../../components/modals/EmployeeChangeModals.jsx';
import { useStore } from '../../store/store.js';
import { correctionsApi, employeesApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { act, submit } from '../../utils/act.js';
import { DEPTS, EMP_FIELDS, ST_TONE, EMP_STATUS, EMP_TYPES } from '../../data/constants.js';
import { inScope, isHR, canUseTemplates, empDocs } from '../../utils/hr.js';
import { fmtDY } from '../../utils/format.js';
import { saveResponse } from '../../utils/docs.js';
import { openModal, toast } from '../../utils/ui.js';

// from the attendance records (server); nobody is shown as present without a check-in
const TODAY_TONE = { Present: 'good', Late: 'warn', 'Half day': 'info', 'On leave': 'warn', Absent: 'bad', Holiday: 'vio' };
const docsShort = e => { const n = empDocs(e).length; return n ? `${n} file${n === 1 ? '' : 's'}` : <span className="text-muted">None</span>; };

export default function EmployeesPage() {
  const { db } = useStore();
  const [dept, setDept] = useState('All');
  const [view, setView] = useState('table');
  const [q, setQ] = useState('');
  const [office, setOffice] = useState(''), [status, setStatus] = useState(''), [etype, setEtype] = useState('');
  // the tab is in the address (#/hr-employees?tab=documents) so links and the Back button keep it
  const [sp, setSp] = useSearchParams();
  const tab = ['documents', 'resigned'].includes(sp.get('tab')) ? sp.get('tab') : 'list';
  const setTab = k => setSp(k === 'list' ? {} : { tab: k }, { replace: true });
  const resigned = db.exits.filter(x => inScope(x.name)).length;
  // HR-018: one page of the list at a time, filtered and counted by the server (GET /api/employees)
  const PAGE = 25, [page, setPage] = useState(1), [term, setTerm] = useState('');
  const [d, setD] = useState({ employees: [], total: 0, pages: 1, facets: null, loading: true });
  useEffect(() => { const t = setTimeout(() => { setTerm(q.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  const query = { q: term, dep: dept === 'All' ? '' : dept, loc: office, st: status, type: etype, ...(isHR() ? { includeInactive: 1 } : {}) };
  const pick = set => v => { set(v); setPage(1); };
  // db.emp is replaced after every saved change, so the list follows it
  useEffect(() => {
    let live = true; setD(x => ({ ...x, loading: true }));
    employeesApi.list({ ...query, page, limit: PAGE, facets: 1 }).then(r => live && setD({ ...r, loading: false })).catch(e => live && setD(x => ({ ...x, loading: false, error: errorText(e) })));
    return () => { live = false; };
  }, [term, dept, office, status, etype, page, db.emp]); // eslint-disable-line react-hooks/exhaustive-deps
  const fc = d.facets || { total: 0, department: {}, office: {}, status: {}, type: {}, current: { people: 0, probation: 0, onLeave: 0 } };
  const uniq = (base, k) => [...new Set([...base, ...Object.keys(fc[k])])].filter(Boolean).sort();
  const filters = [['Office', office, pick(setOffice), uniq((db.offices || []).map(o => o.name || o), 'office')], ['Status', status, pick(setStatus), uniq(EMP_STATUS, 'status')], ['Type', etype, pick(setEtype), uniq(EMP_TYPES, 'type')]];
  const filtered = office || status || etype || term;
  // people working here now; an older server without these counts falls back to the list totals instead of breaking the page
  const cur = fc.current || { people: fc.total - (fc.status.Exited || 0), probation: fc.status.Probation || 0, onLeave: fc.status['On leave'] || 0 };
  const n = k => fc.department[k] || 0;
  const open = e => openEmployee(e.id);
  const shown = d.employees;
  // the file has every match, not only the page on screen
  const exportCsv = async () => {
    // HR-018: the server makes the file (same filters and search as the list, every page) and records the export in the audit log
    try {
      await saveResponse(await employeesApi.exportCsv(query));
      toast('Employee list downloaded');
    } catch (e) { toast(errorText(e)); }
  };

  const rows = shown.map(e => { const t = e.today; return (
    <tr key={e.id} className={`hover:bg-ink/[.02] cursor-pointer ${e.st === 'Exited' ? 'opacity-50' : ''}`} onClick={() => open(e)}>
      <Td><div className="flex items-center gap-3"><Avatar name={e.name} className="w-8 h-8 text-[11px]" /><div><div className="font-semibold">{e.name}</div><div className="font-mono">{e.id}</div></div></div></Td>
      <Td>{e.des}</Td><Td>{e.dep}</Td>
      <Td>{e.mgr === '—' ? <span className="text-muted">—</span> : <div className="flex items-center gap-2 whitespace-nowrap"><Avatar name={e.mgr} className="w-6 h-6 text-[9px]" />{e.mgr}</div>}</Td>
      <Td>{e.loc}</Td><Td className="num text-muted whitespace-nowrap">{fmtDY(e.doj)}</Td><Td className="num whitespace-nowrap">{docsShort(e)}</Td>
      <Td><StatusPill status={e.st} /></Td>
      <Td>{t ? <Pill tone={TODAY_TONE[t] || 'neu'}>{t}</Pill> : <span className="text-muted">—</span>}</Td>
      <Td><button className="icon-btn" aria-label={`Open ${e.name}`} onClick={ev => { ev.stopPropagation(); open(e); }}><Icon name="ellipsis" /></button></Td>
    </tr>
  ); });
  const cards = <div className="p-4 grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">{shown.map(e => (
    <button key={e.id} className={`text-left rounded-[12px] p-4 shadow-[0_0_0_1px_var(--hair)] hover:bg-[rgb(var(--fill))] ${e.st === 'Exited' ? 'opacity-50' : ''}`} data-card="" onClick={() => open(e)}><div className="flex items-start justify-between"><Avatar name={e.name} className="w-11 h-11 text-[13px]" /><StatusPill status={e.st} /></div><div className="mt-3 font-semibold text-[13.5px]">{e.name}</div><div className="text-[12px] text-muted">{e.des}</div><div className="mt-3 pt-3 border-t border-line flex justify-between text-[11.5px] text-muted"><span>{e.dep} · {e.loc}</span><span className="font-mono">{e.id}</span></div></button>
  ))}</div>;

  return (
    <>
      <PageHead title="Employees" sub={`${cur.people} people · ${cur.probation} on probation · ${cur.onLeave} on leave`}>
        <Button icon="download" data-export="employees" disabled={!d.total} title={d.total ? undefined : 'Nothing to export'} onClick={exportCsv}>Export</Button>
        {isHR() ? <Link to="/hr-employees/new" className="btn btn-p"><Icon name="user-plus" />Add employee</Link> : null}
      </PageHead>
      {canUseTemplates() ? <nav className="tabs-x flex gap-1 mb-3 border-b border-line" aria-label="Employee views">
        {[['list', 'Employees', fc.total], ['resigned', 'Resigned', resigned], ['documents', 'Documents', db.docs.filter(d => d.emp !== 'All' && inScope(d.emp) && (isHR() || !d.restricted)).length]].map(([k, label, c]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`px-3 py-2 text-[13px] font-medium whitespace-nowrap border-b-2 -mb-px ${tab === k ? 'border-acc text-ink' : 'border-transparent text-muted hover:text-ink'}`}>{label} <span className="text-[11px] text-muted">{c}</span></button>
        ))}
      </nav> : null}
      {tab === 'documents' && canUseTemplates() ? <DocumentsPage embedded /> : tab === 'resigned' && canUseTemplates() ? <ExitPage embedded /> : <>
      <Card flush>
        <div className="p-4 flex flex-wrap items-center gap-2 border-b border-line">
          <SearchBox placeholder="Search by name, ID or designation" id="empSearch" value={q} onChange={setQ} />
          <Seg uiKey="emp-dept" options={[[`All ${fc.total}`, 'All'], ...[...new Set([...((db.masters && db.masters.departments) || DEPTS), ...Object.keys(fc.department)])].filter(n).map(d => [`${d} ${n(d)}`, d])]} value={dept} onChange={pick(setDept)} />
          {filters.map(([label, v, set, opts]) => <select key={label} aria-label={`Filter by ${label.toLowerCase()}`} className="field !h-8 !w-auto text-[12.5px]" value={v} onChange={ev => set(ev.target.value)}><option value="">{label === 'Status' ? 'All statuses' : `All ${label.toLowerCase()}s`}</option>{opts.map(o => <option key={o} value={o}>{o === 'Exited' ? 'Resigned' : o}</option>)}</select>)}
          {filtered ? <button type="button" className="btn btn-g !h-8 text-[12px]" onClick={() => { setOffice(''); setStatus(''); setEtype(''); setQ(''); setPage(1); }}><Icon name="x" />Clear</button> : null}
          <span className="flex-1" />
          <Seg uiKey="emp-view" options={[[<Icon key="l" name="list" className="w-4 h-4" />, 'table'], [<Icon key="g" name="layout-grid" className="w-4 h-4" />, 'cards']]} value={view} onChange={setView} />
        </div>
        {d.error ? <div className="p-10 text-center x-bad text-[12.5px]">{d.error}</div> : !shown.length ? <div className="p-10 text-center text-muted text-[12.5px]">{d.loading ? 'Loading…' : filtered ? 'No employees match these filters.' : 'No employees in this department yet.'}</div> : view === 'cards' ? cards
          : <Table cols={['Employee', EMP_FIELDS.des, EMP_FIELDS.dep, EMP_FIELDS.mgr, EMP_FIELDS.loc, EMP_FIELDS.doj, EMP_FIELDS.docs, EMP_FIELDS.st, 'Today', '']}>{rows}</Table>}
        {d.total ? <div className="p-3 flex items-center justify-end gap-2 border-t border-line text-[12px] text-muted" data-emp-pager=""><span>{`${(d.page - 1) * d.limit + 1}–${Math.min(d.page * d.limit, d.total)} of ${d.total}`}</span><Button kind="s !h-7 disabled:opacity-40" icon="chevron-left" disabled={d.page <= 1 || d.loading} onClick={() => setPage(d.page - 1)}>Previous</Button><Button kind="s !h-7 disabled:opacity-40" icon="chevron-right" disabled={d.page >= d.pages || d.loading} onClick={() => setPage(d.page + 1)}>Next</Button></div> : null}
      </Card>
      {isHR() ? <CorrectionRequests db={db} /> : null}
      </>}
    </>
  );
}

// HR: changes to restricted profile fields that employees asked for
function CorrectionRequests({ db }) {
  const reqs = db.corrReqs.slice().sort((a, b) => (a.status !== 'Pending') - (b.status !== 'Pending') || b.date.localeCompare(a.date));
  // POST /api/corrections/:id/approve writes the new value to the record; reject needs a reason the employee sees
  const approve = r => act(() => correctionsApi.approve(r.id), { reload: ['core'], ok: `${r.name}'s ${r.label.toLowerCase()} updated` });
  // HR-022: bank account, PAN and UAN arrive masked; the full values are asked for one request at a time (the server logs each view)
  const [full, setFull] = useState({});
  const showFull = async r => { try { const x = await correctionsApi.full(r.id); setFull(f => ({ ...f, [r.id]: x })); } catch (err) { toast(errorText(err)); } };
  const reject = r => openModal(<RejectModal onReject={reason => submit(() => correctionsApi.reject(r.id, reason), { reload: ['core'], ok: 'Correction rejected' })} />);
  return (
    <div className="mt-3">
      <Card title="Profile correction requests" sub="Employees ask for changes to restricted fields; HR checks the proof before the record changes" flush action={<Button icon="list-checks" data-modal="bulk" onClick={() => openModal(<BulkUpdateModal />)}>Bulk update</Button>}>
        {reqs.length ? <Table cols={['Employee', 'Field', 'Current', 'Requested', 'Reason and proof', 'Status', '']}>{reqs.map(r => (
          <tr key={r.id}>
            <Td><PersonCell name={r.name} /></Td><Td className="whitespace-nowrap">{r.label}</Td><Td><span className="text-muted" data-corr-old={r.id}>{(full[r.id] ? full[r.id].old : r.old) || '—'}</span></Td><Td><b className="font-semibold" data-corr-val={r.id}>{full[r.id] ? full[r.id].val : r.val}</b>{r.masked && !full[r.id] ? <button type="button" className="block text-[11px] text-acc mt-0.5 hover:underline" data-corr-full={r.id} onClick={() => showFull(r)}><Icon name="eye" className="w-3 h-3 inline -mt-0.5" /> View full details (logged)</button> : null}</Td>
            <Td><div className="text-muted">{r.reason}</div>{r.file ? <div className="text-[11px] inline-flex items-center gap-1 mt-0.5"><Icon name="paperclip" className="w-3 h-3" />{r.file}</div> : null}</Td>
            <Td><Pill tone={ST_TONE[r.status]}>{r.status}</Pill><RejNote reason={r.rejReason} /></Td>
            <Td>{r.status === 'Pending' ? <div className="flex gap-1.5"><button type="button" className="btn btn-s !h-7" onClick={() => approve(r)}><Icon name="check" />Approve</button><button type="button" className="icon-btn" aria-label="Reject" title="Reject" onClick={() => reject(r)}><Icon name="x" /></button></div> : null}</Td>
          </tr>
        ))}</Table> : <EmptyRow>No correction requests.</EmptyRow>}
      </Card>
    </div>
  );
}
