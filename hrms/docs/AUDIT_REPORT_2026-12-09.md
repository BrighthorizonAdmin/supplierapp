# Buvvas HRMS: cleanup, module removal and full application audit (9 Dec 2026)

Everything below was run against the real application: the backend on port 5000 (your nodemon session, serving the freshly
built `frontend/dist`), MongoDB `buvvas_hrms` on localhost, and headless Chrome driving the real pages. Test records were tagged
`E2E`, and every one of them was removed at the end. No salary payment, bank file, restore, anonymisation or year-end run was executed.

## Verdict

**The remaining modules work, are connected to the backend and MongoDB, and enforce role permissions. Final regression: 367
tests, 365 passed, 2 blocked, 0 failed.**

It is **not yet ready for real users**. Four blockers are about data and configuration, not code (see "Before go-live"):
1. The database still holds the demo seed data.
2. 15 of 16 employees have no salary, so payroll excludes them.
3. Email (SMTP) is not configured.
4. HRMS shares the `users` and `notifications` collections with the CRM app.

---

## A. Cleanup

**Backup first.** Before deleting anything I saved `hrms/backup/pre-cleanup-2026-12-09.tar.gz` (337 files). It holds the full
source including uncommitted and untracked work, but not `node_modules`, `dist`, uploaded files or `.env`. It is **not**
git-ignored, so don't commit it unless you want it in the repo.

**Deleted after the dependency checks** (nothing else imports or requires them):

| Area | Files |
|---|---|
| Backend routes (4) | `claimRoutes`, `assetRoutes`, `onboardingRoutes`, `reportRoutes` |
| Backend controllers (5) | `claimController`, `assetController`, `onboardingController`, `reportController`, `performanceExtraController` |
| Backend services (1) | `services/reports.js` |
| Backend models (10) | `Asset`, `AssetHistory`, `Onboarding`, `ReportSchedule`, `ReviewCycle`, `ImprovementPlan`, `DevelopmentAction`, `Goal`, `PerformanceReview`, `ShiftChangeRequest` |
| Frontend pages (7 folders) | `Shifts`, `Claims`, `Onboarding`, `Performance`, `Reports`, `Audit`, `Assets` |
| Frontend modals (5) | `ClaimModal`, `OnboardModal`, `PerformanceModals`, `SchedModal` (the Reports schedule popup), `AssetModals` |
| Frontend utils (2) | `utils/claims.js`, `utils/reports.js` |
| Postman (3) | Assets, Onboarding, Reimbursements collections |

**Also removed:**
- **Routes:** 66 backend routes (282 → 216) and 7 frontend routes.
- **Postman:** 123 requests to removed endpoints, pruned from the Employees, Everyday, Manager, Shifts_Holidays and Users_Access
  collections. The generator now filters them via the new `postman/tools/removed-endpoints.mjs`.
- **Wiring:** server mounts, the report scheduler, permission-matrix entries, reminder types, sidebar/route/title entries, store
  loaders, API client groups, and the dashboard, workspace, profile and exit references.
- **Asset wording:** the Helpdesk "Asset request" category (no ticket used it) and asset text in Helpdesk, Quick create and Exit.

**Kept on purpose (shared dependencies):**

| Kept | Why |
|---|---|
| `Shift`, `ShiftAssignment`, `services/schedule.js`, read-only `GET /api/shifts` | Attendance checks late arrival and early departure against each person's shift. The employee record keeps its shift field. |
| `Reimbursement` model, `config/claims.js` | Payroll still adds claims already paid in past months, so old payslips calculate the same. |
| `AuditLog` model and all audit writes | Every module records its actions. Admin still sees a person's activity in Users & access. Only the viewer page and its read API were removed. |
| `ScheduleModals.jsx` | Holds the Holiday and Office popups (only its shift popups were removed). |
| Exit checklist text "Company assets returned", "Reimbursements and advances cleared" | Stored by position inside existing exit records; physical handover is still an exit step. |
| Backup collection list | Old `goals`, `performance_reviews`, `assets`, `onboarding` data stays restorable. |

**Behaviour change: Recruitment.** Accepting an offer used to create an Onboarding record, and completing onboarding created the
employee. Now acceptance marks the candidate **Hired**, fills one opening, and shows **Add as employee**, which opens the normal
Add employee form.

## B. Remaining modules

