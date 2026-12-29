// Every backend endpoint the React screens use, grouped by module. Paths are relative to API_BASE (/api).
// These map 1:1 to backend/routes/*.js; no screen builds URLs of its own.
import { api, getAllPages, request } from './client.js';

const enc = encodeURIComponent;

/* /api/auth */
export const authApi = {
  login: (email, password, remember) => api.post('/auth/login', { email, password, remember }, { auth: false }),
  verifyLogin: (challengeId, otp, remember) => api.post('/auth/login/verify', { challengeId, otp, remember }, { auth: false }),
  resendLogin: challengeId => api.post('/auth/login/resend', { challengeId }, { auth: false }),
  logout: () => api.post('/auth/logout', {}, { auth: false }),
  me: () => api.get('/auth/me', undefined, { auth: false }),
  switchRole: role => api.post('/auth/switch-role', { role }),
  forgot: identifier => api.post('/auth/password/forgot', { identifier }, { auth: false }),
  resend: challengeId => api.post('/auth/password/resend', { challengeId }, { auth: false }),
  verify: (challengeId, otp) => api.post('/auth/password/verify', { challengeId, otp }, { auth: false }),
  reset: (resetToken, password, confirmPassword) => api.post('/auth/password/reset', { resetToken, password, confirmPassword }, { auth: false }),
};

/* /api/employees, /api/documents, /api/corrections, /api/exits */
export const employeesApi = {
  sync: () => api.get('/employees/sync'),
  list: query => api.get('/employees', query),
  orgTree: query => api.get('/employees/org-tree', query), // HR-029: the company reporting tree, built on the server
  // HR-018: the filtered list as CSV, made and audit-logged by the server
  exportCsv: query => request('GET', '/employees/export?' + new URLSearchParams(Object.entries(query || {}).filter(([, v]) => v !== '' && v != null && v !== 'All')).toString(), undefined, { raw: true }),
  get: id => api.get(`/employees/${enc(id)}`),
  me: () => api.get('/employees/me'),
  meta: () => api.get('/employees/meta'),
  create: body => api.post('/employees', body),
  update: (id, body) => api.put(`/employees/${enc(id)}`, body),
  selfUpdate: (id, body) => api.patch(`/employees/${enc(id)}/self`, body),
  setPhoto: (id, photo) => api.put(`/employees/${enc(id)}/photo`, { photo }),
  history: id => api.get(`/employees/${enc(id)}/history`),
  change: (id, body) => api.post(`/employees/${enc(id)}/changes`, body),
  salaryRevision: (id, body) => api.post(`/employees/${enc(id)}/salary-revisions`, body),
  salaryStructure: (id, body) => api.put(`/employees/${enc(id)}/salary-structure`, body),
  resetSalaryStructure: id => api.delete(`/employees/${enc(id)}/salary-structure`),           // HR-079: back to the company split   // { basicPct, hraPct, conv, allow: [[name, amt]] }
  leavePolicy: (id, overrides, note) => api.put(`/employees/${enc(id)}/leave-policy`, { overrides, note }),
  addNote: (id, text) => api.post(`/employees/${enc(id)}/notes`, { text }),
  editNote: (id, noteId, text) => api.put(`/employees/${enc(id)}/notes/${enc(noteId)}`, { text }), // HR-021: the earlier text is kept
  deleteNote: (id, noteId) => api.del(`/employees/${enc(id)}/notes/${enc(noteId)}`),
  probation: (id, dec, note) => api.post(`/employees/${enc(id)}/probation`, { dec, note }),
  bulk: body => api.post('/employees/bulk', body),
  deactivate: (id, reason) => api.post(`/employees/${enc(id)}/deactivate`, { reason }),
  reactivate: id => api.post(`/employees/${enc(id)}/reactivate`),
  startExit: (id, body) => api.post(`/employees/${enc(id)}/exit`, body),
  requestCorrection: (id, formData) => request('POST', `/employees/${enc(id)}/corrections`, formData),
  documents: id => api.get(`/employees/${enc(id)}/documents`),
  uploadDocument: (id, formData) => request('POST', `/employees/${enc(id)}/documents`, formData),
};

/* /api/document-requests (HR-032): HR asks an employee for a document; the employee uploads against it */
export const docRequestsApi = {
  list: status => api.get('/document-requests', status ? { status } : undefined),
  create: (empId, body) => api.post(`/employees/${enc(empId)}/document-requests`, body),
  cancel: (id, reason) => api.post(`/document-requests/${enc(id)}/cancel`, { reason }),
};

export const documentsApi = {
  download: docId => request('GET', `/documents/${enc(docId)}/download`, undefined, { raw: true }),
  replace: (docId, formData) => request('PUT', `/documents/${enc(docId)}/file`, formData),
  remove: docId => api.del(`/documents/${enc(docId)}`),
  remind: docId => api.post(`/documents/${enc(docId)}/remind`),                         // HR, Admin
};

