/**
 * HRMS screens (ids as in frontend/src/data/constants.js HR_NAV) with the roles that may open them (HR_ACCESS) and the
 * APIs that belong only to that screen. A person's restrictions.screensOff can switch a screen off on top of their role:
 * the sidebar hides it (GET /api/auth/me returns screensOff) and these APIs answer 403 (middleware/authMiddleware.js).
 * Shared data that other screens also read (directory sync, holiday list, shift list, payslips) is never blocked.
 * Each rule: [methods, path regex]; methods '*' = any, 'W' = any except GET.
 */
const ALL = ['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE'], STAFF = ['ADMIN', 'HR', 'MANAGER'], HRA = ['ADMIN', 'HR'];
const SCREENS = {
  'hr-dashboard': { label: 'Dashboard', roles: STAFF, api: [['GET', /^\/api\/manager\/dashboard/]] },
  'hr-employees': { label: 'Employees', roles: STAFF, api: [['GET', /^\/api\/employees\/?$/], ['GET', /^\/api\/employees\/[^/]+\/history/], ['W', /^\/api\/employees(?!\/import)(?!.*\/(self|photo|corrections)$)(\/|$)/], ['*', /^\/api\/letter-templates/]] },
  'hr-org': { label: 'Org chart', roles: ALL, api: [['GET', /^\/api\/manager\/org-chart/]] },
  'hr-assets': { label: 'Assets', roles: ['ADMIN', 'HR'], api: [['*', /^\/api\/assets(?!\/(mine|requests))/]] },
  'hr-docs': { label: 'Documents', roles: ['EMPLOYEE'], api: [['*', /^\/api\/documents/]] },
  'hr-attendance': { label: 'Attendance', roles: STAFF, api: [['*', /^\/api\/manager\/attendance/], ['*', /^\/api\/attendance\/(records|lock)/], ['W', /^\/api\/attendance\/corrections\/[^/]+\/(apply|reject)/]] },
  'hr-leave': { label: 'Leave', roles: ALL, api: [['W', /^\/api\/leaves/], ['*', /^\/api\/manager\/leaves/]] },
  'hr-timesheets': { label: 'Timesheets', roles: ALL, api: [['*', /^\/api\/worklogs/], ['*', /^\/api\/manager\/timesheets/]] },
  'hr-shifts': { label: 'Shifts', roles: ALL, api: [['*', /^\/api\/shifts\/(roster|assign|history|change-requests)/], ['W', /^\/api\/shifts/]] },
  'hr-holidays': { label: 'Holidays', roles: ALL, api: [['W', /^\/api\/holidays/]] },
  'hr-claims': { label: 'Reimbursements', roles: ALL, api: [['*', /^\/api\/claims/]] },
  'hr-payroll': { label: 'Payroll', roles: HRA, api: [['*', /^\/api\/payroll\/(runs|loans(?!\/mine))/]] },
  'hr-onboard': { label: 'Onboarding', roles: STAFF, api: [['*', /^\/api\/onboarding/]] },
  'hr-recruit': { label: 'Recruitment', roles: STAFF, api: [['*', /^\/api\/recruitment/]] },
  'hr-tasks': { label: 'Tasks', roles: ALL, api: [['*', /^\/api\/tasks/], ['*', /^\/api\/manager\/tasks/]] },
  'hr-exit': { label: 'Resignation', roles: ['EMPLOYEE'], api: [['W', /^\/api\/exits\/(resign|[^/]+\/withdraw-mine)/]] },
  'hr-announce': { label: 'Announcements', roles: ALL, api: [['W', /^\/api\/announcements/], ['GET', /^\/api\/announcements\/[^/]+/]] },
  'hr-helpdesk': { label: 'Helpdesk', roles: ALL, api: [['*', /^\/api\/helpdesk/]] },
  'hr-perf': { label: 'Performance', roles: ALL, api: [['*', /^\/api\/performance/], ['*', /^\/api\/manager\/performance/]] },
  'hr-tax': { label: 'Income tax', roles: ALL, api: [['*', /^\/api\/tax/]] },
  'hr-policies': { label: 'Handbook & policies', roles: ALL, api: [['W', /^\/api\/policies/]] },
  'hr-audit': { label: 'Audit log', roles: ['ADMIN'], api: [['*', /^\/api\/audit-logs/]] },
  'hr-reports': { label: 'Reports', roles: HRA, api: [['*', /^\/api\/reports/]] },
  'hr-settings': { label: 'Settings', roles: HRA, api: [['W', /^\/api\/payroll\/settings/], ['W', /^\/api\/leaves\/policy/], ['W', /^\/api\/offices/], ['W', /^\/api\/employees\/[^/]+\/(salary-structure|leave-policy)/]] },
  'hr-data': { label: 'Data & security', roles: HRA, api: [['*', /^\/api\/security/], ['*', /^\/api\/employees\/import/]] },
};

/** Screens a role can open (the ones a restriction may switch off). My workspace is never switched off. */
const screensFor = role => Object.keys(SCREENS).filter(id => SCREENS[id].roles.includes(role));

/** The switched-off screen this request belongs to, or null. */
function blockedScreen(screensOff, method, path) {
  for (const id of screensOff || []) {
    const s = SCREENS[id]; if (!s) continue;
    if (s.api.some(([m, rx]) => (m === '*' || m === method || (m === 'W' && method !== 'GET')) && rx.test(path))) return { id, label: s.label };
  }
  return null;
}

module.exports = { SCREENS, screensFor, blockedScreen };
