/** Helpdesk categories and the queue (role) that handles each. ADMIN handles every queue; HR handles the HR queue. */
module.exports = {
  CATEGORIES: {
    'HR assistance': 'HR', 'Attendance correction': 'HR', 'Leave issue': 'HR', 'Payroll query': 'HR', 'Workplace concern': 'HR',
    'IT support': 'ADMIN', 'Asset request': 'ADMIN',
  },
  QUEUE_LABEL: { HR: 'HR team', ADMIN: 'Admin team' },
  // days to resolve, by priority
  SLA_DAYS: { High: 1, Medium: 3, Low: 5 },
  STATUSES: ['Open', 'In progress', 'Resolved', 'Closed'],
};
