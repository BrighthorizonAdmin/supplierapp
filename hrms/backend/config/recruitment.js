/** Recruitment and onboarding settings. */
module.exports = {
  STAGES: ['Applied', 'Screening', 'Interview', 'Offer', 'Hired', 'Rejected'],
  SOURCES: ['Naukri', 'LinkedIn', 'Referral', 'Website', 'Walk-in', 'Campus'],
  JOB_STATUSES: ['Pending approval', 'Open', 'On hold', 'Filled', 'Closed', 'Rejected'],
  MODES: ['In person', 'Video', 'Phone'],
  // Onboarding checklist and who owns each item. "Manager" items can be ticked by the joiner's reporting manager.
  CHECKLIST: [
    ['Offer letter signed', 'HR'], ['Identity and address documents collected', 'HR'], ['Bank, PAN and UAN details captured', 'Finance'],
    ['Work email and HRMS login created', 'IT'], ['Laptop and ID card allocated', 'IT · Admin'], ['Shift and reporting manager assigned', 'HR'],
    ['Induction and policy walkthrough', 'HR'], ['Buddy assigned for the first week', 'Manager'],
  ],
};