/* /api/policies – company policy documents and acknowledgements */
export const policiesApi = {
  list: () => api.get('/policies'),
  create: formData => request('POST', '/policies', formData),                           // HR, Admin
  newVersion: (id, formData) => request('POST', `/policies/${enc(id)}/versions`, formData),
  download: id => request('GET', `/policies/${enc(id)}/download`, undefined, { raw: true }),
  acknowledge: (id, body) => api.post(`/policies/${enc(id)}/acknowledge`, body),        // HR-109: { version, name, agree } after opening it
  downloadVersion: (id, v) => request('GET', `/policies/${enc(id)}/versions/${enc(v)}/download`, undefined, { raw: true }), // HR, Admin
  acknowledgementsCsv: id => request('GET', `/policies/${enc(id)}/acknowledgements`, undefined, { raw: true, query: { format: 'csv' } }), // HR, Admin
  remind: id => api.post(`/policies/${enc(id)}/remind`),                                // HR, Admin
  remove: id => api.del(`/policies/${enc(id)}`),
};

export const correctionsApi = {
  list: () => api.get('/corrections'),
  approve: reqId => api.post(`/corrections/${enc(reqId)}/approve`),
  reject: (reqId, reason) => api.post(`/corrections/${enc(reqId)}/reject`, { reason }),
  full: reqId => api.get(`/corrections/${enc(reqId)}/full`), // HR-022: HR, Admin; every view is logged
};

export const exitsApi = {
  get: exitId => api.get(`/exits/${enc(exitId)}`),
  letter: (exitId, kind) => request('GET', `/exits/${enc(exitId)}/letter/${kind}`, undefined, { raw: true }), // HR-043: PDF from the server
  checklist: (exitId, index, done) => api.patch(`/exits/${enc(exitId)}/checklist/${index}`, { done }),
  action: (exitId, action, body) => api.post(`/exits/${enc(exitId)}/${action}`, body), // HR-042: approve sends { rehire }
  resign: body => api.post('/exits/resign', body),
  withdrawMine: exitId => api.post(`/exits/${enc(exitId)}/withdraw-mine`),
  fnfEstimate: exitId => api.get(`/exits/${enc(exitId)}/fnf-estimate`),                 // HR, Admin
  fnf: (exitId, amount, status, reason) => api.put(`/exits/${enc(exitId)}/fnf`, { amount, status, reason }), // HR, Admin; Paid: Admin. HR-087: amount < 0 = employee owes; reason when it differs from the estimate
  fnfStatement: exitId => request('GET', `/exits/${enc(exitId)}/fnf-statement`, undefined, { raw: true }), // HR-087: PDF (HR, Admin; the person once paid)
  recoverAsset: (exitId, tag, note) => api.post(`/exits/${enc(exitId)}/assets/${enc(tag)}/recover`, { note }), // HR-087
  changeLwd: (exitId, lwd, reason) => api.put(`/exits/${enc(exitId)}/lwd`, { lwd, reason }),   // HR, Admin; extension or earlier release
};

/* /api/audit-logs (Admin, read-only): ?area=&q=&from=&to=&limit= */
export const auditApi = {
  list: query => api.get('/audit-logs', query),
  // HR-133: CSV of every entry matching the filters (up to 50,000); the export is itself logged
  exportCsv: query => request('GET', '/audit-logs/export', undefined, { raw: true, query }),
  // HR-133: records an export made in the browser (utils/exportLog.js)
  exportEvent: body => api.post('/audit-logs/export-event', body),
};

/* /api/manager (MANAGER: reporting tree; ADMIN and HR: everyone) */
export const managerApi = {
  dashboard: () => api.get('/manager/dashboard'),
  orgChart: () => api.get('/manager/org-chart'),
  team: query => getAllPages('/manager/team', query),
  attendanceByDate: date => getAllPages('/manager/attendance', { date }),
  attendanceSummary: (month, days) => api.get('/manager/attendance/summary', days ? { month, days: 1 } : { month }), // HR-050: days=1 adds one code per day
  attendanceRecords: (from, to, employeeId) => getAllPages('/manager/attendance/records', { from, to, employeeId }),
  corrections: query => getAllPages('/manager/attendance/corrections', query),
  approveCorrection: (id, comment) => api.post(`/manager/attendance/corrections/${enc(id)}/approve`, { comment }),
  rejectCorrection: (id, comment) => api.post(`/manager/attendance/corrections/${enc(id)}/reject`, { comment }),
  regularise: (employeeId, date, reason) => api.post('/manager/attendance/regularise', { employeeId, date, reason }),
  leaves: query => getAllPages('/manager/leaves', query),
  leave: id => api.get(`/manager/leaves/${enc(id)}`),
  approveLeave: (id, comment) => api.post(`/manager/leaves/${enc(id)}/approve`, { comment }),
  rejectLeave: (id, comment) => api.post(`/manager/leaves/${enc(id)}/reject`, { comment }),
  timesheets: query => getAllPages('/manager/timesheets', query),
  activity: query => api.get('/manager/timesheets/activity', query), // HR-055: { from, to, employeeId?, department? }
  approveEntry: (id, comment) => api.post(`/manager/timesheets/${enc(id)}/approve`, { comment }),
  rejectEntry: (id, comment) => api.post(`/manager/timesheets/${enc(id)}/reject`, { comment }),
  tasks: query => getAllPages('/manager/tasks', query),
  createTask: body => api.post('/manager/tasks', body),
  updateTask: (id, body) => api.patch(`/manager/tasks/${enc(id)}`, body),
  cancelTask: id => api.post(`/manager/tasks/${enc(id)}/cancel`),
  goals: query => getAllPages('/manager/performance/goals', query),
  createGoal: body => api.post('/manager/performance/goals', body),
  updateGoal: (id, body) => api.patch(`/manager/performance/goals/${enc(id)}`, body),
  removeGoal: id => api.del(`/manager/performance/goals/${enc(id)}`),
  reviews: query => getAllPages('/manager/performance/reviews', query),
  saveReview: body => api.put('/manager/performance/reviews', body),
  history: employeeId => api.get(`/manager/performance/history/${enc(employeeId)}`),
};

