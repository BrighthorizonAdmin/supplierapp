import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../common/Icon.jsx';
import Tile from '../common/Tile.jsx';
import Avatar from '../common/Avatar.jsx';
import { useStore } from '../../store/store.js';
import { HR_NAV, SECC, PAL, MODS, MODG } from '../../data/constants.js';
import { canOpen, canApproveFor, isHR } from '../../utils/hr.js';
import { toast } from '../../utils/ui.js';
import { signOut } from '../../store/session.js';
import { reload } from '../../store/sync.js';
import { searchEmployee } from '../modals/EmployeeProfileModal.jsx';

// Left sidebar of the HRMS workspace, same markup as shell() in the original.
export default function Sidebar({ route, open }) {
  const { db, user } = useStore();
  const [menu, setMenu] = useState(false);
  useEffect(() => { if (!menu) return; const close = e => { if (!e.target.closest('#modMenu') && !e.target.closest('#modBtn')) setMenu(false); }; const esc = e => { if (e.key === 'Escape') setMenu(false); }; document.addEventListener('click', close); document.addEventListener('keydown', esc); return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', esc); }; }, [menu]);
  const dyn = {
    'hr-leave': db.leaves.filter(l => l.status === 'Pending' && (canApproveFor(l.name) || l.name === user.name)).length,
    'hr-helpdesk': db.tickets.filter(t => ['Open', 'In progress'].includes(t.status) && (isHR() || t.by === user.name || t.assignee === user.name)).length
  };
  const sections = HR_NAV.map(sec => ({ ...sec, i: sec.i.filter(it => canOpen(it[0])) })).filter(sec => sec.i.length);
  return (
    <aside className={`${open ? 'fixed inset-y-0 left-0 z-40 flex' : 'hidden'} lg:static lg:flex w-[232px] shrink-0 side flex-col`}>
      <div className="h-3" />
      <div className="px-2.5 relative">
        <button id="modBtn" className="w-full flex items-center gap-2.5 p-1.5 rounded-[10px] hover:bg-ink/5 text-left" aria-haspopup="true" onClick={() => setMenu(m => !m)}>
          <span className="tile tile-solid w-8 h-8 !rounded-[9px]" style={{ background: MODG.hr }}><Icon name={MODS.hr.icon} className="w-4 h-4" /></span>
          <span className="flex-1 leading-tight"><span className="block text-[13px] font-bold">{MODS.hr.full}</span><span className="block text-[10.5px] text-muted">Buvvas One</span></span>
          <Icon name="chevrons-up-down" className="w-3.5 h-3.5 text-muted" />
        </button>
        <div id="modMenu" className={`${menu ? '' : 'hidden'} absolute left-2.5 right-2.5 top-full mt-1 z-50 rounded-[12px] glass p-1.5 shadow-2xl ring-1 ring-black/10`}>
          {Object.entries(MODS).map(([k, x]) => (
            <Link key={k} to={k === 'hr' ? '/hr-dashboard' : `/${k}-dashboard`} onClick={() => setMenu(false)} className="flex items-center gap-2.5 px-2 py-1.5 rounded-[8px] hover:bg-acc hover:text-accfg group"><span className="tile tile-solid w-7 h-7 !rounded-[7px]" style={{ background: MODG[k] }}><Icon name={x.icon} className="w-3.5 h-3.5" /></span><span className="flex-1 leading-tight"><span className="block text-[12.5px] font-semibold">{x.full}</span><span className="block text-[10.5px] text-muted group-hover:text-accfg/80">{x.desc.split(',')[0]}</span></span>{k === 'hr' ? <Icon name="check" className="w-3.5 h-3.5" /> : null}</Link>
          ))}
          <div className="h-px bg-line my-1" />
          <Link to="/select" onClick={() => setMenu(false)} className="flex items-center gap-2 px-2 py-1.5 rounded-[8px] text-[12.5px] hover:bg-acc hover:text-accfg"><Icon name="layout-grid" className="w-3.5 h-3.5" />All workspaces</Link>
        </div>
      </div>
      {/* phones: the top bar has no room for the employee search, so it is here */}
      <label className="md:hidden relative block px-2.5 pt-3"><span className="sr-only">Search employees</span><span className="absolute left-5 top-1/2 translate-y-[2px] text-muted"><Icon name="search" className="w-3.5 h-3.5" /></span>
        <input data-menu-search="" type="search" enterKeyHint="search" className="field pl-8" placeholder="Search employees" onKeyDown={e => { if (e.key === 'Enter') searchEmployee(db.emp, e.target.value); }} /></label>
      <nav className="flex-1 overflow-y-auto scroll-thin px-2.5 py-4 flex flex-col gap-4">
        {sections.map(sec => (
          <div key={sec.s} className="flex flex-col gap-px" style={{ '--c': PAL[SECC[sec.s] || 'gray'] }}>
            <div className="px-2 mb-0.5 flex items-center gap-1.5 text-[11px] font-semibold text-muted/80"><span className="w-1.5 h-1.5 rounded-full" style={{ background: 'rgb(var(--c))' }} />{sec.s}</div>
            {sec.i.map(([id, label, ic, badge]) => { const b = dyn[id] ?? badge; return (
              <Link key={id} to={'/' + id} className={`nav-item ${route === id ? 'is-active' : ''}`}><Tile icon={ic} color={SECC[sec.s] || 'gray'} size="" iconClass="" /><span className="flex-1 truncate">{label}</span>{b ? <span className="nav-badge">{b}</span> : null}</Link>
            ); })}
          </div>
        ))}
      </nav>
      <div className="p-2.5 flex flex-col gap-1 shadow-[0_-.5px_0_var(--hair)]">
        {canOpen('admin-access') ? <Link to="/admin-access" className={`nav-item ${route === 'admin-access' ? 'is-active' : ''}`}><Tile icon="shield-check" color="gray" size="" iconClass="" /><span>Users &amp; access</span></Link> : null}
        <div className="flex items-center gap-2.5 px-1.5 py-1.5">
          <Avatar name={user.name} className="w-8 h-8 text-[11px]" />
          <div className="flex-1 min-w-0 leading-tight"><div className="text-[12.5px] font-semibold truncate">{user.name}</div><div className="text-[10.5px] text-muted">{user.role}</div></div>
          <button className="text-muted hover:text-ink" aria-label="Reload data from the server" title="Reload data from the server" onClick={() => reload().then(ok => ok && toast('Data reloaded from the server'))}><Icon name="rotate-ccw" className="w-3.5 h-3.5" /></button>
          <button type="button" className="text-muted hover:text-ink" aria-label="Sign out" title="Sign out" onClick={() => signOut('You are signed out')}><Icon name="log-out" className="w-3.5 h-3.5" /></button>
        </div>
      </div>
    </aside>
  );
}
