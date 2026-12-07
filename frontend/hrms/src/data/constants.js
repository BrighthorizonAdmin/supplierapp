// Fixed values copied from the original index.html.
export const TODAY = '2026-11-19';
export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DEPTS = ['Management', 'Sales', 'Support', 'Engineering', 'Operations', 'Finance', 'Human Resources'];
export const LOCS = ['Hyderabad', 'Bengaluru', 'Chennai', 'Pune'];
export const EMP_TYPES = ['Full-time', 'Part-time', 'Contract', 'Intern'];
export const GRADE_LIST = ['E1', 'E2', 'E3', 'M1', 'M2', 'M3', 'M4', 'M5'];
export const EMP_STATUS = ['Probation', 'Active', 'On leave', 'Exited'];
export const EMP_FIELDS = { name: 'Name', des: 'Role', dep: 'Department', loc: 'Location', mgr: 'Reports to', doj: 'Joining date', docs: 'Documents', st: 'Status' };
export const DOC_CATS = ['Offer & appointment', 'Identity & address', 'Agreements & certificates', 'Company policies', 'Payslips & tax'];
export const GROSS = { 'Meera Iyer': 250000, 'Sanjay Rao': 110000, 'Lavanya Kumar': 85000, 'Priya Sharma': 68000, 'Arjun Reddy': 52000, 'Kavya Nair': 50000, 'Rahul Verma': 38000, 'Neha Gupta': 95000, 'Karthik S': 72000, 'Ravi Teja': 34000, 'Anjali Das': 19500, 'Vikram Joshi': 140000, 'Fatima Shaikh': 78000, 'Suresh Menon': 120000, 'Deepa M': 32000 };

// "View as" roles (the original's demo role switch)
export const ROLE_AS = {
  admin: { name: 'Meera Iyer', role: 'Super Admin', loc: 'Hyderabad HQ', label: 'Admin' },
  hr: { name: 'Lavanya Kumar', role: 'HR Manager', loc: 'Hyderabad HQ', label: 'HR' },
  manager: { name: 'Sanjay Rao', role: 'Sales Manager', loc: 'Hyderabad', label: 'Manager' },
  employee: { name: 'Priya Sharma', role: 'Sr. Sales Executive', loc: 'Hyderabad', label: 'Employee' }
};

export const PAL = { blue: 'var(--blue)', indigo: 'var(--indigo)', orange: 'var(--orange)', pink: 'var(--pink)', green: 'var(--green)', teal: 'var(--teal)', purple: 'var(--purple)', red: 'var(--red)', gray: 'var(--gray)', yellow: 'var(--yellow)' };
export const AVC = ['blue', 'indigo', 'orange', 'pink', 'green', 'teal', 'purple', 'red'];

