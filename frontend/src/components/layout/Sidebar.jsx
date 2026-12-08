import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useSelector, useDispatch } from 'react-redux';
import { useState } from 'react';
import { Building2, ChevronDown, ChevronLeft, ChevronRight, KeyRound, LogOut } from 'lucide-react';
import toast from 'react-hot-toast';
import { toggleSidebar } from '../../store/uiSlice';
import { usePermission } from '../../routes/ProtectedRoute';
import { logout } from '../../features/auth/authSlice';
import { NAV_SECTIONS } from './navConfig';
import { getInitials, getRoleLabel } from './userDisplay';

const Sidebar = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const sidebarOpen = useSelector((s) => s.ui.sidebarOpen);
  const { user } = useSelector((s) => s.auth);
  const kpis = useSelector((s) => s.dashboard.kpis);
  const { hasPermission } = usePermission();

  const isGroupActive = (item) => item.children.some((c) => pathname === c.to || pathname.startsWith(`${c.to}/`));
  // Groups the user opened or closed by hand; otherwise a group is open while one of its pages is.
  const [openGroups, setOpenGroups] = useState({});

  const handleLogout = () => {
    dispatch(logout());
    toast.success('Logged out successfully');
    navigate('/login');
  };

  const countOf = ({ count }) => [count].flat().filter(Boolean)
    .reduce((sum, key) => sum + (Number(kpis?.[key]) || 0), 0);

  const renderItem = (item) => {
    const { icon: Icon, label, perm } = item;
    if (perm && !hasPermission(perm)) return null;
    const tile = { '--ch': item.color };

    if (item.group) {
      const visibleChildren = item.children.filter((c) => !c.perm || hasPermission(c.perm));
      if (visibleChildren.length === 0) return null;
      const active = isGroupActive(item);
      const isOpen = sidebarOpen ? (openGroups[item.group] ?? active) : active;
      // Collapsed menu has no room for a sub-menu: the icon opens the group's first page.
      const onGroupClick = () => (sidebarOpen
        ? setOpenGroups((prev) => ({ ...prev, [item.group]: !isOpen }))
        : navigate(visibleChildren[0].to));
      return (
        <div key={item.group}>
          <button
            onClick={onGroupClick}
            className={`bv-grp ${active ? 'on' : ''}`}
            style={tile}
            title={sidebarOpen ? undefined : label}
          >
            <span className="bv-nico"><Icon size={13} /></span>
            {sidebarOpen && (
              <>
                <span className="flex-1 truncate">{label}</span>
                <ChevronDown size={14} className={`flex-shrink-0 text-slate-400 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
              </>
            )}
          </button>
          {isOpen && (
            <div className="bv-sub">
              {visibleChildren.map(({ to, label: childLabel, icon: ChildIcon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end !== false}
                  title={sidebarOpen ? undefined : childLabel}
                  className={({ isActive }) => (isActive ? 'on' : '')}
                >
                  {sidebarOpen ? <span className="truncate">{childLabel}</span> : <ChildIcon size={14} />}
                </NavLink>
              ))}
            </div>
          )}
        </div>
      );
    }

    const count = countOf(item);
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.end !== false}
        style={tile}
        title={sidebarOpen ? undefined : label}
        className={({ isActive }) => `relative ${isActive ? 'on' : ''}`}
      >
        <span className="bv-nico"><Icon size={13} /></span>
        {sidebarOpen && <span className="flex-1 truncate">{label}</span>}
        {count > 0 && (sidebarOpen ? (
          <span className="text-[11px] tabular-nums" style={{ color: 'var(--bv-muted)' }}>{count > 99 ? '99+' : count}</span>
        ) : (
          <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-red-500" />
        ))}
      </NavLink>
    );
  };

  return (
    <aside className={`bv-side ${sidebarOpen ? '' : 'collapsed'}`} style={{ width: sidebarOpen ? 238 : 64 }}>
      {/* Logo / Brand */}
      <div className={`bv-brand ${sidebarOpen ? '' : 'flex-col'}`}>
        <span className="bv-mark"><Building2 size={16} /></span>
        {sidebarOpen && (
          <div className="flex-1 min-w-0">
            <b>Buvvas</b>
            <small>{`Supplier ${getRoleLabel(user?.role)} Portal`}</small>
          </div>
        )}
        <button onClick={() => dispatch(toggleSidebar())} className="bv-ib" title={sidebarOpen ? 'Collapse menu' : 'Expand menu'}>
          {sidebarOpen ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
        </button>
      </div>

      {/* Navigation */}
      <nav className="bv-nav">
        {NAV_SECTIONS.map(({ label: title, items }) => {
          const rendered = items.map(renderItem).filter(Boolean);
          if (rendered.length === 0) return null;
          return (
            <div key={title}>
              <h4>{title}</h4>
              {rendered}
            </div>
          );
        })}
      </nav>

      {/* User profile */}
      <div className={`bv-who ${!sidebarOpen ? 'justify-center' : ''}`}>
        <span className="bv-av">{getInitials(user?.name)}</span>
        {sidebarOpen && (
          <>
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-semibold truncate leading-tight" style={{ color: 'var(--bv-ink)' }}>
                {user?.name || 'Supplier User'}
              </p>
              <p
                onClick={handleLogout}
                className="text-[11.5px] cursor-pointer hover:text-red-500 transition-colors"
                style={{ color: 'var(--bv-muted)' }}
              >
                Sign out
              </p>
            </div>
            <button onClick={() => navigate('/changePassword')} className="bv-ib" title="Change password">
              <KeyRound size={15} />
            </button>
            <button onClick={handleLogout} className="bv-ib hover:!text-red-500" title="Sign out">
              <LogOut size={15} />
            </button>
          </>
        )}
      </div>
    </aside>
  );
};

export default Sidebar;