| Module | Sub-features |
|---|---|
| Dashboard | KPIs, attendance summary, approvals, reminders and "Send reminder", anniversaries, recent activity, CSV export |
| My workspace | Check in, break and check out; month summary; leave balance; my requests; announcements; shift this week; holidays; payslips; attendance history and export; overtime; loans; profile corrections |
| Employees | Directory, filters, search, CSV export, add/edit form (19 fields), detail page, promote/transfer, salary revision, probation, bulk update, photo, deactivate/reactivate, Documents tab (upload, versions, download, delete, expiry reminder, letter templates), Resigned tab, correction approvals |
| Org chart | Reporting lines, departments, profile popups |
| Documents (employee) | Own documents, company policies, acknowledgement |
| Attendance | Team day and month views, corrections (manager step, HR apply), HR time edits, overtime, lock date, regularisation, export |
| Leave | Apply, edit, withdraw, attachments, manager step, HR final step, HR cancel, policy, delegation, year-end, balances |
| Timesheets | Log, edit, delete, manager approve/reject |
| Holidays and offices | Per-state lists (Telangana, Andhra Pradesh), add/edit/delete holidays, offices and their state, optional holidays |
| Payroll | Monthly run, five steps, adjustments (incentive, bonus, LOP, TDS), loans, register, journal, payslips, settings |
| Recruitment | Openings, requisitions (Admin approval), candidates with resume, stages, interviews, feedback, offers, hiring |
| Tasks | Assign, edit, cancel, own progress |
| Resignation / Exit | Resign, withdraw, HR-started exit, approve/reject, checklist, F&F estimate and amount, complete |
| Announcements | Publish, edit, pin, delete, audience, read receipts |
| Helpdesk | Raise, HR and Admin queues, assign, comments, status, service levels |
| Notifications | Bell, unread count, mark all read |
| Data & security | Backup, restore preview, CSV import, access review, retention, anonymisation, overtime threshold, two-step verification setup |
| Users & access | Users, invite, role, activate/deactivate, remove, sessions, permission matrix, session policy |
| Authentication | Sign-in, sessions, logout, forgot password with 6-digit code |

**Source inventory:**
- Frontend: 26 routes, 24 page files, 43 modals in 14 modal files, 46 forms, 220 field elements, 199 buttons, 17 tab groups.
- Backend: 216 endpoints in 22 API groups, 23 controllers, 18 services, 3 middleware, 43 models.

## C. Module-wise testing

Each mark is a passing test of that layer. "UI" means it was driven in a real browser.

| Module | UI | Fields | Buttons | API | MongoDB | End-to-end |
|---|---|---|---|---|---|---|
| Auth and sessions | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ (2-step blocked) |
| Dashboard | ✔ | n/a | ✔ export | ✔ | ✔ every count matched the DB | ✔ |
| Employees | ✔ | ✔ 19 form fields, validation | ✔ | ✔ | ✔ incl. encrypted PAN and bank | ✔ create → edit → history → deactivate |
| Documents | ✔ | ✔ | ✔ upload, replace, delete, download | ✔ | ✔ metadata, bytes identical | ✔ incl. .exe, fake PDF and >5 MB refused |
| Org chart | ✔ | n/a | ✔ | ✔ | ✔ | ✔ new employee placed under the right manager |
| Attendance | ✔ | ✔ | ✔ punch, break, out | ✔ | ✔ | ✔ correction, overtime, HR edit, regularise |
| Leave | ✔ | ✔ | ✔ approve, cancel | ✔ | ✔ | ✔ apply → manager → HR → bell → HR cancel |
| Timesheets | ✔ | ✔ | ✔ | ✔ | ✔ hours computed | ✔ log → approve |
| Holidays and offices | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ new office in every dropdown; TS and AP lists separate; closing an office with staff refused |
| Payroll | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ LOP recalculated exactly (net ₹67,677), register, loans, settings |
| Recruitment | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ opening → candidate with resume → stages → offer → hired → Add as employee |
| Tasks | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ assign → progress |
| Resignation / Exit | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ resign → withdraw; full exit to Exited |
| Announcements | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ publish → read receipts → pin, edit, delete |
| Helpdesk | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ raise → assign → comment → resolve → close |
| Notifications | ✔ | n/a | ✔ | ✔ | ✔ unread count equals the DB | ✔ |
| Data & security | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ backup, restore preview, CSV import, settings |
| Users & access | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ invite → role → deactivate → remove, sessions, permission switch |

## D. Roles

The sidebars below were checked in a real browser. Every role's direct-URL access was also tested, as were backend refusals for
forbidden calls.

