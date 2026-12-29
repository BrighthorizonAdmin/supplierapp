/**
 * The approved HRMS role policy: what each role may do in each module. The backend routes enforce these; the matrix on the
 * Users & access screen shows them. Admin can only switch a role's access to a module OFF (and back on to this policy);
 * nothing here can be widened from the screen. `gate` = the module can be switched off (its routes check moduleGate).
 */
const ROLES = ['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE'];
const MODULES = [
  // modules added with Users & access: can be switched off per role (never for Admin)
  { key: 'shifts', label: 'Shifts', section: 'Time', gate: true, levels: { ADMIN: 'Full', HR: 'Full', MANAGER: 'Team roster · request change', EMPLOYEE: 'Own roster · request change' } },
  { key: 'claims', label: 'Reimbursements', section: 'Pay', gate: true, levels: { ADMIN: 'All · approve · pay', HR: 'All · approve · pay', MANAGER: 'Own · approve team', EMPLOYEE: 'Own' } },
  { key: 'onboarding', label: 'Onboarding', section: 'Talent', gate: true, levels: { ADMIN: 'Full', HR: 'Full', MANAGER: 'Own joiners · own items', EMPLOYEE: '—' } },
  { key: 'assets', label: 'Assets', section: 'People', gate: true, levels: { ADMIN: 'Full', HR: 'Who holds what · view', MANAGER: 'Own · request', EMPLOYEE: 'Own · request' } }, // managers are employees too: own assets on My workspace (HR-121, as ROLE_PERMISSIONS.md)
  { key: 'performance', label: 'Performance', section: 'Talent', gate: true, levels: { ADMIN: 'Full · start cycles', HR: 'Full · start cycles', MANAGER: 'Team goals, reviews, plans', EMPLOYEE: 'Own goals, self-assessment, own plans' } },
  { key: 'holidays', label: 'Holidays', section: 'Time', gate: true, levels: { ADMIN: 'Full', HR: 'Full', MANAGER: 'View · optional holiday', EMPLOYEE: 'View · optional holiday' } },
  { key: 'payroll', label: 'Payroll', section: 'Pay', gate: true, levels: { ADMIN: 'Full · Finance approval · bank file', HR: 'Prepare · HR review', MANAGER: 'Own payslips', EMPLOYEE: 'Own payslips' } },
  { key: 'recruitment', label: 'Recruitment', section: 'Talent', gate: true, levels: { ADMIN: 'Full · approve requisitions', HR: 'Full', MANAGER: 'Own openings · feedback · requisitions', EMPLOYEE: '—' } },
  { key: 'announcements', label: 'Announcements', section: 'Engage', gate: true, levels: { ADMIN: 'Full', HR: 'Full', MANAGER: 'View', EMPLOYEE: 'View' } },
  { key: 'helpdesk', label: 'Helpdesk', section: 'Engage', gate: true, levels: { ADMIN: 'All queues', HR: 'HR queue', MANAGER: 'Own requests', EMPLOYEE: 'Own requests' } },
  { key: 'data', label: 'Data & security', section: 'Control', gate: true, levels: { ADMIN: 'Full', HR: 'CSV import · overtime', MANAGER: '—', EMPLOYEE: '—' } },
  { key: 'access', label: 'Users & access', section: 'Control', gate: false, levels: { ADMIN: 'Full', HR: '—', MANAGER: '—', EMPLOYEE: '—' } },
  // modules connected earlier: shown for reference, fixed by the role policy
  { key: 'employees', label: 'Employee records', section: 'People', gate: false, levels: { ADMIN: 'All · edit', HR: 'All · edit', MANAGER: 'Team · view', EMPLOYEE: 'Self' } },
  { key: 'attendance', label: 'Attendance', section: 'Time', gate: false, levels: { ADMIN: 'All · apply corrections', HR: 'All · apply corrections', MANAGER: 'Team · approve', EMPLOYEE: 'Own · request fix' } },
  { key: 'leave', label: 'Leave', section: 'Time', gate: false, levels: { ADMIN: 'All · final approval', HR: 'All · final approval', MANAGER: 'Team · first approval', EMPLOYEE: 'Own' } },
];
module.exports = { ROLES, MODULES, GATED: MODULES.filter(m => m.gate).map(m => m.key) };
