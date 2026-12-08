import { createHashRouter, Navigate, useLocation } from 'react-router-dom';
import MainLayout from './layouts/MainLayout.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import EmployeesPage from './pages/Employees/EmployeesPage.jsx';
import EmployeeFormPage from './pages/Employees/EmployeeFormPage.jsx';
import OrgChartPage from './pages/Organization/OrgChartPage.jsx';
import LeavePage from './pages/Leave/LeavePage.jsx';
import ClaimsPage from './pages/Claims/ClaimsPage.jsx';
import AssetsPage from './pages/Assets/AssetsPage.jsx';
import AnnouncementsPage from './pages/Announcements/AnnouncementsPage.jsx';
import HolidaysPage from './pages/Holidays/HolidaysPage.jsx';
import ShiftsPage from './pages/Shifts/ShiftsPage.jsx';
import DashboardPage from './pages/Dashboard/DashboardPage.jsx';
import AttendancePage from './pages/Attendance/AttendancePage.jsx';
import MyWorkspacePage from './pages/MyWorkspace/MyWorkspacePage.jsx';
import HelpdeskPage from './pages/Helpdesk/HelpdeskPage.jsx';
import PayrollPage from './pages/Payroll/PayrollPage.jsx';
import PayslipPage, { MyPayslip } from './pages/Payroll/PayslipPage.jsx';
import RecruitmentPage from './pages/Recruitment/RecruitmentPage.jsx';
import OnboardingPage from './pages/Onboarding/OnboardingPage.jsx';
import PerformancePage from './pages/Performance/PerformancePage.jsx';
import EmployeeDetailPage from './pages/Employees/EmployeeDetailPage.jsx';
import ReportsPage from './pages/Reports/ReportsPage.jsx';
import DataSecurityPage from './pages/DataSecurity/DataSecurityPage.jsx';
import AuditPage from './pages/Audit/AuditPage.jsx';
import AccessPage from './pages/Access/AccessPage.jsx';
import { setNavigator } from './utils/nav.js';
import LoginPage from './pages/Auth/LoginPage.jsx';
import SelectPage from './pages/Auth/SelectPage.jsx';
import { canOpen, empByName, canUseTemplates } from './utils/hr.js';
import { setUiKey } from './utils/ui.js';
import { useStore } from './store/store.js';

// Pages a role may not open send you to My workspace, like the original.
function Guard({ id, children }) {
  useStore();
  return canOpen(id) ? children : <Navigate to="/hr-me" replace />;
}
function Home() { useStore(); return <Navigate to={canOpen('hr-dashboard') ? '/hr-dashboard' : '/hr-me'} replace />; }
// the old Exit page now lives in Employees: HR and managers land on Notice period, others on their own Resignation tab
function OldExit() {
  const { user } = useStore();
  if (canOpen('hr-employees')) { setUiKey('emp-show', 'notice'); return <Navigate to="/hr-employees" replace />; }
  const e = empByName(user.name);
  return <Navigate to={e ? `/hr-employees/${e.id}/resignation` : '/hr-me'} replace />;
}
// the old Documents page: Admin, HR and managers land on Employees > Documents, everyone else on their own Documents tab
function OldDocs() {
  const { user } = useStore();
  if (canUseTemplates()) { setUiKey('emp-show', 'documents'); return <Navigate to="/hr-employees" replace />; }
  const e = empByName(user.name);
  return <Navigate to={e ? `/hr-employees/${e.id}/documents` : '/hr-me'} replace />;
}
function Placeholder() { const id = useLocation().pathname.split('/')[1]; return <Guard id={id}><NotFoundPage /></Guard>; }