/* self-service: /api/leaves, /api/attendance, /api/worklogs, /api/tasks */
/* /api/me (HR-013): everything on My workspace in one call */
export const meApi = { workspace: month => api.get('/me/workspace', { month }) };

export const leavesApi = {
  mine: () => api.get('/leaves/mine'),
  apply: body => api.post('/leaves', body),
  preview: query => api.get('/leaves/preview', query),          // HR-057: days counted, balance left, locked days
  record: body => api.post('/leaves/record', body),             // HR-057: HR/Admin record approved leave for an employee
  cancel: id => api.post(`/leaves/${enc(id)}/cancel`),
  all: query => getAllPages('/leaves', query),               // HR, Admin
  hrApprove: (id, comment) => api.post(`/leaves/${enc(id)}/hr-approve`, { comment }),
  hrReject: (id, comment) => api.post(`/leaves/${enc(id)}/hr-reject`, { comment }),
  applyWithFile: formData => request('POST', '/leaves', formData),
  edit: (id, body) => api.put(`/leaves/${enc(id)}`, body),
  attachment: id => request('GET', `/leaves/${enc(id)}/attachment`, undefined, { raw: true }),
  attach: (id, formData) => request('PUT', `/leaves/${enc(id)}/attachment`, formData),
  hrCancel: (id, reason) => api.post(`/leaves/${enc(id)}/hr-cancel`, { reason }),       // HR, Admin
  policy: () => api.get('/leaves/policy'),
  ledger: (year, empId) => api.get(empId ? `/leaves/ledger/${enc(empId)}` : '/leaves/ledger', { year }),   // HR-060
  setPolicy: items => api.put('/leaves/policy', { items }),                             // HR, Admin
  delegations: () => api.get('/leaves/delegations'),
  delegate: body => api.post('/leaves/delegations', body),
  removeDelegation: id => api.del(`/leaves/delegations/${enc(id)}`),
  yearEnd: year => api.get('/leaves/year-end', { year }),                                // HR, Admin
  runYearEnd: year => api.post('/leaves/year-end', { year }),
};

export const attendanceApi = {
  mine: month => api.get('/attendance/mine', { month }),
  myCorrections: () => api.get('/attendance/corrections/mine'),
  raiseCorrection: body => api.post('/attendance/corrections', body),
  applyCorrection: (id, comment) => api.post(`/attendance/corrections/${enc(id)}/apply`, { comment }),   // HR, Admin
  hrRejectCorrection: (id, comment) => api.post(`/attendance/corrections/${enc(id)}/reject`, { comment }), // HR, Admin
  settings: () => api.get('/attendance/settings'),
  setLock: body => api.put('/attendance/lock', typeof body === 'string' ? { date: body } : body), // HR-051: { day } or { date }
  arrears: status => api.get('/attendance/arrears', { status }),                                  // HR, Admin
  settleArrears: (id, note) => api.post(`/attendance/arrears/${enc(id)}/settle`, { note }),                                      // HR, Admin
  today: () => api.get('/attendance/today'),
  punch: (action, location, mode) => api.post('/attendance/punch', { action, ...(location ? { location } : {}), ...(mode ? { mode } : {}) }),
  setMode: (employeeId, date, mode, reason) => api.put('/attendance/records/mode', { employeeId, date, mode, reason }), // HR, Admin: Office ↔ Field / Offsite                                  // in | break | out
  editTimes: body => api.put('/attendance/records', body),                                     // HR, Admin
  overtime: view => getAllPages('/attendance/overtime', { view }),                             // mine | team
  addOvertime: body => api.post('/attendance/overtime', body),
  approveOvertime: id => api.post(`/attendance/overtime/${enc(id)}/approve`),
  overtimeReport: (month, department) => api.get('/attendance/overtime/report', department ? { month, department } : { month }), // HR-052
  rejectOvertime: (id, reason) => api.post(`/attendance/overtime/${enc(id)}/reject`, { reason }),
};

export const worklogsApi = {
  mine: (from, to) => api.get('/worklogs', { from, to }),
  add: body => api.post('/worklogs', body),
  edit: (id, body) => api.put(`/worklogs/${enc(id)}`, body),
  remove: id => api.del(`/worklogs/${enc(id)}`),
};

/* /api/performance – own goals and self-review, review cycles, improvement plans, development actions */
export const performanceApi = {
  assignReviewer: (reviewId, employeeId) => api.put(`/performance/reviews/${enc(reviewId)}/reviewer`, { employeeId }), // HR-038: HR, Admin
  mine: () => api.get('/performance/mine'),
  selfReview: (cycle, rating, text) => api.put('/performance/self-review', { cycle, rating, text }),
  addGoal: body => api.post('/performance/goals', body),
  updateGoal: (id, body) => api.patch(`/performance/goals/${enc(id)}`, body),
  goalProgress: (id, progress) => api.patch(`/performance/goals/${enc(id)}`, { progress }),
  removeGoal: id => api.del(`/performance/goals/${enc(id)}`),
  cycles: () => api.get('/performance/cycles'),
  startCycle: name => api.post('/performance/cycles', { name }),                          // HR, Admin
  plans: () => api.get('/performance/plans'),
  addPlan: body => api.post('/performance/plans', body),
  planCheckin: (id, note) => api.post(`/performance/plans/${enc(id)}/checkins`, { note }),
  planOutcome: (id, outcome, note) => api.post(`/performance/plans/${enc(id)}/outcome`, { outcome, note }),
  development: () => api.get('/performance/development'),
  addDevelopment: body => api.post('/performance/development', body),
  developmentStatus: (id, status) => api.patch(`/performance/development/${enc(id)}`, { status }),
};

