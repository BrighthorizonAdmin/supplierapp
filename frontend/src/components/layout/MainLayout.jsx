import { useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import Footer from './Footer';
import { useSocketEvents } from '../../hooks/useSocketEvents';
import { usePermission } from '../../routes/ProtectedRoute';
import { fetchKPIs } from '../../features/dashboard/dashboardSlice';

const MainLayout = () => {
  const dispatch = useDispatch();
  const sidebarOpen = useSelector((s) => s.ui.sidebarOpen);
  const hasKpis = useSelector((s) => Boolean(s.dashboard.kpis));
  const { hasPermission } = usePermission();
  const canReadDashboard = hasPermission('dashboard:read');
  useSocketEvents(); // Connect socket and listen to events

  // Sidebar counts (pending KYC, returns, tickets…) come from the dashboard KPIs.
  useEffect(() => {
    if (canReadDashboard && !hasKpis) dispatch(fetchKPIs());
  }, [canReadDashboard, hasKpis, dispatch]);

  return (
    <div className="app80 flex h-screen overflow-hidden bg-slate-50 print:block print:h-auto print:overflow-visible">
      <div className="print:hidden">
        <Sidebar />
      </div>
      <div className={`flex flex-col flex-1 overflow-hidden transition-all duration-200 ${sidebarOpen ? 'ml-64' : 'ml-16'} print:ml-0 print:block print:overflow-visible`}>
        <div className="print:hidden">
          <Topbar />
        </div>
        <main className="flex-1 overflow-y-auto p-6 print:p-0 print:overflow-visible">
          <Outlet />
        </main>
        <div className="print:hidden">
          <Footer />
        </div>
      </div>
    </div>
  );
};

export default MainLayout;