export const router = createHashRouter([
  // the original opens on the sign-in screen when there is no page in the address
  { path: 'login', element: <LoginPage /> },
  { path: 'select', element: <SelectPage /> },
  {
    element: <MainLayout />,
    children: [
      { index: true, element: <Navigate to="/login" replace /> },
      { path: 'home', element: <Home /> },
      { path: 'hr-employees', handle: { nav: 'hr-employees' }, element: <Guard id="hr-employees"><EmployeesPage /></Guard> },
      { path: 'hr-employees/new', handle: { nav: 'hr-employees', title: 'Add employee' }, element: <Guard id="hr-employees"><EmployeeFormPage /></Guard> },
      { path: 'hr-employees/:id', handle: { nav: 'hr-employees', title: 'Employee' }, element: <EmployeeDetailPage /> },
      { path: 'hr-employees/:id/:tab', handle: { nav: 'hr-employees', title: 'Employee' }, element: <EmployeeDetailPage /> },
      { path: 'hr-employees/:id/edit', handle: { nav: 'hr-employees', title: 'Edit employee' }, element: <Guard id="hr-employees"><EmployeeFormPage /></Guard> },
      { path: 'hr-org', handle: { nav: 'hr-org' }, element: <OrgChartPage /> },
      { path: 'hr-dashboard', handle: { nav: 'hr-dashboard' }, element: <Guard id="hr-dashboard"><DashboardPage /></Guard> },
      { path: 'hr-me', handle: { nav: 'hr-me' }, element: <MyWorkspacePage /> },
      { path: 'hr-attendance', handle: { nav: 'hr-attendance' }, element: <Guard id="hr-attendance"><AttendancePage /></Guard> },
      { path: 'hr-helpdesk', handle: { nav: 'hr-helpdesk' }, element: <HelpdeskPage /> },
      { path: 'hr-holidays', handle: { nav: 'hr-holidays' }, element: <HolidaysPage /> },
      { path: 'hr-shifts', handle: { nav: 'hr-shifts' }, element: <ShiftsPage /> },
      { path: 'hr-docs', element: <OldDocs /> },
      { path: 'hr-assets', handle: { nav: 'hr-assets' }, element: <AssetsPage /> },
      { path: 'hr-announce', handle: { nav: 'hr-announce' }, element: <AnnouncementsPage /> },
      { path: 'hr-claims', handle: { nav: 'hr-claims' }, element: <ClaimsPage /> },
      { path: 'hr-leave', handle: { nav: 'hr-leave' }, element: <LeavePage /> },
      { path: 'hr-payroll', handle: { nav: 'hr-payroll' }, element: <Guard id="hr-payroll"><PayrollPage /></Guard> },
      { path: 'hr-payslip', handle: { nav: 'hr-payroll', title: 'Payslip' }, element: <MyPayslip /> },
      { path: 'hr-payslip/:empId/:ym', handle: { nav: 'hr-payroll', title: 'Payslip' }, element: <PayslipPage /> },
      { path: 'hr-recruit', handle: { nav: 'hr-recruit' }, element: <Guard id="hr-recruit"><RecruitmentPage /></Guard> },
      { path: 'hr-onboard', handle: { nav: 'hr-onboard' }, element: <Guard id="hr-onboard"><OnboardingPage /></Guard> },
      { path: 'hr-perf', handle: { nav: 'hr-perf' }, element: <PerformancePage /> },
      { path: 'hr-exit', element: <OldExit /> },
      { path: 'hr-reports', handle: { nav: 'hr-reports' }, element: <Guard id="hr-reports"><ReportsPage /></Guard> },
      { path: 'hr-data', handle: { nav: 'hr-data' }, element: <Guard id="hr-data"><DataSecurityPage /></Guard> },
      { path: 'hr-audit', handle: { nav: 'hr-audit' }, element: <Guard id="hr-audit"><AuditPage /></Guard> },
      { path: 'admin-access', handle: { nav: 'admin-access' }, element: <Guard id="admin-access"><AccessPage /></Guard> },
      { path: '*', element: <Placeholder /> }
    ]
  }
], { future: { v7_relativeSplatPath: true, v7_fetcherPersist: true, v7_normalizeFormMethod: true, v7_partialHydration: true, v7_skipActionErrorRevalidation: true } });
// navigate from code that is not inside a component (popups, actions)
export const navigate = to => router.navigate(to);
setNavigator(navigate);
