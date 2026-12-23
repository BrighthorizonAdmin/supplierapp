import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useSelector, useDispatch } from 'react-redux';
import { useState, useRef, useEffect } from 'react';
import {
  Building2, ChevronDown, ChevronLeft, ChevronRight, FileText, HelpCircle, KeyRound, LogOut, X,
  // workspace switcher and the Service / Finance menus
  Headphones, ShieldCheck as WarrantyIcon, Search, LayoutDashboard, CreditCard, BookOpen,
  Package, Handshake, LifeBuoy, Landmark, ChevronsUpDown, Check,
} from 'lucide-react';
import { toggleSidebar } from '../../store/uiSlice';
import { usePermission } from '../../routes/ProtectedRoute';
import { logout } from '../../features/auth/authSlice';
import toast from 'react-hot-toast';
import { NAV_ITEMS } from './navConfig';

/* ── Workspaces (Buvvas One): Service and Finance have their own menu ──
   The pages, routes and permissions are the existing ones; only the left menu changes.
   These items are no longer shown in the Supplier menu. */
const MOVED_TO_WORKSPACE = new Set(['/support', '/warranty', 'finance', '/payments']);

const WS_MENUS = {
  service: [
    { to: '/support', icon: Headphones, label: 'Support Tickets', perm: 'support:read', end: false, count: 'serviceRequests' },
    { to: '/warranty', icon: WarrantyIcon, label: 'Warranty', perm: 'orders:read', end: false, count: 'warrantyPending' },
    { to: '/warranty-lookup', icon: Search, label: 'Warranty lookup', perm: 'orders:read' },
  ],
  finance: [
    { to: '/finance', icon: LayoutDashboard, label: 'Dashboard', perm: 'finance:read' },
    { to: '/payments', icon: CreditCard, label: 'Receivables', perm: 'payments:read', end: false },
    { to: '/finance/ledger', icon: BookOpen, label: 'Customer ledger', perm: 'payments:read' },
    { to: '/finance/party-ledger', icon: BookOpen, label: 'Party ledger', perm: 'invoices:read' },
  ],
};

// Workspace switcher entries (same list as the "All workspaces" switcher in the CRM)
const WORKSPACES = [
  { k: 'supplier', n: 'Supplier', sub: 'Dashboard', icon: Package, color: '#0c7a68', to: '/dashboard' },
  { k: 'crm', n: 'Sales CRM', sub: 'Leads', icon: Handshake, color: '#1b5bd0', to: '/crm/leads', perms: ['crm:read'] },
  { k: 'service', n: 'Service', sub: 'Support tickets', icon: LifeBuoy, color: '#6846c4', to: '/support', perms: ['support:read', 'orders:read'] },
  { k: 'finance', n: 'Finance & Accounts', sub: 'Dashboard', icon: Landmark, color: '#a85a06', to: '/finance', perms: ['finance:read', 'payments:read'] },
];

// Which workspace a page belongs to
const workspaceOf = (p) => {
  if (p === '/support' || p.startsWith('/support/') || p === '/warranty' || p.startsWith('/warranty/') || p.startsWith('/warranty-lookup')) return 'service';
  if (p === '/finance' || p.startsWith('/finance/') || p === '/payments' || p.startsWith('/payments/')) return 'finance';
  return 'supplier';
};