| Role | Sidebar |
|---|---|
| Admin | Dashboard, My workspace, Employees, Org chart, Attendance, Leave, Timesheets, Holidays, Payroll, Recruitment, Tasks, Announcements, Helpdesk, Data & security, Users & access |
| HR | Same as Admin, without Users & access |
| Manager | Dashboard, My workspace, Employees, Org chart, Attendance, Leave, Timesheets, Holidays, Recruitment, Tasks, Announcements, Helpdesk |
| Employee | My workspace, Org chart, Documents, Leave, Timesheets, Holidays, Tasks, Resignation, Announcements, Helpdesk |

No role can reach Assets, Shifts, Reimbursements, Onboarding, Performance, Reports or Audit log: the URLs show "page not found"
and the APIs return 404. Other checks that passed:
- 26 read and 21 write authorization cases.
- Field-level hiding: salary, bank and PAN are visible only to self and HR/Admin.
- Manager scope is limited to their own reporting tree.
- Sessions survive a refresh; logout, revoked and expired sessions are refused.
- Deactivated logins are refused.

## E. Database

**HRMS collections.** 43 models, each with an explicit collection name (`employees`, `attendance`, `leave_requests`,
`payroll_runs`, `audit_logs`, …). Integrity check after testing: 16 employees, 116 attendance rows, 8 leave requests, 6 users and
the December payroll run (step 0, no adjustments), all unchanged. Historical `goals` (4) and `performance_reviews` (2) were kept.

**`audit_logs` vs `auditlogs`.** These are **two different applications, not a duplicate**:
- `audit_logs` (898+ records) is HRMS's. Its model sets `collection: 'audit_logs'`, every HRMS module writes to it, and nothing in
  HRMS reads or writes `auditlogs`.
- `auditlogs` (7 records, all on 8 Dec) belongs to the **supplier/CRM app** on the `main` branch
  (`backend/modules/audit/model/AuditLog.model.js`, fields `entity`/`entityId`/`performedBy`). It recorded logins of your HRMS
  Admin and HR users, so the CRM app was run against this database.
- Merging them would corrupt both audit trails, so **no migration** was done and both are untouched. Removing the Audit log
  *screen* does not affect logging: audit writes and the per-user activity in Users & access still work (tested).

**CRM/e-commerce collections.** Around 40 collections (`dealers`, `orders`, `invoices`, `roles`, `settings`, …) were not read,
changed or dropped. HRMS's only bulk-delete code is the Admin restore, and it touches only HRMS collections.
⚠ **Shared collections:** the CRM app's default model names also map to **`users`** and **`notifications`**. Both apps' fields
already sit on the same user documents. I left them alone, but this should be separated (see "Before go-live").

## F. Notification bug: Employee received "Leave request waiting for your decision"

**Root cause.**
- Approval reminders and "X applied for leave" notices went to the requester's direct `reportingManager`, regardless of whether
  that person can approve.
- In the data, **Ishaan Rao (BV-1090) reports to Priya Sharma, whose login role is Employee.** The approval APIs refuse
  Employees, so Priya was told to decide a request she could never open.
- The same flaw made Admin's "To approve" list miss requests she *is* the approver for, for example Sanjay's leave, since he
  reports to Meera.

**Fix.**
- New `services/approver.js` finds the approver: the nearest active person up the reporting line whose login is Manager, HR or
  Admin, otherwise HR.
- It is used by the in-app notices (`services/inbox.js`), the reminders (`reminderController.js`), and a new `awaitingMe` flag on
  the leave and attendance-correction lists (`managerTimeController.js`).
- The Leave and Attendance screens use that flag (`leaveActions.js`, `utils/attendance.js`, `store/sync.js`).

**Retest with real accounts.**
- Every employee's approver is a Manager, HR or Admin login; BV-1090 now goes to Sanjay.
- Priya applied for leave: only Sanjay was notified. After his approval Priya got a progress notice, and after HR's final
  approval she saw "approved" in her bell. No Employee login received an approval request.
- Admin's "To approve" now shows 1 (Sanjay), HR 0, Sanjay 3.

## G. Server

- **Port 5000:** your `nodemon server.js` (`npm run dev` in `hrms/backend`) was already running from the correct folder. It
  restarted itself on every backend change, so I verified it rather than killing your session. MongoDB is connected and startup
  has no errors.
- **Frontend:** `npm run build` succeeded into the real `frontend/dist`, and port 5000 serves that build (`index-D0tZict1.js`).
  `index.html` is sent `no-cache` and assets are hashed, so browsers can't keep an old version.
- **Vite dev server:** the proxy also works (checked on 5173 with a session cookie).

## H. Statistics

