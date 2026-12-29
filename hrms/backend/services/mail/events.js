/**
 * Which bell notifications are also emailed, and how. Only events listed here are ever emailed; every other bell
 * notification stays in the app. All of these go from the official HR mailbox (services/mail/index.js).
 * Subjects are fixed text: never amounts, salary figures or other sensitive details (the body points to the HRMS).
 * essential: official HR, security and mandatory messages, which nobody can switch off.
 */
const CATEGORIES = [
  ['security', 'Security and sign-in', true],
  ['official', 'Official HR communications', true],
  ['leave', 'Leave', false],
  ['attendance', 'Attendance, overtime and shifts', false],
  ['claims', 'Reimbursements and tax proofs', false],
  ['helpdesk', 'Helpdesk', false],
  ['tasks', 'Tasks', false],
  ['performance', 'Performance reviews', false],
  ['recruitment', 'Recruitment and requisitions', false],
  ['people', 'Resignations', false],
  ['admin', 'Approvals and alerts for Admin', false],
  ['reminders', 'Reminders', false],
];
const ESSENTIAL = new Set(CATEGORIES.filter(c => c[2]).map(c => c[0]));

// key: [category, subject]
const EVENTS = {
  // official and security (always on)
  otp_login: ['security', 'Your verification code'],
  otp_password_reset: ['security', 'Your password reset code'],
  otp_mfa_test: ['security', 'Your verification code'],
  account_invite: ['security', 'Your Buvvas One account'],
  new_device_alert: ['security', 'Sign-in from a new device needs your approval'],
  announcement: ['official', null], // subject from the announcement
  holiday: ['official', null],
  policy_new: ['official', 'New company policy to read and acknowledge'],
  policy_version: ['official', 'Updated company policy to read and acknowledge'],
  policy_reminder: ['official', 'Reminder: a company policy is waiting for your acknowledgement'],
  document_expiry: ['official', 'A document of yours is expiring'],
  payslip_ready: ['official', 'Your payslip is ready'],
  salary_hold: ['official', 'An update about your salary'],
  salary_released: ['official', 'An update about your salary'],
  form16_ready: ['official', 'Your tax form is ready'],
  tax_window: ['official', 'Tax declarations are open'],
  exit_update: ['official', 'An update about your exit'],
  lwd_changed: ['official', 'Your last working day was updated'],
  review_cycle: ['official', 'A performance review cycle has started'],
  pip_started: ['official', 'An improvement plan has been started with you'],
  pip_outcome: ['official', 'An update about your improvement plan'],
  offer_letter: ['official', null],
  interview_invite: ['official', null],
  scheduled_report: ['official', null],
  notice: ['official', null], // any other official notice (services/notify.js sendNotice)
  official_compose: ['official', null], // written by HR or Admin in the HRMS, sent from the official mailbox
  compose: ['compose', null], // written by a person in the HRMS, sent from their own Outlook mailbox
  // optional (on by default; each person can switch a category off)
  leave_request: ['leave', 'A leave request is waiting for you'],
  leave_decided: ['leave', 'A decision on your leave'],
  leave_recorded: ['leave', 'Leave was recorded for you'],
  leave_cancelled: ['leave', 'Your leave was cancelled'],
  delegation_request: ['leave', 'You were asked to approve requests for a colleague'],
  att_correction_request: ['attendance', 'An attendance correction is waiting for you'],
  att_correction_decided: ['attendance', 'A decision on your attendance correction'],
  att_changed: ['attendance', 'Your attendance was changed'],
  att_fix_asked: ['attendance', 'Please correct your attendance'],
  overtime_request: ['attendance', 'An overtime claim is waiting for you'],
  shift_decided: ['attendance', 'A decision on your shift change'],
  claim_request: ['claims', 'A reimbursement claim is waiting for you'],
  claim_decided: ['claims', 'A decision on your reimbursement claim'],
  claim_payout: ['claims', 'When your reimbursement will be paid'],
  taxproof_decided: ['claims', 'A decision on your tax proof'],
  ticket_assigned: ['helpdesk', 'A helpdesk request was assigned to you'],
  ticket_reply: ['helpdesk', 'A reply on a helpdesk request'],
  ticket_status: ['helpdesk', 'Your helpdesk request was updated'],
  task_new: ['tasks', 'A new task for you'],
  review_assigned: ['performance', 'A performance review for you to do'],
  selfassess_submitted: ['performance', 'A self-assessment is ready for your review'],
  review_complete: ['performance', 'Your performance review is complete'],
  dev_action: ['performance', 'A development action for you'],
  requisition_request: ['recruitment', 'A requisition is waiting for your approval'],
  requisition_decided: ['recruitment', 'A decision on your requisition'],
  interview_assigned: ['recruitment', 'An interview for you'],
  interview_changed: ['recruitment', 'An interview of yours changed'],
  offer_response: ['recruitment', 'A candidate answered an offer'],
  resignation: ['people', 'A resignation was submitted'],
  resignation_withdrawn: ['people', 'A resignation was withdrawn'],
  payroll_approval: ['admin', 'Payroll is waiting for Finance approval'],
  job_failed: ['admin', 'A scheduled job failed'],
  reminder: ['reminders', 'A reminder from Buvvas HRMS'],
};

const eventOf = key => (EVENTS[key] ? { key, category: EVENTS[key][0], subject: EVENTS[key][1], essential: ESSENTIAL.has(EVENTS[key][0]) } : null);

module.exports = { CATEGORIES, ESSENTIAL, EVENTS, eventOf };
