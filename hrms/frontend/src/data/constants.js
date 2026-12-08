// Fixed values copied from the original index.html.
// Today's date in the office's local time (the original froze it at 2026-11-19 for the mockup).
const _d = new Date();
export const TODAY = `${_d.getFullYear()}-${String(_d.getMonth() + 1).padStart(2, '0')}-${String(_d.getDate()).padStart(2, '0')}`;
export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DEPTS = ['Management', 'Sales', 'Support', 'Engineering', 'Operations', 'Finance', 'Human Resources'];
export const LOCS = ['Hyderabad', 'Bengaluru', 'Chennai', 'Pune'];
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
  { t: 'Casual leave', days: 12, base: 5, carry: 0, docAfter: 0 },
  { t: 'Sick leave', days: 7, base: 3, carry: 0, docAfter: 2 },
  { t: 'Earned leave', days: 15, base: 5.5, carry: 30, docAfter: 0 },
  { t: 'Comp-off', days: 1, base: 0, carry: 0, docAfter: 0 },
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
  { s: 'Overview', i: [['hr-dashboard', 'Dashboard', 'layout-dashboard'], ['hr-me', 'My workspace', 'circle-user']] },
  { s: 'People', i: [['hr-employees', 'Employees', 'users'], ['hr-org', 'Org chart', 'network'], ['hr-docs', 'Documents', 'folder-lock']] },
  { s: 'Time', i: [['hr-attendance', 'Attendance', 'clock'], ['hr-leave', 'Leave', 'plane'], ['hr-timesheets', 'Timesheets', 'timer'], ['hr-holidays', 'Holidays', 'calendar-days']] },
  { s: 'Pay', i: [['hr-payroll', 'Payroll', 'wallet']] },
  { s: 'Talent', i: [['hr-recruit', 'Recruitment', 'briefcase'], ['hr-tasks', 'Tasks', 'list-checks'], ['hr-exit', 'Resignation', 'door-open']] },
  { s: 'Engage', i: [['hr-announce', 'Announcements', 'megaphone'], ['hr-helpdesk', 'Helpdesk', 'life-buoy']] },
  { s: 'Control', i: [['hr-data', 'Data & security', 'database']] }
];
export const SECC = { Overview: 'indigo', People: 'blue', Time: 'orange', Pay: 'green', Talent: 'purple', Engage: 'pink', Control: 'gray' };
export const MODG = { crm: 'linear-gradient(150deg,#3277d6,#1e56ad)', hr: 'linear-gradient(150deg,#6d6bd9,#4946b2)', fin: 'linear-gradient(150deg,#d6862f,#b05a06)' };
export const MODS = {
  crm: { name: 'CRM', full: 'Sales CRM', icon: 'handshake', desc: 'Leads, pipeline, quotations, calls and follow-ups' },
  hr: { name: 'HRMS', full: 'People & HR', icon: 'users', desc: 'Employees, attendance, leave, payroll, hiring and exits' },
  fin: { name: 'Finance', full: 'Finance & Accounts', icon: 'landmark', desc: 'Receivables, dealer ledgers, invoices, payments and GST' }
};
// Screens taken out of the HRMS: hidden from the sidebar, their addresses send you home and links to them are hidden.
// The code and the server routes are kept, so one can be brought back by taking it off this list.
export const REMOVED_SCREENS = ['hr-claims', 'hr-onboard', 'hr-perf', 'hr-reports', 'hr-shifts', 'hr-assets', 'hr-audit'];
export const HR_ACCESS = {
  // Assets: Admin manages, employees see their own; HR and managers have no Assets screen (own assets show on My workspace)
  'hr-assets': ['admin', 'employee'],
  // Documents in the sidebar is for employees; Admin, HR and managers use the Documents tab in Employees
  'hr-docs': ['employee'],
  // Resignations: Admin, HR and managers use the Resigned tab in Employees; employees keep their own Resignation page
  'hr-exit': ['employee'],
  'hr-dashboard': ['admin', 'hr', 'manager'], 'hr-employees': ['admin', 'hr', 'manager'], 'hr-attendance': ['admin', 'hr', 'manager'],
  'hr-payroll': ['admin', 'hr'], 'hr-audit': ['admin'], 'admin-access': ['admin'], 'hr-recruit': ['admin', 'hr', 'manager'],
  'hr-onboard': ['admin', 'hr', 'manager'], 'hr-reports': ['admin', 'hr'], 'hr-data': ['admin', 'hr']
};
export const TITLES = {
  'hr-dashboard': 'Dashboard', 'hr-employees': 'Employees', 'hr-org': 'Org chart', 'hr-attendance': 'Attendance', 'hr-leave': 'Leave',
  'hr-holidays': 'Holidays', 'hr-payroll': 'Payroll', 'hr-me': 'My workspace', 'hr-shifts': 'Shifts', 'hr-docs': 'Documents',
  'hr-announce': 'Announcements', 'hr-helpdesk': 'Helpdesk', 'hr-audit': 'Audit log', 'admin-access': 'Users & access',
  'hr-recruit': 'Recruitment', 'hr-onboard': 'Onboarding', 'hr-perf': 'Performance', 'hr-claims': 'Reimbursements', 'hr-assets': 'Assets',
  'hr-exit': 'Resignation', 'hr-reports': 'Reports', 'hr-data': 'Data & security', 'hr-tasks': 'Tasks', 'hr-timesheets': 'Timesheets'
};

export const LV_ST = { Pending: 'warn', 'Manager approved': 'info', Approved: 'good', Rejected: 'bad', Cancelled: 'neu' };
export const ST_TONE = { Pending: 'warn', Approved: 'good', Rejected: 'bad', Removed: 'neu', 'To do': 'warn', Cancelled: 'neu', Submitted: 'warn', 'Manager review': 'info', 'Self-assessment': 'warn', 'Pending approval': 'warn', Open: 'good', Active: 'warn', Completed: 'good', 'Not met': 'bad', Extended: 'info', Planned: 'neu', 'In progress': 'info', Done: 'good' };
export const PAY_STEPS = [['Lock attendance', 'Attendance locked'], ['Confirm incentives and bonuses', 'Incentives and bonuses added'], ['Complete HR review', 'HR review done'], ['Approve as Finance', 'Finance approved'], ['Mark salaries paid', 'Salaries paid']];
export const ANN_CATS = { Policy: 'info', Holiday: 'vio', Event: 'good', Payroll: 'warn', General: 'neu' };
// Helpdesk categories, their queues and service levels come from the server (GET /api/helpdesk/categories)
export const TK_ST = { Open: 'warn', 'In progress': 'info', Resolved: 'good', Closed: 'neu' };
export const COND_TONE = { Good: 'good', Fair: 'neu', 'Needs repair': 'warn', Damaged: 'bad' };
export const assetIcon = t => ({ Laptop: 'laptop', 'Mobile phone': 'smartphone', 'POS demo unit': 'credit-card', 'Printer demo unit': 'printer', Monitor: 'monitor', 'ID card': 'badge' })[t] || 'package';
export const AS_TONE = { Assigned: 'info', 'In stock': 'good', 'Under repair': 'warn', Retired: 'neu' };
