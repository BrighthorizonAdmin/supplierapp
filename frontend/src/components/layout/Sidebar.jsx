import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useSelector, useDispatch } from 'react-redux';
import { useState } from 'react';
import {
  ShieldCheck, X, KeyRound, ChevronDown, Tag,
  LayoutDashboard, Users, Package, Boxes, ShoppingCart, Headphones,
  RotateCcw, DollarSign, CreditCard, ChevronLeft, ChevronRight,
  UserPlus, TrendingUp, BarChart2, Settings, HelpCircle, LogOut, Building2, FileText, ShieldCheck as WarrantyIcon,
  MessageSquare, Zap,
  Search, Star, Handshake,
} from 'lucide-react';
import { toggleSidebar } from '../../store/uiSlice';
import { usePermission } from '../../routes/ProtectedRoute';
import { logout } from '../../features/auth/authSlice';
import toast from 'react-hot-toast';

const SALES_CHILDREN = [
  { to: '/invoices',          label: 'Sales Invoice',    perm: 'invoices:read' },
  { to: '/quotes',            label: 'Quotes',           perm: 'invoices:read' },
  { to: '/delivery-challan',  label: 'Delivery Challan', perm: 'invoices:read' },
  { to: '/invoice-history',   label: 'Invoice History',  perm: 'invoices:read' },
];

const FINANCE_CHILDREN = [
  { to: '/finance',        label: 'Overview', perm: 'finance:read' },
  // Gated on payments:read for now, matching the route in AppRouter.jsx — swap to a
  // dedicated ledger:read permission later if one gets added.
  { to: '/finance/ledger', label: 'Ledger',   perm: 'payments:read' },
];

const NAV_ITEMS = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard', perm: 'dashboard:read' },
  { to: '/marketing-leads', icon: Users, label: 'Marketing Leads', perm: 'marketing:read', end: false },
  { to: '/onboarding', icon: UserPlus, label: 'Onboarding', perm: 'dealer:read' },
  { to: '/dealers', icon: Users, label: 'Dealer Management', perm: 'dealer:read', end: false },
  { to: '/products', icon: Package, label: 'Product Catalog', perm: 'products:read' },
  { to: '/flash-sales', icon: Zap, label: 'Flash Sale', perm: 'flashsale:read' },
  { to: '/hsn-codes', icon: Tag, label: 'HSN Codes', perm: 'products:read' },
  { to: '/inventory', icon: Boxes, label: 'Inventory', perm: 'inventory:read' },
  { to: '/orders', icon: ShoppingCart, label: 'Orders', perm: 'orders:read' },
  // Ledger moved here as a child (was its own top-level item) — see FINANCE_CHILDREN.
  // No `perm` on the group itself: the top-of-loop `if (perm && !hasPermission(perm))
  // return null` check runs before a group's own children are ever filtered, so gating
  // the group on 'finance:read' hid the whole group — Ledger included — for a user with
  // 'payments:read' but not 'finance:read', even though the route itself only requires
  // payments:read. Visibility is already correctly handled below by filtering children
  // to what the user can see and hiding the group only if that leaves none.
  { group: 'finance', icon: TrendingUp, label: 'Finances', children: FINANCE_CHILDREN },
  { to: '/payments', icon: CreditCard, label: 'Payments & Credits', perm: 'payments:read' },
  { group: 'sales', icon: Tag, label: 'Sales', perm: 'invoices:read', children: SALES_CHILDREN },
  { to: '/returns', icon: RotateCcw, label: 'Returns', perm: 'returns:read' },
  { to: '/exchanges', icon: RotateCcw, label: 'Exchanges', perm: 'returns:read' },
  { to: '/warranty', icon: WarrantyIcon, label: 'Warranty', perm: 'orders:read' },
  { to: '/audit', icon: BarChart2, label: 'Analytics', perm: 'audit:read' },
  { to: '/notifications', icon: Settings, label: 'Settings', perm: 'notifications:read' },
  { to: '/rolemanagement', icon: ShieldCheck, label: 'Role Permissions', perm: 'users:manage' },
  { to: '/usermanagement', icon: Users, label: 'User Management', perm: 'users:manage' },
  { to: '/support', icon: Headphones, label: 'Support Tickets', perm: 'support:read' },
  { to: '/website-enquiries', icon: MessageSquare, label: 'Website Enquiries', perm: 'enquiries:read' },
  { to: '/blog', icon: FileText, label: 'Blog', perm: 'blog:read' },
  { to: '/seo', icon: Search, label: 'SEO Manager', perm: 'seo:read' },
  { to: '/product-reviews', icon: Star, label: 'Product Reviews', perm: 'reviews:read' },
  // Buvvas CRM: opens the CRM workspace (its own menu, like the CRM mockup)
  { to: '/crm/leads', icon: Handshake, label: 'Sales CRM', perm: 'crm:read' },
];