export const tasksApi = {
  mine: status => api.get('/tasks/mine', { status }),
  setStatus: (id, status, progress) => api.patch(`/tasks/${enc(id)}/status`, { status, progress }),
};

/* /api/shifts (read-only), /api/holidays, /api/offices */
export const shiftsApi = {
  list: () => api.get('/shifts'),
  create: body => api.post('/shifts', body),                                   // HR, Admin
  update: (id, body) => api.put(`/shifts/${enc(id)}`, body),                   // HR, Admin
  roster: (from, to, query = {}) => api.get('/shifts/roster', { from, to, ...query }),
  assign: body => api.post('/shifts/assign', body),                            // HR, Admin
  assignTeam: body => api.post('/shifts/assign-team', body),                   // HR, Admin
  history: employeeId => api.get(`/shifts/history/${enc(employeeId)}`),
  requests: query => getAllPages('/shifts/change-requests', query),
  requestChange: body => api.post('/shifts/change-requests', body),
  approve: (id, comment) => api.post(`/shifts/change-requests/${enc(id)}/approve`, { comment }), // HR, Admin
  reject: (id, reason) => api.post(`/shifts/change-requests/${enc(id)}/reject`, { reason }),    // HR, Admin
  cancel: id => api.post(`/shifts/change-requests/${enc(id)}/cancel`),
};

/* /api/reports – HR reports (CSV from the server), KPIs, scheduled report emails (HR, Admin) */
export const reportsApi = {
  schedules: () => api.get('/reports/schedules'),
  addSchedule: body => api.post('/reports/schedules', body), // { report, frequency, recipients }
  stopSchedule: id => api.del(`/reports/schedules/${enc(id)}`),
  runSchedule: id => api.post(`/reports/schedules/${enc(id)}/run`),
  attendanceTrend: () => api.get('/reports/attendance-trend'),
  kpis: () => api.get('/reports/kpis'),
  download: (key, month) => request('GET', `/reports/${enc(key)}.csv${month ? `?month=${enc(month)}` : ''}`, undefined, { raw: true }), // HR-052: overtime takes a month
  rows: (key, query) => api.get(`/reports/${enc(key)}.json`, query),                       // HR-117: the report rows (JSON)
};

/* /api/assets – asset register (Admin), who holds what (HR), own assets and requests (everyone) */
// HR-048: biometric devices (HR, Admin)
export const biometricApi = {
  list: () => api.get('/biometric/devices'),
  create: body => api.post('/biometric/devices', body),
  update: (id, body) => api.put(`/biometric/devices/${enc(id)}`, body),
  rotateKey: id => api.post(`/biometric/devices/${enc(id)}/key`),
  users: id => api.get(`/biometric/devices/${enc(id)}/users`),
  setUser: (id, body) => api.put(`/biometric/devices/${enc(id)}/users`, body),
  importFile: (id, formData) => request('POST', `/biometric/devices/${enc(id)}/import`, formData),
  punches: query => api.get('/biometric/punches', query),
};

export const assetsApi = {
  list: query => getAllPages('/assets', query),                                // Admin
  mine: () => api.get('/assets/mine'),
  assigned: () => api.get('/assets/assigned'),                                 // Admin, HR (read-only, exit clearance)
  history: tag => api.get(`/assets/${enc(tag)}/history`),                      // Admin
  create: body => api.post('/assets', body),                                   // Admin
  update: (tag, body) => api.put(`/assets/${enc(tag)}`, body),                 // Admin
  assign: (tag, body) => api.post(`/assets/${enc(tag)}/assign`, body),         // Admin
  giveBack: (tag, body) => api.post(`/assets/${enc(tag)}/return`, body),       // Admin
  condition: (tag, body) => api.post(`/assets/${enc(tag)}/condition`, body),   // Admin
  repaired: tag => api.post(`/assets/${enc(tag)}/repaired`),                   // Admin
  retire: tag => api.post(`/assets/${enc(tag)}/retire`),                       // Admin
  request: body => api.post('/assets/requests', body),
};

/* /api/onboarding – Admin, HR, managers (their joiners) */
export const onboardingApi = {
  list: query => getAllPages('/onboarding', query),
  get: id => api.get(`/onboarding/${enc(id)}`),
  create: body => api.post('/onboarding', body),                                   // HR, Admin
  update: (id, body) => api.put(`/onboarding/${enc(id)}`, body),                   // HR, Admin
  tick: (id, index, done) => api.patch(`/onboarding/${enc(id)}/tasks/${index}`, { done }),
  complete: (id, createLogin) => api.post(`/onboarding/${enc(id)}/complete`, { createLogin }), // HR, Admin
};