const WorkspaceSwitch = ({ current, collapsed, hasPermission, navigate }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const list = WORKSPACES.filter((w) => !w.perms || w.perms.some((p) => hasPermission(p)));
  const cur = WORKSPACES.find((w) => w.k === current) || WORKSPACES[0];
  const go = (w) => {
    setOpen(false);
    // Finance: open Receivables when the user can't see the Finance dashboard
    const to = w.k === 'finance' && !hasPermission('finance:read') ? '/payments' : w.k === 'service' && !hasPermission('support:read') ? '/warranty' : w.to;
    navigate(to);
  };
  const Tile = ({ w }) => (
    <span className="flex items-center justify-center flex-shrink-0 rounded-lg" style={{ width: 28, height: 28, background: w.color, color: '#fff' }}><w.icon size={15} /></span>
  );
  return (
    <div ref={ref} style={{ position: 'relative', padding: collapsed ? '6px 0' : '6px 10px' }}>
      <button type="button" onClick={() => setOpen((o) => !o)} title={collapsed ? `${cur.n} · switch workspace` : undefined} aria-expanded={open} aria-label="Switch workspace"
        className={`w-full flex items-center gap-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 ${collapsed ? 'justify-center p-1.5' : 'px-2 py-1.5'}`}>
        <Tile w={cur} />
        {!collapsed && (
          <>
            <span className="flex-1 min-w-0 text-left leading-tight">
              <b className="block text-[13px] font-semibold text-slate-800 truncate">{cur.n}</b>
              <small className="block text-[11px] text-slate-500 truncate">Buvvas One</small>
            </span>
            <ChevronsUpDown size={14} className="text-slate-400" />
          </>
        )}
      </button>
      {open && (
        <div role="menu" className="absolute z-50 mt-1 rounded-xl border border-slate-200 bg-white shadow-lg p-1" style={{ left: collapsed ? 8 : 10, width: 220 }}>
          {list.map((w) => (
            <button type="button" key={w.k} onClick={() => go(w)} className={`w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-50 ${w.k === cur.k ? 'bg-slate-50' : ''}`}>
              <Tile w={w} />
              <span className="flex-1 min-w-0 leading-tight">
                <b className="block text-[13px] font-semibold text-slate-800 truncate">{w.n}</b>
                <small className="block text-[11px] text-slate-500 truncate">{w.sub}</small>
              </span>
              {w.k === cur.k && <Check size={14} style={{ color: w.color }} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const Sidebar = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const sidebarOpen = useSelector((s) => s.ui.sidebarOpen);
  const { user } = useSelector((s) => s.auth);
  const kpis = useSelector((s) => s.dashboard.kpis);
  const { hasPermission } = usePermission();
  const [showHelpCard, setShowHelpCard] = useState(true);

  // Per-group open/active state — was hardcoded to a single `salesOpen` boolean shared
  // by every collapsible group, which was harmless with only one group (Sales) but
  // would have made a second one (Finance) open and close in lockstep with it.
  const groupsWithChildren = NAV_ITEMS.filter((item) => item.group);
  const isGroupActive = (item) => item.children.some((c) => location.pathname.startsWith(c.to));
  const [openGroups, setOpenGroups] = useState(() =>
    Object.fromEntries(groupsWithChildren.map((item) => [item.group, isGroupActive(item)]))
  );
  const toggleGroup = (group) => setOpenGroups((prev) => ({ ...prev, [group]: !prev[group] }));

  const handleLogout = () => {
    dispatch(logout());
    toast.success('Logged out successfully');
    navigate('/login');
  };

  const initials = user?.name
    ? user.name.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase()
    : 'SU';

  // Service / Finance pages show only their workspace menu; every other page shows the Supplier menu
  // without the items that moved to those workspaces.
  const ws = workspaceOf(location.pathname);
  const keyOf = (item) => item.group || item.to; 
  const navItems = ws !== 'supplier' ? WS_MENUS[ws] : NAV_ITEMS.filter((item) => !MOVED_TO_WORKSPACE.has(keyOf(item)));

  return (
    <aside
      className={`fixed left-0 top-0 h-full  text-white z-30 flex flex-col transition-all duration-200 ${sidebarOpen ? 'w-64' : 'w-16'
        }`}
    >
      {/* Logo / Brand */}
      <div className="flex items-center gap-3 px-4 py-4 border-b border-white/10 flex-shrink-0">
        <div className="flex-shrink-0 w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center shadow-md">
          <Building2 size={18} className="text-white" />
        </div>
        {sidebarOpen && (
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-black truncate leading-tight">Buvvas</p>
            <p className="text-xs text-blue-600 truncate leading-tight">{`Supplier ${Array.isArray(user.role) ? user.role.join(', ') : user.role} Portal`}</p>
          </div>
        )}
        <button
          onClick={() => dispatch(toggleSidebar())}
          className="flex-shrink-0 p-1.5 rounded-lg hover:bg-white/10 text-blue-300 hover:text-white transition-colors"
        >
          {sidebarOpen ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
        </button>
      </div>

      {/* Workspace switcher: Supplier · Sales CRM · Service · Finance */}
      <WorkspaceSwitch current={ws} collapsed={!sidebarOpen} hasPermission={hasPermission} navigate={navigate} />

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-0.5">
        {navItems.map((item) => {
          const { icon: Icon, label, perm } = item;
          if (perm && !hasPermission(perm)) return null;

          if (item.group) {
            const visibleChildren = item.children.filter((c) => !c.perm || hasPermission(c.perm));
            if (visibleChildren.length === 0) return null;
            const active = isGroupActive(item);
            const isOpen = sidebarOpen ? openGroups[item.group] : active;
            return (
              <div key={item.group}>
                <button
                  onClick={() => { if (sidebarOpen) toggleGroup(item.group); }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${active ? 'text-blue-700 bg-blue-50/60' : 'text-blue-600 hover:bg-white/10'}`}
                >
                  <Icon size={17} className="flex-shrink-0" />
                  {sidebarOpen && (
                    <>
                      <span className="flex-1 truncate text-left">{label}</span>
                      <ChevronDown size={14} className={`flex-shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
                    </>
                  )}
                </button>
                {isOpen && (
                  <div className={`mt-0.5 space-y-0.5 ${sidebarOpen ? 'ml-3 border-l-2 border-blue-200 pl-3' : ''}`}>
                    {visibleChildren.map((child) => (
                      <NavLink
                        key={child.to}
                        to={child.to}
                        end
                        className={({ isActive }) =>
                          `flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-all ${isActive
                            ? 'bg-blue-600 text-white shadow-sm'
                            : 'text-blue-600 hover:bg-white/10'
                          }`
                        }
                      >
                        <FileText size={15} className="flex-shrink-0" />
                        {sidebarOpen && <span className="truncate">{child.label}</span>}
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            );
          }

          const count = [item.count].flat().filter(Boolean).reduce((sum, key) => sum + (Number(kpis?.[key]) || 0), 0);
          return (
            <NavLink
              key={`${item.to}-${label}`}
              to={item.to}
              end={item.end !== false}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${isActive
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-blue-600  hover:bg-white/10'
                }`
              }
            >
              <Icon size={17} className="flex-shrink-0" />
              {sidebarOpen && <span className="flex-1 truncate">{label}</span>}
              {sidebarOpen && count > 0 && <span className="text-xs font-semibold opacity-70">{count > 99 ? '99+' : count}</span>}
            </NavLink>
          );
        })}
      </nav>

      {/* Need Help card */}
      {/* {sidebarOpen && showHelpCard && (
        <div className="mx-3 mb-3 p-3 bg-blue-600/90 rounded-2xl relative flex-shrink-0">
          <button
            onClick={() => setShowHelpCard(false)}
            className="absolute top-2 right-2 text-blue-200 hover:text-white transition-colors"
          >
            <X size={14} />
          </button>

          <div className="flex items-center gap-2 mb-1">
            <HelpCircle size={15} className="text-blue-100 flex-shrink-0" />
            <span className="text-sm font-semibold text-white">Need Help?</span>
          </div>

          <p className="text-xs text-blue-200 mb-2 leading-relaxed">
            Contact our support team for assistance.
          </p>

          <button className="w-full text-xs bg-white text-blue-700 font-semibold py-1.5 rounded-lg hover:bg-blue-50 transition-colors">
            Contact Support
          </button>
        </div>
      )} */}

      {/* User profile */}
      <div
        className={`border-t border-white/10 px-3 py-3 flex items-center gap-3 flex-shrink-0 ${!sidebarOpen ? 'justify-center' : ''
          }`}
      >
        <div className="w-8 h-8 rounded-full bg-blue-500 flex items-center justify-center text-xs font-bold text-white flex-shrink-0">
          {initials}
        </div>
        {sidebarOpen && (
          <>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-blue-600 truncate leading-tight">
                {user?.name || 'Supplier User'}
              </p>
              <p
                onClick={handleLogout}
                className="text-xs text-gray-500 cursor-pointer hover:text-red-500 transition-colors"
              >
                Sign out
              </p>
            </div>
            <button
              onClick={() => navigate('/changePassword')}
              className="p-1.5 rounded-lg hover:bg-white/10 text-blue-300 hover:text-white transition-colors flex-shrink-0"
              title="Change password"
            >
              <KeyRound size={15} />
            </button>
            <button
              onClick={handleLogout}
              className="p-1.5 rounded-lg hover:bg-white/10 text-blue-300 hover:text-red-300 transition-colors flex-shrink-0"
              title="Sign out"
            >
              <LogOut size={15} />
            </button>
          </>
        )}
      </div>
    </aside>
  );
};

export default Sidebar;
