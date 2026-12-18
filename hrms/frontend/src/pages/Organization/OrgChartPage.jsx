import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Icon from '../../components/common/Icon.jsx';
import Avatar from '../../components/common/Avatar.jsx';
import Seg from '../../components/common/Seg.jsx';
import Button from '../../components/common/Button.jsx';
import { openEmployee } from '../../components/modals/EmployeeProfileModal.jsx';
import { employeesApi } from '../../api/services.js';
import { errorText } from '../../api/client.js';
import { isHR } from '../../utils/hr.js';
import { openModal } from '../../utils/ui.js';

// HR-029: the reporting tree comes from the server (GET /api/employees/org-tree), built from "Reports to" by record, with the
// office / department filter applied there. A loop already in the data is cut by the server and listed in `loops`.
const toNode = n => ({ e: { id: n.id, name: n.name, des: n.des, dep: n.dep, loc: n.loc }, kids: n.reports.map(toNode), size: n.size, root: !!n.root, loop: !!n.loop });

export default function OrgChartPage() {
  const [view, setView] = useState('Reporting lines');
  const [closed, setClosed] = useState(() => new Set());
  const [office, setOffice] = useState(''), [dept, setDept] = useState('');
  const [data, setData] = useState(null);
  useEffect(() => {
    let live = true;
    employeesApi.orgTree({ office, dep: dept }).then(r => live && setData(r)).catch(err => live && setData({ error: errorText(err) }));
    return () => { live = false; };
  }, [office, dept]);
  const opts = k => (data && (k === 'loc' ? data.offices : data.departments)) || [];
  const emp = (data && data.people) || [];
  const roots = data && data.roots ? data.roots.map(toNode) : [];
  const open = e => openEmployee(e.id);
  const toggle = n => setClosed(s => { const x = new Set(s); x.has(n) ? x.delete(n) : x.add(n); return x; });
  const managers = emp.filter(e => emp.some(x => x.mgr === e.name)).map(e => e.name);

  const Tree = ({ t }) => {
    const { e, kids, size, root } = t, shut = closed.has(e.name);
    return (
      <li>
        <button className={`w-[140px] panel ${root ? 'ring-2 ring-acc' : ''} p-2.5 flex flex-col items-center text-center gap-1.5 hover:ring-2 hover:ring-acc/40`} onClick={() => open(e)}>
          <Avatar name={e.name} className="w-10 h-10 text-xs" />
          <div className="text-[12px] font-semibold leading-tight">{e.name}</div>
          <div className="text-[11px] text-muted leading-tight">{e.des}</div>
          {size ? <span className="text-[10.5px] font-semibold text-acc">{size} in team</span> : null}
        </button>
        {kids.length ? <div className="relative h-0 z-10"><button type="button" className="absolute left-1/2 -translate-x-1/2 -top-2.5 h-5 px-1.5 rounded-full bg-surface shadow-[0_0_0_1px_var(--hair)] text-[10.5px] font-semibold text-muted hover:text-ink inline-flex items-center gap-0.5" aria-expanded={!shut} aria-label={`${shut ? 'Show' : 'Hide'} ${e.name}'s team`} title={`${shut ? 'Show' : 'Hide'} team`} onClick={() => toggle(e.name)}><Icon name={shut ? 'chevron-down' : 'chevron-up'} className="w-3 h-3" />{kids.length}</button></div> : null}
        {kids.length && !shut ? <ul>{kids.map(k => <Tree key={k.e.id} t={k} />)}</ul> : null}
      </li>
    );
  };

  let body;
  if (view === 'Reporting lines') body = <div className="panel p-8 overflow-x-auto scroll-thin"><div className="tree min-w-max mx-auto w-fit"><ul>{roots.map(t => <Tree key={t.e.id} t={t} />)}</ul></div></div>;
  else {
    const key = view === 'Departments' ? 'dep' : 'loc'; const groups = [...new Set(emp.map(e => e[key]))];
    body = <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">{groups.map(g => (
      <Card key={g} title={<>{g} <span className="text-muted font-body font-normal text-[12px]">{emp.filter(e => e[key] === g).length}</span></>}>
        <div className="flex flex-col gap-1">{emp.filter(e => e[key] === g).map(e => <button key={e.id} className="flex items-center gap-2.5 p-1.5 -mx-1.5 rounded-[8px] hover:bg-[rgb(var(--fill))] text-left" onClick={() => open(e)}><Avatar name={e.name} className="w-7 h-7 text-[10px]" /><span className="flex-1"><span className="block text-[12.5px] font-semibold">{e.name}</span><span className="block text-[11px] text-muted">{e.des}</span></span></button>)}</div>
      </Card>
    ))}</div>;
  }
  return (
    <>
      <PageHead title="Org chart" sub="Built from “Reports to” on each employee. Reporting lines also decide data access.">
        {view === 'Reporting lines' ? (closed.size ? <Button icon="chevrons-up-down" onClick={() => setClosed(new Set())}>Expand all</Button> : <Button icon="chevrons-down-up" onClick={() => setClosed(new Set(managers))}>Collapse all</Button>) : null}
        {[['office', office, setOffice, opts('loc'), 'All offices'], ['department', dept, setDept, opts('dep'), 'All departments']].map(([k, v, set, list, all]) => <select key={k} aria-label={`Filter by ${k}`} className="field !h-9 !w-auto text-[12.5px]" value={v} onChange={ev => set(ev.target.value)}><option value="">{all}</option>{list.map(o => <option key={o} value={o}>{o}</option>)}</select>)}
        <Seg uiKey="org-view" options={['Reporting lines', 'Departments', 'Locations']} value={view} onChange={setView} />
        {isHR() ? <Link to="/hr-employees/new" className="btn btn-p"><Icon name="user-plus" />Add employee</Link> : null}
      </PageHead>
      {data && data.loops && data.loops.length && isHR() ? <div className="rounded-[10px] t-warn p-3 text-[12.5px] mb-3" data-org-loops="">{`${data.loops.length} ${data.loops.length === 1 ? 'person is' : 'people are'} in a reporting loop (${data.loops.join(', ')}). Fix "Reports to" on their records.`}</div> : null}
      {!data ? <div className="panel p-10 text-center text-muted text-[12.5px]" role="status">Loading…</div> : data.error ? <div className="panel p-10 text-center text-[12.5px]">{data.error}</div> : emp.length ? body : <div className="panel p-10 text-center text-muted text-[12.5px]">Nobody matches these filters.</div>}
      <div className="grid sm:grid-cols-3 gap-3 mt-3">{[['Super Admin', 'Full access to every workspace and setting', 'shield'], ['Managers', 'See and approve for everyone under them', 'git-fork'], ['Employees', 'Self-service: own leave, attendance and payslips', 'user']].map(([a, b, ic]) => <div key={a} className="panel p-4 flex gap-3"><span className="w-9 h-9 rounded-[8px] grid place-items-center bg-acc/10 text-acc"><Icon name={ic} /></span><div><div className="text-[13px] font-semibold">{a}</div><div className="text-[12px] text-muted">{b}</div></div></div>)}</div>
    </>
  );
}