// Public offer page (no sign-in): the token from the candidate's accept link
export const publicOffersApi = {
  get: token => api.get(`/public/offers/${enc(token)}`, undefined, { auth: false }),
  accept: token => api.post(`/public/offers/${enc(token)}/accept`, {}, { auth: false }),
  decline: (token, reason) => api.post(`/public/offers/${enc(token)}/decline`, { reason }, { auth: false }),
  letter: token => request('GET', `/public/offers/${enc(token)}/letter.pdf`, undefined, { raw: true, auth: false }), // HR-105: the candidate's letter
};

/* /api/claims – reimbursements */
export const claimsApi = {
  policy: () => api.get('/claims/policy'),
  list: (view, query = {}) => getAllPages('/claims', { view, ...query }),     // view: mine | approve | all
  get: id => api.get(`/claims/${enc(id)}`),
  create: formData => request('POST', '/claims', formData),                     // category, date, amount, description + file
  receipt: id => request('GET', `/claims/${enc(id)}/receipt`, undefined, { raw: true }),
  withdraw: id => api.post(`/claims/${enc(id)}/withdraw`),
  approve: (id, comment) => api.post(`/claims/${enc(id)}/approve`, { comment }),
  reject: (id, reason) => api.post(`/claims/${enc(id)}/reject`, { reason }),
  pay: (id, month) => api.post(`/claims/${enc(id)}/pay`, { month }),              // HR, Admin
  payMonths: () => api.get('/claims/pay-months'),                               // HR-089: next payroll not frozen, and the one after
};

export const holidaysApi = {
  list: query => api.get('/holidays', query),
  create: body => api.post('/holidays', body),                                 // HR, Admin
  update: (id, body) => api.put(`/holidays/${enc(id)}`, body),                 // HR, Admin
  remove: id => api.del(`/holidays/${enc(id)}`),                               // HR, Admin
  notify: id => api.post(`/holidays/${enc(id)}/notify`),                       // HR, Admin
};

export const officesApi = {
  list: () => api.get('/offices'),
  create: body => api.post('/offices', body),                                  // HR, Admin
  update: (name, body) => api.put(`/offices/${enc(name)}`, body),              // HR, Admin
};

/* /api/announcements */
export const announcementsApi = {
  list: query => getAllPages('/announcements', query),
  celebrations: () => api.get('/announcements/celebrations'),                   // HR-107: anniversaries and birthdays this week
  get: id => api.get(`/announcements/${enc(id)}`),
  create: body => api.post('/announcements', body),                            // HR, Admin
  update: (id, body) => api.put(`/announcements/${enc(id)}`, body),            // HR, Admin
  remove: id => api.del(`/announcements/${enc(id)}`),                          // HR, Admin
  pin: (id, pinned) => api.post(`/announcements/${enc(id)}/pin`, { pinned }),  // HR, Admin
  reads: id => api.get(`/announcements/${enc(id)}/reads`),                     // HR, Admin
  markRead: ids => api.post('/announcements/read', { ids }),
};

/* /api/helpdesk */
export const helpdeskApi = {
  categories: () => api.get('/helpdesk/categories'),
  list: query => getAllPages('/helpdesk/tickets', query),
  get: id => api.get(`/helpdesk/tickets/${enc(id)}`),
  create: body => api.post('/helpdesk/tickets', body),
  comment: (id, text) => api.post(`/helpdesk/tickets/${enc(id)}/comments`, { text }),
  setStatus: (id, status, comment) => api.post(`/helpdesk/tickets/${enc(id)}/status`, { status, comment }),
  assign: (id, assigneeId) => api.post(`/helpdesk/tickets/${enc(id)}/assign`, { assigneeId }),     // HR, Admin
  setPriority: (id, priority, reason) => api.post(`/helpdesk/tickets/${enc(id)}/priority`, { priority, reason }), // HR-115: the queue's team
  assignees: (queue, ticket) => api.get('/helpdesk/assignees', { queue, ticket }),               // HR, Admin; never the person who raised the ticket
};

