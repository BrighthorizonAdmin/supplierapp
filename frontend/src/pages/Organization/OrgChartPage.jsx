import { useState } from 'react';
import { Link } from 'react-router-dom';
import PageHead from '../../components/common/PageHead.jsx';
import Card from '../../components/common/Card.jsx';
import Icon from '../../components/common/Icon.jsx';
import Avatar from '../../components/common/Avatar.jsx';
import Seg from '../../components/common/Seg.jsx';
import Button from '../../components/common/Button.jsx';
import EmployeeProfileModal from '../../components/modals/EmployeeProfileModal.jsx';
import { useStore } from '../../store/store.js';
import { isHR } from '../../utils/hr.js';
import { openModal } from '../../utils/ui.js';

// Builds the reporting tree from each employee's "Reports to". Top-level nodes: no manager, or a manager who is not
// an active employee. A loop in saved data (A → B → A) is cut where it repeats, so the page always renders.
export function buildTree(emp) {
  const byMgr = new Map();
  emp.forEach(e => { if (!byMgr.has(e.mgr)) byMgr.set(e.mgr, []); byMgr.get(e.mgr).push(e); });
  const names = new Set(emp.map(e => e.name));
  const seen = new Set();
  const node = e => { seen.add(e.name); const kids = (byMgr.get(e.name) || []).filter(k => !seen.has(k.name)).map(node); return { e, kids, size: kids.reduce((a, k) => a + 1 + k.size, 0) }; };
  const roots = emp.filter(e => e.mgr === '—' || !names.has(e.mgr)).map(node);
  // anyone still unseen sits in a loop: show them as top-level so nobody disappears
  emp.forEach(e => { if (!seen.has(e.name)) roots.push(node(e)); });
  return roots;
}

export default function OrgChartPage() {
  const { db } = useStore();
  const [view, setView] = useState('Reporting lines');
  const [closed, setClosed] = useState(() => new Set());
  const emp = db.emp.filter(e => e.st !== 'Exited');
  const roots = buildTree(emp);
  const open = e => openModal(<EmployeeProfileModal id={e.id} />);
  const toggle = n => setClosed(s => { const x = new Set(s); x.has(n) ? x.delete(n) : x.add(n); return x; });
  const managers = emp.filter(e => emp.some(x => x.mgr === e.name)).map(e => e.name);

  const Tree = ({ t }) => {
    const { e, kids, size } = t, root = e.mgr === '—', shut = closed.has(e.name);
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
        <Seg uiKey="org-view" options={['Reporting lines', 'Departments', 'Locations']} value={view} onChange={setView} />
        {isHR() ? <Link to="/hr-employees/new" className="btn btn-p"><Icon name="user-plus" />Add employee</Link> : null}
      </PageHead>
      {body}
      <div className="grid sm:grid-cols-3 gap-3 mt-3">{[['Super Admin', 'Full access to every workspace and setting', 'shield'], ['Managers', 'See and approve for everyone under them', 'git-fork'], ['Employees', 'Self-service: own leave, attendance and payslips', 'user']].map(([a, b, ic]) => <div key={a} className="panel p-4 flex gap-3"><span className="w-9 h-9 rounded-[8px] grid place-items-center bg-acc/10 text-acc"><Icon name={ic} /></span><div><div className="text-[13px] font-semibold">{a}</div><div className="text-[12px] text-muted">{b}</div></div></div>)}</div>
    </>
  );
}