| | |
|---|---|
| Modules inspected | 19 |
| Pages / routes | 26 frontend routes, 24 page files, all opened in a browser for every permitted role |
| Fields | 220 field elements in source. 304 popup fields inspected in the browser (label, type, required, options, default). About 120 fields value-tested end to end (form → request payload → MongoDB → screen after reload). |
| Buttons and tabs | 199 buttons in source. 177 tab clicks, 97 popups opened and closed, exports produced non-empty files. 78 action buttons (approve, reject, punch, cancel…) exercised in the workflow tests. |
| API endpoints | 216 in total, 136+ called directly with checks; more through the browser workflows |
| Workflows end to end | 24 |
| Final regression | **367 tests: 365 passed, 2 blocked, 0 failed.** The one failure in the run was the Vite proxy check while Vite was stopped; it passed once Vite was started. |
| Blocked | Two-step sign-in (needs SMTP; the safety guard was not bypassed, and its OTP rules were verified through the shared reset-code service). Google sign-in (not implemented). |
| Issues fixed | 9 (below) |

**Issues found and fixed (each retested):**

| # | Issue | Root cause | Files | Retest |
|---|---|---|---|---|
| 1 | Approval notices/reminders sent to an Employee-role manager | Recipient was the direct manager, not someone who can approve | `services/approver.js` (new), `services/inbox.js`, `reminderController.js` | ✔ |
| 2 | Admin/HR "To approve" missed requests they are the approver for (leave and corrections) | Frontend guessed the approver; only "no manager" went to HR/Admin | `managerTimeController.js`, `store/sync.js`, `leaveActions.js`, `utils/attendance.js` | ✔ |
| 3 | "Delegate my approvals" offered people who can't approve | Dropdown listed every employee; server always refused them | `leaveExtraController.js`, `LeaveModals.jsx`, `store/sync.js`, `store/store.js` | ✔ |
| 4 | Refreshing an employee's page jumped back to the list | Redirect fired before the directory loaded | `EmployeeDetailPage.jsx` | ✔ |
| 5 | Dead "Cancel" button on your own approved leave | UI offered it; server always refused (409). Message said "A approved". | `LeavePage.jsx`, `selfServiceController.js` | ✔ |
| 6 | Office dropdown fallback listed offices that don't exist (Bengaluru, Chennai, Pune) | Hardcoded lists | `data/constants.js` | ✔ |
| 7 | Asset leftovers (Helpdesk "Asset request" category and wording) | Not covered by the first removal | `config/helpdesk.js`, Helpdesk, Quick create, Exit | ✔ |
| 8 | Postman collections still called removed APIs | Generated before the removal | `postman/*`, `tools/removed-endpoints.mjs` (new) | ✔ JSON valid |
| 9 | README documented removed modules | Docs not updated | `README.md` | n/a |

During testing, my lock-date test set the attendance lock date to 30 Oct 2026, which the app deliberately never allows to be
undone. I restored the original "no lock" value directly in MongoDB. The audit entry for it remains, attributed to the HR test
login.

## Before go-live: needs your decision (not changed)

1. **Demo data is the whole dataset.** Employees, attendance, leave and the test logins come from `seed/employees.demo.json` and
   the seed scripts. Replacing them with real people is your call; I did not delete them.
2. **15 of 16 employees have no CTC or salary revision**, so payroll excludes them. Only Priya is paid. Payroll maths was verified
   exactly for her: ₹72,000 gross → PF ₹1,800, PT ₹200, net ₹70,000.
3. **SMTP and Twilio are not configured.** Codes and invites appear only in the server console. Two-step verification can't be
   switched on until SMTP works.
4. **Shared `users` and `notifications` with the CRM app.** Use separate databases or explicit collection names before both apps
   run in production.
5. **Company identity in documents.** Letter templates use "Bhave Technologies Private Limited" with intern defaults (stipend
   16,000/18,000, "Sowmya G"), and payslips print a fixed GSTIN `36AAGCB7712M1Z5`. Confirm these, or move them into settings.
6. **Business rules to confirm.**
   - Attendance absences never become loss of pay automatically: only approved "Loss of pay" leave or HR-entered days do.
   - Payroll does not calculate TDS, ESI, employer PF or overtime pay; HR enters them.
7. **Not executed on purpose** (they would change real money or data): payroll steps 1–5, marking salaries paid, the bank file,
   restore commit, anonymisation and year-end run. Only their validations and permissions were tested.
8. **Minor.** Seed phone numbers are stored formatted while new ones are digits. The JS bundle is 1.07 MB. Parts of the README
   outside these modules are outdated (it says two-step sign-in was removed and that there is no punch-in API; both exist).
