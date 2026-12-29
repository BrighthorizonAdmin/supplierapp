import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from '../common/Icon.jsx';
import { useStore, effectiveTheme, toggleTheme } from '../../store/store.js';
import { switchRole as switchServerRole } from '../../store/session.js';
import { errorText } from '../../api/client.js';
import { ROLE_AS, ROLE_FROM_SERVER, MODS, TITLES } from '../../data/constants.js';
import { canOpen } from '../../utils/hr.js';
import { openModal, toast } from '../../utils/ui.js';
import NotificationsModal from '../modals/NotificationsModal.jsx';
import QuickCreateModal from '../modals/QuickCreateModal.jsx';
import { searchEmployee } from '../modals/EmployeeProfileModal.jsx';

// Top bar: back, breadcrumb, search, "View as" role switch, theme, notifications, New.
export default function Navbar({ route, title, onMenu }) {
  const { db, role, auth } = useStore();
  // "View as" only for accounts that have several roles in MongoDB (the tester account); the server checks every switch
  const roles = ((auth.user && auth.user.roles) || []).map(r => ROLE_FROM_SERVER[r]).filter(Boolean);
  const nav = useNavigate();
  const search = useRef(null);
  useEffect(() => { const k = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && search.current) { e.preventDefault(); search.current.focus(); } }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, []);
  const dark = effectiveTheme() === 'dark';
  const unread = db.notifs.filter(n => !n.read).length;
  const switchRole = r => { if (r === role) return; switchServerRole(r).then(u => { toast(`Now using the ${ROLE_AS[r].label} role as ${u.name}`); if (!canOpen(route)) nav('/hr-me'); }).catch(err => toast(errorText(err))); };
  const onSearch = e => {
    if (e.key !== 'Enter') return;
    searchEmployee(db.emp, e.target.value);
  };
  return (
    <header className="h-12 shrink-0 glass shadow-[0_.5px_0_var(--hair)] px-3 sm:px-5 flex items-center gap-2.5 z-20">
      <button id="menuBtn" className="lg:hidden icon-btn" aria-label="Open menu" onClick={onMenu}><Icon name="menu" /></button>
      <div className="hidden sm:flex items-center gap-1 text-[12.5px]">
        <button className="w-6 h-6 grid place-items-center rounded-md text-muted hover:bg-ink/5" aria-label="Back" onClick={() => window.history.back()}><Icon name="chevron-left" className="w-4 h-4" /></button>
        <span className="text-muted">{MODS.hr.name}</span><Icon name="chevron-right" className="w-3 h-3 text-muted" /><span className="font-semibold">{title || TITLES[route] || ''}</span>
      </div>
      <div className="flex-1 flex justify-center">
        <label className="relative w-full max-w-sm hidden md:block"><span className="sr-only">Search</span><span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"><Icon name="search" className="w-3.5 h-3.5" /></span>
          <input id="globalSearch" ref={search} className="field !h-7 pl-8 pr-12 text-[12.5px]" placeholder="Search employees by name, ID or role" onKeyDown={onSearch} />
          <kbd className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-medium text-muted">Ctrl K</kbd></label>
      </div>
      {roles.length > 1 ? <>
        <span className="hidden xl:inline text-[11.5px] text-muted">View as</span>
        <div className="seg hidden md:inline-flex" role="group" aria-label="View as role">
          {Object.entries(ROLE_AS).filter(([k]) => roles.includes(k)).map(([k, r]) => <button key={k} type="button" data-role-as={k} className={k === role ? 'on' : ''} title={`Use the ${r.label} role`} onClick={() => switchRole(k)}>{r.label}</button>)}
        </div>
        {/* phones: the same switch as a dropdown (the buttons above need 768 px) */}
        <label className="md:hidden shrink-0" title="View as role"><span className="sr-only">View as role</span>
          <select data-role-select="" className="field !h-8 !w-auto pr-7 text-[12.5px] font-medium" value={role} onChange={e => switchRole(e.target.value)}>
            {Object.entries(ROLE_AS).filter(([k]) => roles.includes(k)).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}
          </select></label>
      </> : null}
      <button className="icon-btn" data-theme-toggle="" aria-label={`Switch to ${dark ? 'light' : 'dark'} theme`} title={`Switch to ${dark ? 'light' : 'dark'} theme`} onClick={toggleTheme}><Icon name={dark ? 'sun' : 'moon'} /></button>
      <button className="icon-btn relative" aria-label="Notifications" data-modal="notifications" onClick={() => openModal(<NotificationsModal />)}><Icon name="bell" />{unread ? <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-bad text-white text-[9px] font-bold grid place-items-center ring-2 ring-surface">{unread}</span> : null}</button>
      <button className="btn btn-p" data-modal="quick" onClick={() => openModal(<QuickCreateModal />)}><Icon name="plus" /><span className="hidden sm:inline">New</span></button>
    </header>
  );
}
