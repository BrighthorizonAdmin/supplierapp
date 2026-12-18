// Fixed values copied from the original index.html.
// Today's date in the office's local time (the original froze it at 2026-11-19 for the mockup).
const _d = new Date();
export const TODAY = `${_d.getFullYear()}-${String(_d.getMonth() + 1).padStart(2, '0')}-${String(_d.getDate()).padStart(2, '0')}`;
export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Departments and offices come only from MongoDB (GET /api/employees/sync → masters, kept in step with Offices).
// These stay empty so a dropdown never offers a department or office that does not exist in the database.
export const DEPTS = [];
export const LOCS = [];
export const EMP_TYPES = ['Full-time', 'Part-time', 'Contract', 'Intern'];
export const GRADE_LIST = ['E1', 'E2', 'E3', 'M1', 'M2', 'M3', 'M4', 'M5'];
export const EMP_STATUS = ['Probation', 'Active', 'On leave', 'Exited'];
export const EMP_FIELDS = { name: 'Name', des: 'Role', dep: 'Department', loc: 'Location', mgr: 'Reports to', doj: 'Joining date', docs: 'Documents', st: 'Status' };
export const DOC_CATS = ['Offer & appointment', 'Identity & address', 'Agreements & certificates', 'Company policies', 'Payslips & tax'];
// Monthly gross per person used to come from sample data here. Pay now comes only from the backend
// (annual CTC and salary revisions on the employee record), so this stays empty.
export const GROSS = {};

// The four roles. The role always comes from the server (GET /api/auth/me); the page never chooses it.
export const ROLE_AS = {
  admin: { title: 'Admin', label: 'Admin' },
  hr: { title: 'HR', label: 'HR' },
  manager: { title: 'Manager', label: 'Manager' },
  employee: { title: 'Employee', label: 'Employee' }
};
export const ROLE_FROM_SERVER = { ADMIN: 'admin', HR: 'hr', MANAGER: 'manager', EMPLOYEE: 'employee' };
export const ROLE_TO_SERVER = { admin: 'ADMIN', hr: 'HR', manager: 'MANAGER', employee: 'EMPLOYEE' };

// Leave entitlement: the same values as backend/config/leavePolicy.js (days a year, days used before the system started).
// carry and docAfter are shown in the policy popup; the backend does not enforce them yet.
export const LEAVE_POLICY = [
  { t: 'Casual leave', days: 12, base: 0, carry: 0, docAfter: 0 },
  { t: 'Sick leave', days: 7, base: 0, carry: 0, docAfter: 2 },
  { t: 'Earned leave', days: 15, base: 0, carry: 30, docAfter: 0 },
  { t: 'Comp-off', days: 0, expires: 90, base: 0, carry: 0, docAfter: 0 },
  { t: 'Optional holiday', days: 2, base: 0, carry: 0, docAfter: 0 }
];
// Leave types the backend accepts (backend/models/LeaveRequest.js)
export const LEAVE_TYPES = ['Casual leave', 'Sick leave', 'Earned leave', 'Comp-off', 'Maternity leave', 'Paternity leave', 'Loss of pay', 'Optional holiday'];
// Attendance correction issues the backend accepts (backend/models/AttendanceCorrection.js)
export const ATT_CORR_TYPES = ['Missed check-in', 'Missed check-out', 'Wrong time', 'Marked absent but present', 'Regularisation'];

export const PAL = { blue: 'var(--blue)', indigo: 'var(--indigo)', orange: 'var(--orange)', pink: 'var(--pink)', green: 'var(--green)', teal: 'var(--teal)', purple: 'var(--purple)', red: 'var(--red)', gray: 'var(--gray)', yellow: 'var(--yellow)' };
export const AVC = ['blue', 'indigo', 'orange', 'pink', 'green', 'teal', 'purple', 'red'];

