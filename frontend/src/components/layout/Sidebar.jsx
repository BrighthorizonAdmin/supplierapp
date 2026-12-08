import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useSelector, useDispatch } from 'react-redux';
import { useState } from 'react';
import {
  Building2, ChevronDown, ChevronLeft, ChevronRight, FileText, HelpCircle, KeyRound, LogOut, X,
} from 'lucide-react';
import { toggleSidebar } from '../../store/uiSlice';
import { usePermission } from '../../routes/ProtectedRoute';
import { logout } from '../../features/auth/authSlice';
import toast from 'react-hot-toast';
import { NAV_ITEMS } from './navConfig';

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

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-0.5">
        {NAV_ITEMS.map((item) => {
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
