import { createHashRouter, Navigate, useLocation } from 'react-router-dom';
import TasksPage from './pages/Tasks/TasksPage.jsx';
import TimesheetsPage from './pages/Timesheets/TimesheetsPage.jsx';
import MainLayout from './layouts/MainLayout.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import EmployeesPage from './pages/Employees/EmployeesPage.jsx';
import EmployeeFormPage from './pages/Employees/EmployeeFormPage.jsx';
import EmployeeDetailPage from './pages/Employees/EmployeeDetailPage.jsx';
import OrgChartPage from './pages/Organization/OrgChartPage.jsx';
import LeavePage from './pages/Leave/LeavePage.jsx';
import DocumentsPage from './pages/Documents/DocumentsPage.jsx';
import AnnouncementsPage from './pages/Announcements/AnnouncementsPage.jsx';
import HolidaysPage from './pages/Holidays/HolidaysPage.jsx';
import ShiftsPage from './pages/Shifts/ShiftsPage.jsx';
import BiometricPage from './pages/Biometric/BiometricPage.jsx'; // HR-048
import ClaimsPage from './pages/Claims/ClaimsPage.jsx';
import OnboardingPage from './pages/Onboarding/OnboardingPage.jsx';
import AssetsPage from './pages/Assets/AssetsPage.jsx';
import ReportsPage from './pages/Reports/ReportsPage.jsx';
import PerformancePage from './pages/Performance/PerformancePage.jsx';
import OfferPage from './pages/Careers/OfferPage.jsx';
import DashboardPage from './pages/Dashboard/DashboardPage.jsx';
import AttendancePage from './pages/Attendance/AttendancePage.jsx';
import MyWorkspacePage from './pages/MyWorkspace/MyWorkspacePage.jsx';
import HelpdeskPage from './pages/Helpdesk/HelpdeskPage.jsx';
import PayrollPage from './pages/Payroll/PayrollPage.jsx';
import PayslipPage, { MyPayslip } from './pages/Payroll/PayslipPage.jsx';
import RecruitmentPage from './pages/Recruitment/RecruitmentPage.jsx';
import CandidatePage from './pages/Recruitment/CandidatePage.jsx';
import ExitPage from './pages/Exit/ExitPage.jsx';
import DataSecurityPage from './pages/DataSecurity/DataSecurityPage.jsx';
import AccessPage from './pages/Access/AccessPage.jsx';
import SettingsPage from './pages/Settings/SettingsPage.jsx';
import TaxPage from './pages/Tax/TaxPage.jsx';
import PoliciesPage from './pages/Policies/PoliciesPage.jsx';
import AuditPage from './pages/Audit/AuditPage.jsx';
import CareersPage from './pages/Careers/CareersPage.jsx';
import { setNavigator } from './utils/nav.js';
import LoginPage from './pages/Auth/LoginPage.jsx';
import SelectPage from './pages/Auth/SelectPage.jsx';
import { canOpen, canUseTemplates } from './utils/hr.js';
import { useStore } from './store/store.js';
import { homeRoute } from './store/session.js';

// Shown while the server says whether the session cookie is still valid
function Splash() { return <div className="min-h-full grid place-items-center text-[12.5px] text-muted" role="status">Loading…</div>; }
// Every page except sign-in needs a valid server session. Signed out (or the session ended): back to sign-in.
function RequireAuth({ children }) {
  const { auth } = useStore(); const loc = useLocation();
  if (auth.status === 'loading') return <Splash />;
  if (auth.status !== 'in') return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return children;
}
// The sign-in page while already signed in ("Keep me signed in", Back button) goes to the right home page.
function PublicOnly({ children }) {
  const { auth } = useStore();
  if (auth.status === 'loading') return <Splash />;
  return auth.status === 'in' ? <Navigate to={homeRoute()} replace /> : children;
}

// Pages a role may not open send you to My workspace, like the original.
function Guard({ id, children }) {
  useStore();
  return canOpen(id) ? children : <Navigate to="/hr-me" replace />;
}
function Home() { useStore(); return <Navigate to={homeRoute()} replace />; }
// Documents: Admin, HR and managers have it as a tab in Employees; employees keep their own Documents page
function Docs() { useStore(); if (canUseTemplates()) return <Navigate to="/hr-employees?tab=documents" replace />; return <DocumentsPage />; }
// Resignations: Admin, HR and managers have them as the Resigned tab in Employees; employees keep their own page
function Resignations() { useStore(); return canUseTemplates() ? <Navigate to="/hr-employees?tab=resigned" replace /> : <ExitPage />; }
function Placeholder() { const id = useLocation().pathname.split('/')[1]; return <Guard id={id}><NotFoundPage /></Guard>; }