/* /api/recruitment – Admin, HR, managers */
export const recruitmentApi = {
  stats: () => api.get('/recruitment/stats'),
  interviewers: () => api.get('/recruitment/interviewers'),
  jobs: query => getAllPages('/recruitment/jobs', query),
  createJob: body => api.post('/recruitment/jobs', body),                                   // HR, Admin
  updateJob: (id, body) => api.put(`/recruitment/jobs/${enc(id)}`, body),                   // HR, Admin
  updatePost: (id, body) => api.put(`/recruitment/jobs/${enc(id)}/post`, body),             // HR, Admin: { description?, channels?, published? }
  raiseRequisition: body => api.post('/recruitment/requisitions', body),
  approveRequisition: id => api.post(`/recruitment/requisitions/${enc(id)}/approve`),       // Admin
  recordChannel: (id, body) => api.post(`/recruitment/jobs/${enc(id)}/post/channels`, body), // HR-096: { channel, postedOn, link }
  removeChannel: (id, channel, body) => api.post(`/recruitment/jobs/${enc(id)}/post/channels/${enc(channel)}/remove`, body), // { removedOn, note }
  decideOpenings: (id, decision, note) => api.post(`/recruitment/jobs/${enc(id)}/openings/${decision}`, { note }), // Admin: HR-094 increase in openings
  rejectRequisition: (id, reason) => api.post(`/recruitment/requisitions/${enc(id)}/reject`, { reason }), // Admin
  candidates: query => getAllPages('/recruitment/candidates', query),
  addCandidate: formData => request('POST', '/recruitment/candidates', formData),           // HR, Admin
  updateCandidate: (id, body) => api.put(`/recruitment/candidates/${enc(id)}`, body),        // HR, Admin
  resume: id => request('GET', `/recruitment/candidates/${enc(id)}/resume`, undefined, { raw: true }),
  moveStage: (id, stage, reason) => api.post(`/recruitment/candidates/${enc(id)}/stage`, { stage, reason }), // HR, Admin
  scheduleInterview: (id, body) => api.post(`/recruitment/candidates/${enc(id)}/interviews`, body),       // HR, Admin
  rescheduleInterview: (ivId, body) => api.put(`/recruitment/interviews/${enc(ivId)}`, body),             // HR-103: HR, Admin (before feedback)
  cancelInterview: (ivId, reason) => api.post(`/recruitment/interviews/${enc(ivId)}/cancel`, { reason }), // HR-103: HR, Admin
  interviewInvite: ivId => request('GET', `/recruitment/interviews/${enc(ivId)}/invite.ics`, undefined, { raw: true }), // HR-103: HR, Admin, the interviewer
  feedback: (interviewId, body) => api.post(`/recruitment/interviews/${enc(interviewId)}/feedback`, body),
  makeOffer: (id, body) => api.post(`/recruitment/candidates/${enc(id)}/offer`, body),       // HR, Admin
  declineOffer: id => api.post(`/recruitment/candidates/${enc(id)}/offer/decline`),          // HR, Admin
  acceptOffer: id => api.post(`/recruitment/candidates/${enc(id)}/offer/accept`),            // HR, Admin
  offerLink: id => api.post(`/recruitment/candidates/${enc(id)}/offer/link`),
  emailOffer: id => api.post(`/recruitment/candidates/${enc(id)}/offer/email`, { base: `${location.origin}${location.pathname}` }), // HR, Admin: emails the letter and a fresh link                // HR, Admin: new accept link (token)
  reviseOffer: (id, body) => api.put(`/recruitment/candidates/${enc(id)}/offer`, body),         // HR-105: { ctc?, joiningDate?, reason } → new link
  offerLetterPdf: id => request('GET', `/recruitment/candidates/${enc(id)}/offer/letter.pdf`, undefined, { raw: true }), // HR-105: server PDF
  addNote: (id, text) => api.post(`/recruitment/candidates/${enc(id)}/notes`, { text }),     // HR-099: HR, Admin write; hiring manager reads
  editNote: (id, noteId, text) => api.put(`/recruitment/candidates/${enc(id)}/notes/${enc(noteId)}`, { text }), // the author; earlier wording kept
  withdrawNote: (id, noteId, reason) => api.post(`/recruitment/candidates/${enc(id)}/notes/${enc(noteId)}/withdraw`, { reason }), // the author
};

/* /api/payroll – HR and Admin run payroll (Finance approval, payment, bank file, settings: Admin); everyone their own payslips */
export const payrollApi = {
  logo: () => request('GET', '/payroll/settings/logo', undefined, { raw: true }),     // letterhead logo (HR, Admin)
  setLogo: (data, name) => api.put('/payroll/settings/logo', { data, name }),          // Admin
  removeLogo: () => api.del('/payroll/settings/logo'),                                 // Admin
  lop: month => api.get('/payroll/lop', { month }), // HR-061: loss of pay by employee
  runs: () => api.get('/payroll/runs'),                                                      // HR, Admin
  run: month => api.get(`/payroll/runs/${enc(month)}`),
  variance: (month, threshold) => api.get(`/payroll/runs/${enc(month)}/variance`, { threshold }), // HR-077                                       // HR, Admin
  start: month => api.post('/payroll/runs', { month }),                                       // HR, Admin
  addAdjustment: (month, body) => api.post(`/payroll/runs/${enc(month)}/adjustments`, body),  // HR, Admin
  removeAdjustment: (month, id) => api.del(`/payroll/runs/${enc(month)}/adjustments/${enc(id)}`),
  tdsSuggestions: month => api.get(`/payroll/runs/${enc(month)}/tds-suggestions`),   // HR-085
  acceptTds: (month, employeeIds, replaceManual) => api.post(`/payroll/runs/${enc(month)}/tds-suggestions/accept`, { employeeIds, replaceManual }),
  advance: (month, from) => api.post(`/payroll/runs/${enc(month)}/advance`, { from }),
  register: month => request('GET', `/payroll/runs/${enc(month)}/register`, undefined, { raw: true }),
  // HR-077: salary files for any bank
  bankFormats: () => api.get('/payroll/bank-formats'),
  addBankFormat: body => api.post('/payroll/bank-formats', body),                                   // Admin
  saveBankSetup: (key, body) => api.put(`/payroll/bank-formats/${enc(key)}/setup`, body),           // Admin
  validateBankFormat: (key, accepted, note) => api.post(`/payroll/bank-formats/${enc(key)}/validation`, { accepted, note }), // Admin
  removeBankFormat: key => api.post(`/payroll/bank-formats/${enc(key)}/remove`),                    // Admin
  salaryPreview: (month, format) => api.get(`/payroll/runs/${enc(month)}/salary-file`, { format }),
  makeSalaryFile: (month, body) => api.post(`/payroll/runs/${enc(month)}/salary-file`, body),
  salaryFiles: month => api.get(`/payroll/runs/${enc(month)}/salary-files`),
  salaryFile: id => request('GET', `/payroll/salary-files/${enc(id)}/file`, undefined, { raw: true }),
  cancelSalaryFile: (id, reason) => api.post(`/payroll/salary-files/${enc(id)}/cancel`, { reason, notUploaded: true }), // Admin
  hold: (month, employeeId, reason) => api.post(`/payroll/runs/${enc(month)}/holds`, { employeeId, reason }),            // HR, Admin
  release: (month, employeeId, reason) => api.post(`/payroll/runs/${enc(month)}/holds/${enc(employeeId)}/release`, { reason }),
  myPayslips: () => api.get('/payroll/payslips/mine'),
  payslip: (month, employeeId) => api.get(`/payroll/payslips/${enc(month)}/${enc(employeeId)}`),
  payslipPdf: (month, employeeId) => request('GET', `/payroll/payslips/${enc(month)}/${enc(employeeId)}/pdf`, undefined, { raw: true }), // HRM-011
  loans: () => api.get('/payroll/loans'),                                                     // HR, Admin
  myLoans: () => api.get('/payroll/loans/mine'),
  createLoan: body => api.post('/payroll/loans', body),                                       // HR, Admin
  changeEmi: (id, body) => api.put(`/payroll/loans/${enc(id)}/emi`, body),                   // HR-076
  pauseLoan: (id, body) => api.post(`/payroll/loans/${enc(id)}/pause`, body),
  closeLoan: (id, body) => api.post(`/payroll/loans/${enc(id)}/close`, body),
  settings: () => api.get('/payroll/settings'),                                               // HR, Admin
  saveSettings: body => api.put('/payroll/settings', body),                                   // Admin
  ptGaps: () => api.get('/payroll/pt-gaps'),                                                  // HR-092: HR, Admin
  setPtExemption: (employeeId, exempt, reason) => api.put(`/payroll/pt-exemptions/${enc(employeeId)}`, { exempt, reason }),
};