const Sidebar = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const sidebarOpen = useSelector((s) => s.ui.sidebarOpen);
  const { user } = useSelector((s) => s.auth);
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

  // UI only: which section heading each existing item is shown under (same items, same permissions).
  const SECTIONS = [
    ['Overview', ['/dashboard', '/audit']],
    ['CRM', ['/crm/leads']],
    ['Sell',['/marketing-leads', 'sales', '/orders', '/flash-sales']],
    ['Dealers', ['/onboarding', '/dealers']],
    ['Catalog & stock', ['/products', '/hsn-codes', '/inventory']],
    ['Finance', ['finance', '/payments']],
    ['After-sales', ['/returns', '/exchanges', '/warranty', '/support']],
    ['Website', ['/website-enquiries', '/blog', '/seo', '/product-reviews']],
    ['Admin', ['/notifications', '/rolemanagement', '/usermanagement']],
  ];
  const TILE = ['--bv-c1', '--bv-c2', '--bv-c3', '--bv-c4', '--bv-c5', '--bv-c6', '--bv-c7', '--bv-c8'];
  const keyOf = (item) => item.group || item.to;
  const placed = new Set(SECTIONS.flatMap(([, keys]) => keys));
  const sections = [
    ...SECTIONS.map(([title, keys]) => [title, keys.map((k) => NAV_ITEMS.find((i) => keyOf(i) === k)).filter(Boolean)]),
    ['More', NAV_ITEMS.filter((i) => !placed.has(keyOf(i)))],
  ];
  let tileN = 0;

  const renderItem = (item) => {
    const { icon: Icon, label, perm } = item;
    if (perm && !hasPermission(perm)) return null;
    const tile = { '--ch': `var(${TILE[tileN++ % TILE.length]})` };

    if (item.group) {
      const visibleChildren = item.children.filter((c) => !c.perm || hasPermission(c.perm));
      if (visibleChildren.length === 0) return null;
      const active = isGroupActive(item);
      const isOpen = sidebarOpen ? openGroups[item.group] : active;
      return (
        <div key={item.group}>
          <button
            onClick={() => { if (sidebarOpen) toggleGroup(item.group); }}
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
              {visibleChildren.map((child) => (
                <NavLink
                  key={child.to}
                  to={child.to}
                  end
                  title={sidebarOpen ? undefined : child.label}
                  className={({ isActive }) => (isActive ? 'on' : '')}
                >
                  {sidebarOpen ? <span className="truncate">{child.label}</span> : <FileText size={14} />}
                </NavLink>
              ))}
            </div>
          )}
        </div>
      );
    }

    return (
      <NavLink
        key={`${item.to}-${label}`}
        to={item.to}
        end={item.end !== false}
        style={tile}
        title={sidebarOpen ? undefined : label}
        className={({ isActive }) => (isActive ? 'on' : '')}
      >
        <span className="bv-nico"><Icon size={13} /></span>
        {sidebarOpen && <span className="truncate">{label}</span>}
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
            <small>{`Supplier ${Array.isArray(user.role) ? user.role.join(', ') : user.role} Portal`}</small>
          </div>
        )}
        <button onClick={() => dispatch(toggleSidebar())} className="bv-ib" title={sidebarOpen ? 'Collapse menu' : 'Expand menu'}>
          {sidebarOpen ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
        </button>
      </div>

      {/* Navigation */}
      <nav className="bv-nav">
        {sections.map(([title, items]) => {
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
        <span className="bv-av">{initials}</span>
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