export const router = createHashRouter([
  // the original opens on the sign-in screen when there is no page in the address
  { path: 'login', element: <PublicOnly><LoginPage /></PublicOnly> },
  { path: 'select', element: <RequireAuth><SelectPage /></RequireAuth> },
  // public: open roles and applications, no sign-in
  { path: 'careers', element: <CareersPage /> },
  // public: a candidate's offer, opened from the accept link HR shares
  { path: 'offer/:token', element: <OfferPage /> },
  {
    element: <RequireAuth><MainLayout /></RequireAuth>,
    children: [
      { index: true, element: <Home /> },
      { path: 'home', element: <Home /> },
      { path: 'hr-employees', handle: { nav: 'hr-employees' }, element: <Guard id="hr-employees"><EmployeesPage /></Guard> },
      { path: 'hr-employees/new', handle: { nav: 'hr-employees', title: 'Add employee' }, element: <Guard id="hr-employees"><EmployeeFormPage /></Guard> },
      { path: 'hr-employees/:id', handle: { nav: 'hr-employees', title: 'Employee' }, element: <Guard id="hr-employees"><EmployeeDetailPage /></Guard> },
      { path: 'hr-employees/:id/edit', handle: { nav: 'hr-employees', title: 'Edit employee' }, element: <Guard id="hr-employees"><EmployeeFormPage /></Guard> },
      { path: 'hr-org', handle: { nav: 'hr-org' }, element: <OrgChartPage /> },
      { path: 'hr-dashboard', handle: { nav: 'hr-dashboard' }, element: <Guard id="hr-dashboard"><DashboardPage /></Guard> },
      { path: 'hr-me', handle: { nav: 'hr-me' }, element: <MyWorkspacePage /> },
      { path: 'hr-attendance', handle: { nav: 'hr-attendance' }, element: <Guard id="hr-attendance"><AttendancePage /></Guard> },
      { path: 'hr-helpdesk', handle: { nav: 'hr-helpdesk' }, element: <Guard id="hr-helpdesk"><HelpdeskPage /></Guard> },
      { path: 'hr-holidays', handle: { nav: 'hr-holidays' }, element: <Guard id="hr-holidays"><HolidaysPage /></Guard> },
      { path: 'hr-shifts', handle: { nav: 'hr-shifts' }, element: <Guard id="hr-shifts"><ShiftsPage /></Guard> },
      { path: 'hr-biometric', handle: { nav: 'hr-biometric' }, element: <Guard id="hr-biometric"><BiometricPage /></Guard> },
      { path: 'hr-claims', handle: { nav: 'hr-claims' }, element: <Guard id="hr-claims"><ClaimsPage /></Guard> },
      { path: 'hr-onboard', handle: { nav: 'hr-onboard' }, element: <Guard id="hr-onboard"><OnboardingPage /></Guard> },
      { path: 'hr-assets', handle: { nav: 'hr-assets' }, element: <Guard id="hr-assets"><AssetsPage /></Guard> },
      { path: 'hr-reports', handle: { nav: 'hr-reports' }, element: <Guard id="hr-reports"><ReportsPage /></Guard> },
      { path: 'hr-perf', handle: { nav: 'hr-perf' }, element: <Guard id="hr-perf"><PerformancePage /></Guard> },
      { path: 'hr-docs', handle: { nav: 'hr-docs' }, element: <Docs /> },
      { path: 'hr-announce', handle: { nav: 'hr-announce' }, element: <Guard id="hr-announce"><AnnouncementsPage /></Guard> },
      { path: 'hr-leave', handle: { nav: 'hr-leave' }, element: <LeavePage /> },
      { path: 'hr-payroll', handle: { nav: 'hr-payroll' }, element: <Guard id="hr-payroll"><PayrollPage /></Guard> },
      { path: 'hr-payslip', handle: { nav: 'hr-payroll', title: 'Payslip' }, element: <MyPayslip /> },
      { path: 'hr-payslip/:empId/:ym', handle: { nav: 'hr-payroll', title: 'Payslip' }, element: <PayslipPage /> },
      { path: 'hr-recruit', handle: { nav: 'hr-recruit' }, element: <Guard id="hr-recruit"><RecruitmentPage /></Guard> },
      { path: 'hr-recruit/candidates/:id', handle: { nav: 'hr-recruit', title: 'Candidate' }, element: <Guard id="hr-recruit"><CandidatePage /></Guard> },
      { path: 'hr-tasks', handle: { nav: 'hr-tasks' }, element: <TasksPage /> },
      { path: 'hr-timesheets', handle: { nav: 'hr-timesheets' }, element: <TimesheetsPage /> },
      { path: 'hr-exit', handle: { nav: 'hr-exit' }, element: <Resignations /> },
      { path: 'hr-tax', handle: { nav: 'hr-tax' }, element: <Guard id="hr-tax"><TaxPage /></Guard> },
      { path: 'hr-policies', handle: { nav: 'hr-policies' }, element: <Guard id="hr-policies"><PoliciesPage /></Guard> },
      { path: 'hr-audit', handle: { nav: 'hr-audit' }, element: <Guard id="hr-audit"><AuditPage /></Guard> },
      { path: 'hr-data', handle: { nav: 'hr-data' }, element: <Guard id="hr-data"><DataSecurityPage /></Guard> },
      { path: 'hr-settings', handle: { nav: 'hr-settings' }, element: <Guard id="hr-settings"><SettingsPage /></Guard> },
      { path: 'admin-access', handle: { nav: 'admin-access' }, element: <Guard id="admin-access"><AccessPage /></Guard> },
      { path: '*', element: <Placeholder /> }
    ]
  }
], { future: { v7_relativeSplatPath: true, v7_fetcherPersist: true, v7_normalizeFormMethod: true, v7_partialHydration: true, v7_skipActionErrorRevalidation: true } });
// navigate from code that is not inside a component (popups, actions)
export const navigate = (to, opts) => router.navigate(to, opts);
setNavigator(navigate);