// HRMS sidebar (final version of MODS.hr.nav in the original)
export const HR_NAV = [
  { s: 'Overview', i: [['hr-dashboard', 'Dashboard', 'layout-dashboard'], ['hr-me', 'My workspace', 'circle-user']] },
  { s: 'People', i: [['hr-employees', 'Employees', 'users'], ['hr-org', 'Org chart', 'network'], ['hr-docs', 'Documents', 'folder-lock'], ['hr-assets', 'Assets', 'laptop']] },
  { s: 'Time', i: [['hr-attendance', 'Attendance', 'clock'], ['hr-leave', 'Leave', 'plane', '6'], ['hr-shifts', 'Shifts', 'calendar-clock'], ['hr-holidays', 'Holidays', 'calendar-days']] },
  { s: 'Pay', i: [['hr-payroll', 'Payroll', 'wallet'], ['hr-claims', 'Reimbursements', 'hand-coins']] },
  { s: 'Talent', i: [['hr-recruit', 'Recruitment', 'briefcase'], ['hr-onboard', 'Onboarding', 'clipboard-check'], ['hr-perf', 'Performance', 'target'], ['hr-exit', 'Exit', 'door-open']] },
  { s: 'Engage', i: [['hr-announce', 'Announcements', 'megaphone'], ['hr-helpdesk', 'Helpdesk', 'life-buoy']] },
  { s: 'Control', i: [['hr-reports', 'Reports', 'line-chart'], ['hr-data', 'Data & security', 'database'], ['hr-audit', 'Audit log', 'scroll-text']] }
];
export const SECC = { Overview: 'indigo', People: 'blue', Time: 'orange', Pay: 'green', Talent: 'purple', Engage: 'pink', Control: 'gray' };
export const MODG = { crm: 'linear-gradient(150deg,#3277d6,#1e56ad)', hr: 'linear-gradient(150deg,#6d6bd9,#4946b2)', fin: 'linear-gradient(150deg,#d6862f,#b05a06)' };
export const MODS = {
  crm: { name: 'CRM', full: 'Sales CRM', icon: 'handshake', desc: 'Leads, pipeline, quotations, calls and follow-ups' },
  hr: { name: 'HRMS', full: 'People & HR', icon: 'users', desc: 'Employees, attendance, leave, payroll, hiring and exits' },
  fin: { name: 'Finance', full: 'Finance & Accounts', icon: 'landmark', desc: 'Receivables, dealer ledgers, invoices, payments and GST' }
};
export const HR_ACCESS = {
  'hr-dashboard': ['admin', 'hr', 'manager'], 'hr-employees': ['admin', 'hr', 'manager'], 'hr-attendance': ['admin', 'hr', 'manager'],
  'hr-payroll': ['admin', 'hr'], 'hr-audit': ['admin', 'hr'], 'admin-access': ['admin'], 'hr-recruit': ['admin', 'hr', 'manager'],
  'hr-onboard': ['admin', 'hr', 'manager'], 'hr-reports': ['admin', 'hr'], 'hr-data': ['admin', 'hr']
};
export const TITLES = {
  'hr-dashboard': 'Dashboard', 'hr-employees': 'Employees', 'hr-org': 'Org chart', 'hr-attendance': 'Attendance', 'hr-leave': 'Leave',
  'hr-holidays': 'Holidays', 'hr-payroll': 'Payroll', 'hr-me': 'My workspace', 'hr-shifts': 'Shifts', 'hr-docs': 'Documents',
  'hr-announce': 'Announcements', 'hr-helpdesk': 'Helpdesk', 'hr-audit': 'Audit log', 'admin-access': 'Users & access',
  'hr-recruit': 'Recruitment', 'hr-onboard': 'Onboarding', 'hr-perf': 'Performance', 'hr-claims': 'Reimbursements', 'hr-assets': 'Assets',
  'hr-exit': 'Exit', 'hr-reports': 'Reports', 'hr-data': 'Data & security'
};

export const LV_ST = { Pending: 'warn', Approved: 'good', Rejected: 'bad', Cancelled: 'neu' };
export const ST_TONE = { Pending: 'warn', Approved: 'good', Rejected: 'bad', 'Pending approval': 'warn', Open: 'good', Active: 'warn', Completed: 'good', 'Not met': 'bad', Extended: 'info', Planned: 'neu', 'In progress': 'info', Done: 'good' };
export const PAY_STEPS = [['Lock attendance', 'Attendance locked'], ['Confirm incentives and bonuses', 'Incentives and bonuses added'], ['Complete HR review', 'HR review done'], ['Approve as Finance', 'Finance approved'], ['Mark salaries paid', 'Salaries paid']];
export const ANN_CATS = { Policy: 'info', Holiday: 'vio', Event: 'good', Payroll: 'warn', General: 'neu' };
export const TK_CATS = { 'HR assistance': 'Lavanya Kumar', 'Attendance correction': 'Lavanya Kumar', 'Leave issue': 'Lavanya Kumar', 'Payroll query': 'Suresh Menon', 'IT support': 'Vikram Joshi', 'Asset request': 'Vikram Joshi', 'Workplace concern': 'Lavanya Kumar' };
export const TK_ST = { Open: 'warn', 'In progress': 'info', Resolved: 'good', Closed: 'neu' };
export const COND_TONE = { Good: 'good', Fair: 'neu', 'Needs repair': 'warn', Damaged: 'bad' };
export const assetIcon = t => ({ Laptop: 'laptop', 'Mobile phone': 'smartphone', 'POS demo unit': 'credit-card', 'Printer demo unit': 'printer', Monitor: 'monitor', 'ID card': 'badge' })[t] || 'package';
export const AS_TONE = { Assigned: 'info', 'In stock': 'good', 'Under repair': 'warn', Retired: 'neu' };