/* /api/security – Data & security (Admin; HR the overtime threshold); CSV import is under /api/employees/import */
export const securityApi = {
  settings: () => api.get('/security/settings'),
  saveSettings: body => api.put('/security/settings', body),
  mfaTest: () => api.post('/security/mfa/test'),                                              // Admin
  mfaTestVerify: (challengeId, otp) => api.post('/security/mfa/test/verify', { challengeId, otp }),
  backup: () => request('GET', '/security/backup', undefined, { raw: true }),               // Admin
  restorePreview: formData => request('POST', '/security/restore/preview', formData),        // Admin
  restoreCommit: (id, confirm) => api.post(`/security/restore/${enc(id)}/commit`, { confirm }),
  accessReview: () => api.get('/security/access-review'),                                    // Admin
  confirmAccess: id => api.post(`/security/access-review/${enc(id)}/confirm`),
  setActive: (id, active) => api.post(`/security/users/${enc(id)}/${active ? 'activate' : 'deactivate'}`),
  retention: () => api.get('/security/retention'),                                           // Admin
  anonymise: (employeeId, confirm) => api.post(`/security/anonymise/${enc(employeeId)}`, { confirm }),
  exports: () => api.get('/security/exports'),                                               // Admin
  jobs: () => api.get('/security/jobs'),                                                     // Admin: scheduled jobs and recent runs
  saveJob: (name, body) => api.put(`/security/jobs/${enc(name)}`, body),
  runJob: name => api.post(`/security/jobs/${enc(name)}/run`),
  importPreview: formData => request('POST', '/employees/import/preview', formData),         // HR, Admin
  importCommit: id => api.post(`/employees/import/${enc(id)}/commit`),
};

/* /api/access – Users & access (Admin only) */
export const accessApi = {
  users: query => getAllPages('/access/users', query),
  invite: body => api.post('/access/users/invite', body),
  rename: (id, name) => api.put(`/access/users/${enc(id)}`, { name }),
  setRole: (id, role) => api.put(`/access/users/${enc(id)}/role`, { role }),
  setEmployee: (id, employeeId) => api.put(`/access/users/${enc(id)}/employee`, { employeeId: employeeId || null }), // HRM-002
  setActive: (id, active) => api.post(`/access/users/${enc(id)}/${active ? 'activate' : 'deactivate'}`),
  remove: id => api.del(`/access/users/${enc(id)}`),
  activity: id => api.get(`/access/users/${enc(id)}/activity`),
  sessions: () => api.get('/access/sessions'),
  revoke: id => api.post(`/access/sessions/${enc(id)}/revoke`),
  revokeOthers: () => api.post('/access/sessions/revoke-others'),
  permissions: () => api.get('/access/permissions'),
  setPermission: (module, role, enabled) => api.put('/access/permissions', { module, role, enabled }),
  policy: () => api.get('/access/session-policy'),
  setPolicy: idleMinutes => api.put('/access/session-policy', { idleMinutes }),
  // one user's own limits: screens switched off for them, devices they may use, hours they may sign in · PENDING on the server
  restrictions: id => api.get(`/access/users/${enc(id)}/restrictions`),
  setRestrictions: (id, body) => api.put(`/access/users/${enc(id)}/restrictions`, body),
  allowDevice: (id, deviceId) => api.post(`/access/users/${enc(id)}/devices/${enc(deviceId)}/allow`),
  removeDevice: (id, deviceId) => api.del(`/access/users/${enc(id)}/devices/${enc(deviceId)}`),   // { screensOff: [], loginHours: { days: [], from, to } | null, devices: { trustedOnly } }
};