// HRMS sidebar (final version of MODS.hr.nav in the original)
export const HR_NAV = [
  { s: 'Overview', i: [['hr-dashboard', 'Dashboard', 'layout-dashboard'], ['hr-me', 'My workspace', 'circle-user'], ['hr-reports', 'Reports', 'bar-chart-3']] },
  { s: 'People', i: [['hr-employees', 'Employees', 'users'], ['hr-org', 'Org chart', 'network'], ['hr-docs', 'Documents', 'folder-lock'], ['hr-assets', 'Assets', 'laptop']] },
  { s: 'Time', i: [['hr-attendance', 'Attendance', 'clock'], ['hr-leave', 'Leave', 'plane'], ['hr-timesheets', 'Timesheets', 'timer'], ['hr-shifts', 'Shifts', 'calendar-clock'], ['hr-biometric', 'Biometric devices', 'fingerprint'], ['hr-holidays', 'Holidays', 'calendar-days']] },
  { s: 'Pay', i: [['hr-payroll', 'Payroll', 'wallet'], ['hr-claims', 'Reimbursements', 'receipt'], ['hr-tax', 'Income tax', 'receipt-indian-rupee']] },
  { s: 'Talent', i: [['hr-recruit', 'Recruitment', 'briefcase'], ['hr-onboard', 'Onboarding', 'user-plus'], ['hr-tasks', 'Tasks', 'list-checks'], ['hr-perf', 'Performance', 'target'], ['hr-exit', 'Resignation', 'door-open']] },
  { s: 'Engage', i: [['hr-announce', 'Announcements', 'megaphone'], ['hr-helpdesk', 'Helpdesk', 'life-buoy'], ['hr-policies', 'Handbook & policies', 'book-open']] },
  { s: 'Control', i: [['hr-settings', 'Settings', 'settings'], ['hr-data', 'Data & security', 'database'], ['hr-audit', 'Audit log', 'scroll-text']] }
];
export const SECC = { Overview: 'indigo', People: 'blue', Time: 'orange', Pay: 'green', Talent: 'purple', Engage: 'pink', Control: 'gray' };
export const MODG = { crm: 'linear-gradient(150deg,#3277d6,#1e56ad)', hr: 'linear-gradient(150deg,#6d6bd9,#4946b2)', fin: 'linear-gradient(150deg,#d6862f,#b05a06)' };
export const MODS = {
  crm: { name: 'CRM', full: 'Sales CRM', icon: 'handshake', desc: 'Leads, pipeline, quotations, calls and follow-ups' },
  hr: { name: 'HRMS', full: 'People & HR', icon: 'users', desc: 'Employees, attendance, leave, payroll, hiring and exits' },
  fin: { name: 'Finance', full: 'Finance & Accounts', icon: 'landmark', desc: 'Receivables, dealer ledgers, invoices, payments and GST' }
};
// Screens to hide for everyone: not in the sidebar, their addresses send you home and links to them are hidden.
// Every module is connected to the server, so none is hidden. To hide one, add its id, e.g. ['hr-helpdesk'].
export const REMOVED_SCREENS = [];
export const HR_ACCESS = {
  // Documents in the sidebar is for employees; Admin, HR and managers use the Documents tab in Employees
  'hr-docs': ['employee'],
  // Resignations: Admin, HR and managers use the Resigned tab in Employees; employees keep their own Resignation page
  'hr-exit': ['employee'],
  'hr-dashboard': ['admin', 'hr', 'manager'], 'hr-employees': ['admin', 'hr', 'manager'], 'hr-attendance': ['admin', 'hr', 'manager'],
  'hr-payroll': ['admin', 'hr'], 'admin-access': ['admin'], 'hr-recruit': ['admin', 'hr', 'manager'], 'hr-onboard': ['admin', 'hr', 'manager'], 'hr-assets': ['admin', 'hr'], 'hr-reports': ['admin', 'hr'],
  'hr-data': ['admin', 'hr'], 'hr-settings': ['admin', 'hr'], 'hr-audit': ['admin'], 'hr-biometric': ['admin', 'hr']
};
export const TITLES = {
  'hr-dashboard': 'Dashboard', 'hr-employees': 'Employees', 'hr-org': 'Org chart', 'hr-attendance': 'Attendance', 'hr-leave': 'Leave',
  'hr-holidays': 'Holidays', 'hr-biometric': 'Biometric devices', 'hr-payroll': 'Payroll', 'hr-me': 'My workspace', 'hr-shifts': 'Shifts', 'hr-claims': 'Reimbursements', 'hr-onboard': 'Onboarding', 'hr-assets': 'Assets', 'hr-reports': 'Reports', 'hr-docs': 'Documents',
  'hr-announce': 'Announcements', 'hr-helpdesk': 'Helpdesk', 'admin-access': 'Users & access',
  'hr-recruit': 'Recruitment',
  'hr-exit': 'Resignation', 'hr-data': 'Data & security', 'hr-settings': 'Settings', 'hr-tasks': 'Tasks', 'hr-timesheets': 'Timesheets',
  'hr-perf': 'Performance', 'hr-tax': 'Income tax', 'hr-policies': 'Handbook & policies', 'hr-audit': 'Audit log'
};

export const LV_ST = { Pending: 'warn', 'Manager approved': 'info', Approved: 'good', Rejected: 'bad', Cancelled: 'neu' };
export const ST_TONE = { Pending: 'warn', Approved: 'good', Rejected: 'bad', Removed: 'neu', 'To do': 'warn', Cancelled: 'neu', Submitted: 'warn', 'Manager review': 'info', 'Self-assessment': 'warn', 'Pending approval': 'warn', Open: 'good', Active: 'warn', Completed: 'good', 'Not met': 'bad', Extended: 'info', Planned: 'neu', 'In progress': 'info', Done: 'good' };
export const PAY_STEPS = [['Lock attendance', 'Attendance locked'], ['Confirm incentives and bonuses', 'Incentives and bonuses added'], ['Complete HR review', 'HR review done'], ['Approve as Finance', 'Finance approved'], ['Mark salaries paid', 'Salaries paid']];
// Assets (HR-113)
export const COND_TONE = { Good: 'good', Fair: 'neu', 'Needs repair': 'warn', Damaged: 'bad' };
export const assetIcon = t => ({ Laptop: 'laptop', 'Mobile phone': 'smartphone', 'POS demo unit': 'credit-card', 'Printer demo unit': 'printer', Monitor: 'monitor', 'ID card': 'badge' })[t] || 'package';
export const AS_TONE = { Assigned: 'info', 'In stock': 'good', 'Under repair': 'warn', Retired: 'neu' };
export const ANN_CATS = { Policy: 'info', Holiday: 'vio', Event: 'good', Payroll: 'warn', General: 'neu' };
// Helpdesk categories, their queues and service levels come from the server (GET /api/helpdesk/categories)
export const TK_ST = { Open: 'warn', 'In progress': 'info', Resolved: 'good', Closed: 'neu' };
