# HTML → React migration checklist

Source of truth: `C:\HRMS\index (3) 1.html` (never modified, kept as the backup and design reference).
Scope: the People & HR (HRMS) workspace and its sign-in and workspace screens. Sales CRM and Finance are
not part of this app; their addresses show a short note that they still live in the original file.

Status: ✅ done and tested against the original

## Foundation
- ✅ Vite 5 + React 18 + React Router 6 (hash routes with the same page names, e.g. `#/hr-leave`)
- ✅ Original CSS unchanged (`src/styles/legacy.css`) + Tailwind 3.4.17 with the original theme
- ✅ Seed data = the original's data after load (`src/data/seed.json`), same localStorage keys
- ✅ Central store (`src/store/store.js`): one place for data, saves to localStorage, re-renders on change
- ✅ Layout: sidebar, top bar, View-as role switch, theme, notifications, reset data, workspace menu
- ✅ Sign out after the inactivity time set under Users & access (default 30 minutes)

## Priority modules
- ✅ Employees: list with today's status, search, filters, cards view, profile popup, export, correction requests, bulk update
- ✅ Add / edit employee as full pages: validation, unique ID, no reporting loops
- ✅ Profile actions: request a correction, probation review, promote or transfer, edit my details (photo), mark as exited
- ✅ Org chart: from Reports to, multi-level, expand / collapse, loops cannot form
- ✅ Leave: balances, apply, my requests / to approve / history, approve, reject with reason, withdraw, cancel, delegation, policy, year-end
- ✅ Payroll run (HR and Admin): 5-step workflow, totals, Summary and Breakdown tables, adjustments, loans, bank file, journal, register
- ✅ Payslip screen `#/hr-payslip/<id>/<month>`: print and download; employees see only their own paid months

## All other screens
- ✅ Sign in, forgot password (2 steps), two-step verification code, workspace select
- ✅ Dashboard (with automated reminders) · My workspace
- ✅ Documents (versions, expiry, policy acknowledgements) · Assets · Announcements · Helpdesk (service levels)
- ✅ Attendance (punch, breaks, corrections, overtime, edit times) · Shifts (week / month) · Holidays
- ✅ Reimbursements
- ✅ Recruitment (pipeline, openings, interviews, feedback, offers, offer letter, requisitions)
- ✅ Onboarding (checklist, create employee record)
- ✅ Performance (goals, reviews, history, improvement plans, development actions)
- ✅ Exit (resignation, approval, checklist, settlement, letters)
- ✅ Reports (14 CSV exports, department filter, scheduled reports, KPI definitions)
- ✅ Data & security (backup, restore, CSV import with row checks, access review, two-step setting, retention)
- ✅ Audit log · Users & access (users, permissions, sessions, inactivity policy)
- ✅ "New" button: every People & HR item opens its popup

## Deliberate differences from the original
- Added on request: the Employee model columns, check-in/out editing limited to Super Admin and HR Manager,
  documents inside each profile, full-page add/edit, the Payroll Breakdown view, the payslip screen and the
  org-chart summary chip. Those pages differ from the original only where the additions sit.
- Tab highlight on Holidays (employees, managers) and Reimbursements (Admin, HR, managers): the original
  highlights the first tab while listing another; React highlights the tab whose list is shown.
- New job openings no longer reuse the ID `J5` (the original's counter started below a seeded requisition,
  so its first new opening shared that ID).
- Users & access opens inside the People & HR frame; the original opens it in the Sales CRM frame.
- Restore accepts a backup without CRM data (the original required CRM leads in the file).
- The sidebar keeps its scroll position when you change page; the original jumped back to the top.

## How it was checked
- Every screen × every role (Admin, HR, Manager, Employee) compared with the original in Edge at 1440 × 900,
  with the same frozen date and fresh data, scrolling through the whole page. Apart from the deliberate
  differences above, screens are identical or differ by under 0.1% of pixels (font anti-aliasing).
- No console errors on any screen for any role.
- Click-through tests for every module (sign-in, employees, org chart, leave, payroll, attendance, helpdesk,
  recruitment, onboarding, performance, exit, reports, data & security, users & access, quick create).
- `npm run build` succeeds.

## Backend integration (HRMS_backend)

The app moved from `hrms-react/` into `HRMS_backend/frontend/` and now runs against the Express + MongoDB backend.

- Removed: the sample data (`src/data/seed.json`, kept in `backup/react-sample-data/`), the localStorage
  database and View-as role keys, the "Reset demo data" button, the front-end two-step code popup, demo login defaults.
- Sign-in, refresh, sign-out, forgot password and role switching go through `/api/auth`; the role comes from the server.
- Connected: Employees (records, profile, changes, probation, bulk, corrections, documents, exit), Leave, Attendance
  and corrections, Timesheets (new page), Tasks (new page), Performance (goals, reviews), Dashboard, Audit log.
- Screens without a backend API keep their layout, show a notice and refuse to save instead of pretending to.
- Checked: production build; every page for Admin, HR, Manager and Employee in headless Chrome (no page errors,
  every API answer JSON); API flows for each role including 403s; writes confirmed in MongoDB.