/* /api/mail – your Outlook account, written emails, email settings and log (backend/controllers/mailController.js) */
export const mailApi = {
  status: () => api.get('/mail/status'),
  connectUrl: () => api.get('/mail/oauth/start'),
  disconnect: () => api.del('/mail/account'),
  recipients: () => api.get('/mail/recipients'),
  send: body => api.post('/mail/send', body),
  logs: query => api.get('/mail/logs', query),
  prefs: () => api.get('/mail/prefs'),
  setPrefs: categories => api.put('/mail/prefs', { categories }),
};

/* /api/notifications – your own */
export const notificationsApi = {
  list: () => api.get('/notifications'),
  read: ids => api.post('/notifications/read', ids === 'all' ? { all: true } : { ids }),
  remind: (kind, ref) => api.post('/notifications/remind', { kind, ref }), // Admin, HR, Manager; the server works out who has to act
  // push devices and preferences of the signed-in login (backend/controllers/pushController.js)
  pushConfig: () => api.get('/notifications/push/config'),
  pushSubscribe: subscription => api.post('/notifications/push/subscribe', { subscription }),
  pushDevices: () => api.get('/notifications/push/devices'),
  pushRemoveDevice: id => api.del('/notifications/push/devices/' + enc(id)),
  pushUnsubscribe: endpointHash => api.post('/notifications/push/unsubscribe', { endpointHash }),
  pushTest: () => api.post('/notifications/push/test', {}),
  prefs: () => api.get('/notifications/prefs'),
  setPrefs: body => api.put('/notifications/prefs', body),
  remindPreview: items => api.post('/notifications/remind/preview', { items }), // sends nothing: how many others each reminder would reach
};


// Public careers page (no sign-in): job list and applying (multipart, with a reCAPTCHA token in "captcha")
export const careersApi = {
  jobs: () => api.get('/public/jobs', undefined, { auth: false }),
  apply: (jobId, formData) => request('POST', `/public/jobs/${enc(jobId)}/apply`, formData, { auth: false }),
};

/* /api/tax – income tax: regime, declarations, proofs, window, tax rules (HR-084); TDS projection and Form 16 (HR-085) */
export const taxApi = {
  mine: () => api.get('/tax/mine'),                                                // { fy, regime, declarations, proofs, window, form16: [fy] }
  saveMine: body => api.put('/tax/mine', body),                                    // { regime, declarations }
  uploadProof: (section, formData) => request('POST', `/tax/mine/proofs/${enc(section)}`, formData),
  form16: (fy, part = 'B') => request('GET', `/tax/mine/form16/${enc(fy)}?part=${enc(part)}`, undefined, { raw: true }), // HR-085: Part B / Form 130 or Part A
  form16List: fy => api.get(`/tax/form16/${enc(fy)}`),                             // HR, Admin
  issueForm16: (fy, employeeIds) => api.post(`/tax/form16/${enc(fy)}/issue`, employeeIds ? { employeeIds } : {}), // HR, Admin
  uploadPartA: (employeeId, fy, formData) => request('POST', `/tax/employees/${enc(employeeId)}/form16/${enc(fy)}/part-a`, formData), // HR, Admin
  employeeForm16: (employeeId, fy, part = 'B') => request('GET', `/tax/employees/${enc(employeeId)}/form16/${enc(fy)}?part=${enc(part)}`, undefined, { raw: true }), // HR, Admin (logged)
  projection: (employeeId, month) => api.get('/tax/projection', { employeeId, month }), // HR, Admin
  setPayrollTds: (fy, enabled, note) => api.put(`/tax/payroll-tds/${enc(fy)}`, { enabled, note }), // Admin; needs CA-confirmed rules
  employees: () => api.get('/tax/employees'),                                      // HR, Admin
  setWindow: body => api.put('/tax/window', body),                                 // HR, Admin: { open, closesOn }
  verifyProof: (employeeId, section, status, note) => api.post(`/tax/employees/${enc(employeeId)}/proofs/${enc(section)}`, { status, note }), // HR, Admin
  proofFile: section => request('GET', `/tax/mine/proofs/${enc(section)}/file`, undefined, { raw: true }),
  employeeProofFile: (employeeId, section) => request('GET', `/tax/employees/${enc(employeeId)}/proofs/${enc(section)}/file`, undefined, { raw: true }), // HR, Admin (logged)
  setEmployerNps: (employeeId, amount) => api.put(`/tax/employees/${enc(employeeId)}/employer-nps`, { amount }), // HR, Admin (80CCD(2), if the company provides NPS)
  rules: () => api.get('/tax/rules'),                                              // HR, Admin
  saveRules: (fy, body) => api.put(`/tax/rules/${enc(fy)}`, body),                 // Admin: { rules, note } → a new Draft version
  verifyRules: (fy, body) => api.post(`/tax/rules/${enc(fy)}/verify`, body),       // Admin: { confirmedBy, note }
  withdrawRules: (fy, body) => api.post(`/tax/rules/${enc(fy)}/withdraw`, body),   // Admin: { note }
};
