# Buvvas HRMS

Node.js + Express + MongoDB backend with a React (Vite) frontend. The React app in `frontend/` is the active
frontend; the earlier single-file HTML page is kept, unused, in `backup/legacy-html-frontend/`.

- **Sign in** with email + password. No extra code step.
- **Forgot password**: a 6-digit code to the registered email (or mobile), then a new password.
- **Roles** come only from MongoDB: `ADMIN`, `HR`, `MANAGER`, `EMPLOYEE`. Each role lands on its own home screen.
- **Tester account** (`tester@buvvas.com`): can switch between all four role views with **View as**. Every switch is checked by the server.
- **Employees module**: records, profile tabs, documents, correction requests, bulk update, CSV import, promotions/transfers, exit and history are stored in MongoDB. See [Employees module](#employees-module).
- **Manager module**: team, attendance and corrections, two-step leave approval, timesheets, tasks, goals and reviews. See `docs/MANAGER_MODULE.md`.
- **React frontend**: how it talks to the API and what is not connected yet. See [React frontend](#react-frontend).

```
HRMS_backend/
├── backend/
│   ├── server.js                       API under /api + serves frontend/dist at http://localhost:5000
│   ├── config/ models/ services/ controllers/ middleware/ routes/ utils/ scripts/ seed/
│   └── storage/employee-files/         uploaded documents (not in git, not served publicly)
├── frontend/                           React 18 + Vite 5 + React Router 6 + Tailwind (its own package.json)
│   ├── src/api/client.js               the one place that calls the backend (cookies, JSON check, 401 handling)
│   ├── src/api/services.js             every endpoint the screens use, grouped by module
│   ├── src/store/                      store.js (state), session.js (sign-in/out), sync.js (loads data from the API)
│   ├── src/pages/ src/components/ src/layouts/ src/utils/ src/data/
│   ├── vite.config.js                  dev server on :5173, proxies /api to :5000
│   ├── .env.example                    frontend-only settings (no secrets)
│   └── dist/                           production build (npm run build; not in git)
├── backup/legacy-html-frontend/        the previous frontend/index.html (no longer served)
├── docs/                               ROLE_PERMISSIONS.md, MANAGER_MODULE.md
├── postman/                            API collections and sample files
└── README.md
```

## Run it

```powershell
# MongoDB (Administrator PowerShell, if it isn't running)
net start MongoDB

# 1. Backend (first time: install and seed)
cd C:\Users\Hithisha\HRMS_backend\backend
npm install
npm run migrate:roles -- --apply    # once: Super Admin→ADMIN, HR Manager→HR, Manager→MANAGER, Employee→EMPLOYEE
npm run seed:admin                  # admin@buvvas.com (only if missing)
npm run seed:users                  # hr@, manager@, employee@buvvas.com (only if missing)
npm run seed:tester                 # tester@buvvas.com with all four roles
npm run seed:employees              # once: the sample employees + links each login to its employee record
npm run dev                         # API on http://localhost:5000

# 2a. Frontend for development (second terminal): http://localhost:5173 with hot reload, /api proxied to :5000
cd C:\Users\Hithisha\HRMS_backend\frontend
npm install
npm run dev

# 2b. Frontend for production: build once; the backend then serves it on http://localhost:5000
cd C:\Users\Hithisha\HRMS_backend\frontend
npm run build
```

In development open **http://localhost:5173**. Once `frontend/dist` exists, **http://localhost:5000** serves the same
app from Express (run `npm run build` again after frontend changes). Without a build, :5000 still serves the API and
answers page requests with a short note on how to build.

| Login | Password | What you get |
|---|---|---|
| **tester@buvvas.com** | **Tester@123** | **Every role:** starts as Admin; **View as** (top bar) switches to HR, Manager or Employee |
| admin@buvvas.com | Admin@123 | Admin only |
| hr@buvvas.com | Hr@12345 | HR only |
| manager@buvvas.com | Manager@123 | Manager only |
| employee@buvvas.com | Employee@123 | Employee only |

> ⚠️ These are test accounts. Remove the tester account (or its extra roles) and change all passwords before production.

The tester's email and password come from `SEED_TESTER_EMAIL` / `SEED_TESTER_PASSWORD` in `.env`. To change them, edit `.env` before running `npm run seed:tester`.

### How the tester's role switching works
- In MongoDB, the tester has `role: "ADMIN"` and `allowedRoles: ["ADMIN","HR","MANAGER","EMPLOYEE"]`.
- **View as** calls `POST /api/auth/switch-role`. The server checks the role against `allowedRoles` and stores it on that session, so it survives a page refresh.
- Normal users have a single role. The switch isn't shown to them, and the API returns 403 if they try.
- Removing `allowedRoles` from the tester in MongoDB takes effect on their next request.

## Forgot password: credentials
Reset codes need an email (SMTP) or SMS (Twilio) provider in `backend/.env`.

**Without a provider:** in development with `OTP_DEV_CONSOLE=true` (already set), the code is printed in the `npm run dev` terminal. It's never shown in the browser or in API responses, and it's off when `NODE_ENV=production`. Without that setting, the API returns 503.

| Email (SMTP) | SMS (Twilio) |
|---|---|
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`. Gmail: `smtp.gmail.com`, `465`, `true`, your address, a 16-character **App Password** | `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM` or `TWILIO_MESSAGING_SERVICE_SID`. Users need a mobile: `npm run user:mobile -- <email> "<mobile>"` |

**Restart `npm run dev` after editing `.env`.**

**Code rules:** 6 digits, valid for 5 minutes and for one use, at most 5 wrong tries, and "Resend" unlocks after 30 seconds. Only a hash of the code is stored.

**Password rule:** at least 8 characters with upper- and lower-case letters, a number and a symbol. It can't be the same as the current password.

## API

| Method | Endpoint | Body | Result |
|---|---|---|---|
| POST | `/api/auth/login` | `email, password, remember?` | 200 `{ token, user: { role, roles } }` and HttpOnly cookie · 400 missing fields · 401 wrong credentials · 403 deactivated |
| POST | `/api/auth/switch-role` | `role` | Tester only: 200 with the new role · 403 for other users or roles not allowed |
| GET | `/api/auth/me` | | Current user with the role active in this session |
| POST | `/api/auth/logout` | | Revokes the session and clears the cookie |
| POST | `/api/auth/password/forgot` | `identifier` (email or mobile) | 200 generic (never reveals whether it's registered) · 503 if no provider |
| POST | `/api/auth/password/resend` | `challengeId` | New code · 429 during cooldown |
| POST | `/api/auth/password/verify` | `challengeId, otp` | 200 `{ resetToken }` · 400 bad format · 401 wrong/expired/used · 429 after 5 wrong tries |
| POST | `/api/auth/password/reset` | `resetToken, password, confirmPassword` | 200 and signed out everywhere |
| GET | `/api/protected/test` | | JWT test endpoint |

**Rate limits** per IP per 15 minutes: 10 failed logins, 10 code requests, 30 code checks, 10 resets.

## Postman
1. **Import** `postman/Buvvas_HRMS_Auth.postman_collection.json`, replacing the old collection.
2. Run the folders in order:
   - **1. Login**
   - **2. Tester account**: log in, then switch to HR, Manager, Employee and Admin; then the 403 checks
   - **3. Protected API and logout**
   - **4. Forgot password**: after 4b, paste the code from the terminal or email into the **otp** variable, then run 4e

## React frontend

### How it talks to the backend

- Every request goes through `frontend/src/api/client.js` to `VITE_API_BASE_URL` (default `/api`), with
  `credentials: 'include'` so the HttpOnly `bv_token` cookie travels with it. The page never reads or stores a token.
- In development Vite proxies `/api` to `http://localhost:5000` (`VITE_PROXY_TARGET`), so the browser sees one origin.
  In production Express serves `frontend/dist` and the API from the same origin. CORS is needed only if the frontend is
  hosted elsewhere: list its origin in `CLIENT_ORIGIN` (backend). Outside production, an empty `CLIENT_ORIGIN` allows
  `http://localhost:5173` and `http://127.0.0.1:5173`.
- An answer that is not JSON (for example an HTML page from a wrong base URL) is treated as an error, never as data.
- Any 401 from a protected call signs the user out with "Your session has ended".
- `server.js` registers every `/api` route first, then the JSON 404 for unknown `/api` paths, then the static build
  and the page fallback. `/assets/*` files are cached for a year (their names change on every build); `index.html` is not cached.

### Sign-in and session

- Login: `POST /api/auth/login`, then `GET /api/auth/me` for the role in use. Page refresh: `GET /api/auth/me` restores the session.
- Logout: `POST /api/auth/logout` revokes the server session; the app clears its data and replaces the history entry,
  so Back does not reopen a protected page. Inactivity sign-out after 30 minutes.
- Forgot password: identifier → 6-digit code (resend with cooldown, expiry timer) → new password, all on the server.
  The reset token is kept in memory only.
- Nothing is stored in localStorage except the light/dark theme choice.
- Two-step verification is built but off. Admin can turn it on under Data & security only after a test code was emailed and
  entered, so it needs working SMTP. There is no Google or mobile-OTP sign-in.

### Roles

The role comes only from `/api/auth/me`. The sidebar and buttons follow `docs/ROLE_PERMISSIONS.md`, but every action
is checked again by the backend (`protect`, `authorize`, team scope). **View as** appears only for accounts that hold
several roles in MongoDB, and each switch is a server call (`POST /api/auth/switch-role`).

### Connected modules

| Screen | Backend |
|---|---|
| Employees, profile, add/edit, promotion/transfer, probation, bulk update, my details, photo | `/api/employees/*` |
| Profile correction requests (raise, approve, reject) | `/api/employees/:id/corrections`, `/api/corrections/*` |
| Documents (list, upload, download, delete, expiry reminder) | `/api/employees/:id/documents`, `/api/documents/*` |
| Company policies (publish, new version, acknowledge, remind, who has read it) | `/api/policies/*` |
| Exit (start, approve/reject/withdraw/complete, checklist, own resignation, full and final settlement) | `/api/employees/:id/exit`, `/api/exits/*` |
| Leave (apply, edit, cancel, documents, manager step, HR final step, HR cancel, balances, policy, delegation, year-end) | `/api/leaves/*`, `/api/manager/leaves/*` |
| Attendance (check in/out, breaks, month view, corrections, HR time edits, overtime, lock date) | `/api/attendance/*`, `/api/manager/attendance/*` |
| Timesheets (log, edit, delete, approve, reject) | `/api/worklogs/*`, `/api/manager/timesheets/*` |
| Tasks (assign, edit, cancel, update own progress) | `/api/manager/tasks/*`, `/api/tasks/*` |
| Performance (own and team goals, self-assessment, manager review, cycles, improvement plans, development actions) | `/api/manager/performance/*`, `/api/performance/*` |
| Dashboard (today's attendance, approvals, anniversaries, sending reminders) | `/api/manager/dashboard`, `/api/notifications/remind` |
| Notifications (the bell) | `/api/notifications/*` |
| Reports (attendance trend, scheduled reports by email) | `/api/reports/*` |
| Audit log (Admin) | `/api/employees/sync` |
| Shifts (shifts, assign one person or a department, weekly/monthly roster, change requests, history) | `/api/shifts/*` |
| Holidays (one list per state, offices and their states, optional holiday leave, email reminders) | `/api/holidays/*`, `/api/offices/*`, `/api/leaves` |
| Reimbursements (claim with bill, manager step, Finance step, pay with salary, reject, withdraw, bill download) | `/api/claims/*` |
| Announcements (publish, edit, pin, delete, audience by department, read tracking, seen-by list) | `/api/announcements/*` |
| Helpdesk (raise, HR and Admin queues, assign, comments, status, service levels, history) | `/api/helpdesk/*` |
| Assets (Admin inventory: add, edit, assign, return, condition, repair, retire, history; own assets; asset requests) | `/api/assets/*` |
| Recruitment (openings, requisitions, candidates, resumes, interviews, feedback, offers, hiring into onboarding) | `/api/recruitment/*` |
| Onboarding (joiners, checklist with owners, progress, creating the employee record and login) | `/api/onboarding/*` |
| Payroll and payslips (monthly runs, five steps, incentives/LOP/TDS, loans, register, journal, bank file, own payslips) | `/api/payroll/*` |
| Data & security (backup, restore, CSV import, access review, two-step verification, retention, anonymisation, exports) | `/api/security/*`, `/api/employees/import/*` |
| Users & access (logins, the four roles, invitations, sessions, permission matrix, session policy) | `/api/access/*` |

Every HRMS screen is connected. Sales CRM and Finance on the start page have no backend in this project.

### Everyday features

- **Check in and out:** the server's time is used, for the signed-in person only. HR and Admin can edit times with a reason (HR not
  their own); the old values stay in `attendance.revisions`.
- **Overtime:** claimed by the employee or recorded by the manager, 0.5 to 6 hours a day. Approved overtime is **not** paid
  automatically: HR adds it to payroll as an adjustment.
- **Attendance lock date:** locks that month and earlier ones. It only moves forward, at most three months ahead.
- **Leave:** sick leave over 2 days needs a document (the number is in the policy). `base` in the policy is leave used before the
  system started; it counts in 2026 only (`START_YEAR` in `backend/config/leavePolicy.js`).
- **Delegation:** the substitute decides the manager's team requests during those dates. It does not open employee records.
- **Year-end:** runs once per year, from December. Earned leave carries forward up to the policy limit, up to 10 more days are
  encashed in January payroll (basic ÷ 26), the rest lapses. Check these rules with your statutory adviser before running it.
- **Settlement:** the estimate is a starting point without PF, PT, TDS, gratuity or notice recovery. HR enters the amount; only Admin
  marks it paid. Without salary information there is no estimate.
- **Reminders:** the server works out who has to act and notifies them in the app, at most once in 4 hours. Nothing is sent by itself.
- **Scheduled reports:** checked every minute while the server runs; emailed as CSV only with `NOTIFY_EMAIL_ENABLED=true` and SMTP.
  Otherwise the schedule shows "Not sent" and why. Reports go only to people with a login; reports with personal or pay details go
  only to HR and Admin.

### Shifts and holidays

- **Shifts** live in `shifts` (S1–S5 were created from the existing list with the timings the app already showed). Who works which
  shift is in `shift_assignments`: the shift on a day is the latest row whose `from` is on or before that day, so history is
  never rewritten. `employees.shift` holds today's shift for the employee form. Employees without a saved shift work the first
  active shift (S1 General) until HR assigns one.
- **Attendance:** when HR applies a correction, the check-in is compared with that day's shift start plus its grace period and
  the day is saved as `Late` or `Present`. There is no punch-in API, so nothing else calculates attendance yet.
- **Holidays** live in `holidays`, one list per state. Each office in `offices` has a state (Hyderabad → Telangana,
  Visakhapatnam → Andhra Pradesh) and its employees follow that list. A national holiday can be added to every list at once.
  Removing a holiday keeps the record (`active: false`).
- **Optional holidays** are taken as `Optional holiday` leave (2 a year): the date must be an optional holiday in the employee's
  own state list. It goes through the normal two-step leave approval.
- **Holiday reminder emails** are sent only when `NOTIFY_EMAIL_ENABLED=true` and SMTP is set. Otherwise the API says that nobody was
  emailed and how many people would have been.
- **Transactions:** shift approvals use a MongoDB transaction when the database supports it (replica set). On a standalone
  MongoDB every step is ordered and safe to repeat. See `docs/MONGODB_REPLICA_SET.md`.

### Reimbursements

- Claims live in `reimbursements`: Manager approval → Finance approval (HR/Admin) → Approved → Paid. Someone without a reporting
  manager goes straight to Finance. HR or Admin approving the first step approves both steps. Nobody can approve their own claim.
- A manager decides claims of people in their reporting tree; others' claims answer 404, as if they did not exist.
- Every claim needs a bill (PDF, JPG or PNG, checked by content, max 5 MB), stored like employee documents and downloaded only
  through `/api/claims/:id/receipt`. The same bill cannot be claimed twice. Limits per category are in `backend/config/claims.js`.
- "Pay with salary" marks the claim Paid with the payroll month (`payment.payrollMonth`). Payroll will add these amounts when
  that module is connected; until then the month is recorded only.
- Withdrawn and rejected claims stay in the database with their history.

### Announcements

- `announcements` holds each announcement with its audience: `All company` or one department. Managers and employees receive only
  those for the whole company or their own department; anything else answers 404 and cannot be marked as read.
- `announcement_reads` has one row per reader. Opening the Announcements page marks what you see as read. "Seen by X of Y" counts
  active employees in the audience who have read it; HR and Admin can open the list of who has and has not.
- Deleting keeps the record (`active: false`). Emailing the audience on publish follows `NOTIFY_EMAIL_ENABLED`, like holidays.

### Helpdesk

- `helpdesk_tickets`: each category belongs to a queue (`backend/config/helpdesk.js`). HR assistance, attendance, leave, payroll
  and workplace concerns go to the **HR team**; IT support and asset requests to the **Admin team**. No ticket is routed to a
  named person any more; a queue's team assigns it to one of its HR or Admin users.
- Who sees a ticket: the person who raised it, the assignee, and the team that handles its queue (Admin: every queue). Managers
  do not see their team's tickets. Anyone else gets 404.
- The person who raised it can comment, reopen a resolved request and close it. The handling team can start work, resolve,
  reassign and reopen a closed one. The resolve-by date is set from the priority (High 1 day, Medium 3, Low 5) and restarts
  when a request is reopened. Tickets are never deleted.

### Assets

- `assets` (one per device; tag and serial number are unique) and `asset_history` (one row per event: added, edited, assigned,
  returned, condition, repaired, retired; rows are never changed).
- Only **Admin** manages the inventory and opens the Assets screen with every asset. **Employees** open it to see what is
  assigned to them and to ask for equipment (a helpdesk request to the Admin team). **HR and managers** have no Assets screen;
  their own equipment shows on My workspace. HR also gets a read-only list of who holds what (tag, type, model; no serials, no
  actions) for exit clearance and the employee profile.
- A returned asset in Needs repair or Damaged condition goes to Under repair. An assigned asset cannot be retired or reassigned
  until its return is recorded.

### Recruitment

- `recruitment_jobs` (openings; a manpower requisition is an opening in "Pending approval" that **only Admin** approves or
  rejects), `candidates` (resume stored like employee documents), `interviews`, `offers`.
- **HR and Admin** run the whole process. **Managers** see openings where they are the hiring manager, the candidates for them
  and candidates they interview; they raise requisitions and give feedback on their own interviews. They never receive offer
  CTC. **Employees** have no access (403).
- Interviewers are people whose login is a manager, HR or Admin. Feedback is given once per round.
- **Hiring:** "Offer accepted" marks the candidate Hired, takes one opening off (Filled at zero) and creates the onboarding record
  (`onboarding`, one per candidate, unique index). Repeating it is refused, so no second onboarding or employee is created.

### Onboarding

- `onboarding`: one record per joiner (from an accepted offer, or added by HR) with an 8-item checklist. Each item has an owner;
  **HR and Admin** can tick any item, the joiner's **reporting manager** only the items owned by "Manager". Managers see their
  own joiners without CTC or contact details. Employees have no access.
- **Create employee record** (checklist at 100%) runs the same code as `POST /api/employees`: the same checks (required
  fields, designation list, duplicate name, email and mobile) and the next `BV-` ID. The onboarding record is claimed first and
  linked afterwards, so a repeat or a second click cannot create a second employee. If the checks fail, nothing is created and
  the reason is shown.
- **Login (optional):** a user with role EMPLOYEE and the joiner's work email, with a random password nobody sees. The person
  sets their own password with "Forgot password" (the existing code flow). An invite email is sent only when
  `NOTIFY_EMAIL_ENABLED=true` and SMTP is set; otherwise the answer says so.

### Payroll

- `payroll_runs` (one per month, five steps), `payroll_entries` (each employee's figures, frozen at HR review: this is the payslip),
  `loans`, `payroll_settings` (one document). Pay is calculated only on the server (`backend/services/payrollCalc.js`).
- **Who is paid:** active employees with a salary revision (monthly gross) or an annual CTC (gross = CTC ÷ 12). Anyone without
  salary information is **left out and listed**; no ₹0 payslip is made. Today most employees have no CTC, so HR must add it first.
- **Calculated** (rules in `payroll_settings`, Admin changes them): basic / HRA / conveyance / special allowance (company
  structure), loss of pay (approved Loss of pay leave, days before joining or after leaving, HR-entered days; gross ÷ days in the
  month), PF employee share (12% of earned basic, basic capped at ₹15,000), professional tax (Telangana and Andhra Pradesh slabs),
  loan EMIs up to the balance, reimbursements paid with that month's salary (non-taxable line).
- **Needs statutory verification** (flagged on every run until Admin marks PF and PT verified): PF rate/ceiling/applicability,
  PT slabs. **Not calculated:** TDS (HR enters it per employee per month), ESI, employer PF and pension, overtime, statutory bonus,
  gratuity.
- **Steps:** 1 Lock attendance (corrections for that month are then refused) → 2 Confirm incentives → 3 Complete HR review
  (figures frozen; later salary changes do not alter them) → 4 Approve as Finance (**Admin**) → 5 Mark salaries paid
  (**Admin**; payslips released to employees). Each step must be requested from the current step, so a step is never done twice.
- **Access:** HR and Admin run payroll; the bank file (full account numbers) is **Admin only** after Finance approval and is
  audit-logged. Everyone sees only their own payslips, and only once salaries are paid. Payslips show bank, PAN and UAN masked.

### Data & security

- **Admin** only, except the employee CSV import and the overtime threshold, which HR also has.
- **Backup** (`GET /api/security/backup`): every HR collection as JSON with a checksum. Encrypted employee fields stay
  encrypted; users, password hashes, sessions, sign-in codes and the audit log are never included. Each download is audit-logged.
- **Restore**: upload → the server checks format, version, collections and checksum and shows what would change → type
  `RESTORE` → the current data is first saved to `backend/storage/backups/` (not served, not in git), then replaced. Users,
  sessions and audit records are never touched. A pending restore expires after 30 minutes.
- **CSV import** uses the existing `/api/employees/import/preview` and `/commit`: every row is checked with the same rules as Add employee.
- **Access review** (`access_reviews`): Admin confirms each login's role every 90 days; deactivating a login signs it out everywhere.
- **Two-step verification**: a 6-digit email code after the password, using the existing code service. It can be turned on only
  after a test code reached the Admin by real email (SMTP) and was entered within 15 minutes. If email stops working, set
  `SECURITY_MFA_OFF=true` in `backend/.env` and restart: sign-in then skips the code (emergency switch, server access needed).
- **Retention and anonymisation**: people who left more than the retention period ago (default 7 years) can be anonymised after
  typing `ANONYMISE`; contact, personal, bank and statutory details are removed, name, ID and history stay, and a copy of the
  record is kept in `backend/storage/backups/` first.
- `backend/nodemon.json` makes `npm run dev` ignore `storage/`, so uploads and backups do not restart the server.

### Users & access

- **Admin only.** Roles are only ADMIN, HR, MANAGER, EMPLOYEE (`backend/config/permissions.js` holds the approved policy).
  Only Admin assigns roles, nobody can change their own, and the last active Admin cannot be demoted or deactivated.
  A role change or deactivation ends that person's sessions at once.
- **Invite**: a login with a random password nobody sees; the person sets their own with "Forgot password". "Remove" deletes
  only an invitation that was never used; anyone who has signed in is deactivated instead.
- **Permission matrix**: Admin can switch a role's access to a module **off** (and back on to the policy); it can never widen
  access, and Admin's column is fixed. A switched-off module is refused by the server (403) and hidden in the page.
- **Sessions**: every valid session with device, address and last activity; sign out one, or all others. The server signs a
  session out after the inactivity time set here (15, 30, 60 or 120 minutes).

### Testing the API (Postman)

`postman/` has one collection per module (`Buvvas_HRMS_<Module>.postman_collection.json`). Each signs in as all four roles: fill
the `*Password` collection variables with the test logins from `backend/.env`. The collections for the modules added after the
Manager module are generated by `node postman/tools/build-collections.mjs`. Files they upload (bills, resumes, the import CSV)
are taken from the run's working folder; examples are in `postman/samples/bills/`. Test records are named "QA …" or "UI …".
Users & access ends by signing out every other session, including your own browser.
Run **Everyday** only on a copy of the database: its last folder closes the leave year and sets the lock date, which cannot be undone.

## MongoDB Compass (`buvvas_hrms`)
- **users:** `role`; the tester also has `allowedRoles` with 4 values; `password` starts with `$2a$12$`.
- **sessions:** one per sign-in. `activeRole` shows the tester's chosen role, and `revokedAt` is filled after logout or password reset.
- **otp_challenges:** only for Forgot password: `codeHash` (never the code), `expiresAt`, `attempts`. Records are removed automatically.

## Removed
Two-step verification at login, Google sign-in and Mobile OTP sign-in. The buttons, popups, endpoints, the `google-auth-library` package and the `GOOGLE_*` settings are all gone.

---

## Employees module

The Employees screens look and work as before, but the data now comes from MongoDB:

1. After sign-in the page calls `GET /api/employees/sync`. It receives only what this user may see and fills the same in-memory lists the screens already use.
2. Every form and button (Add/Edit employee, profile tabs, documents, correction requests, bulk update, CSV import, promotion/transfer, probation, exit, HR notes) still runs the page's own checks first.
3. It then calls the API. The server checks the role, the person's access and every field again, then saves to MongoDB.
4. If the server refuses, the page undoes its change and shows the reason on the field.
5. Employee records are **not** stored in the browser (localStorage) any more.

### Set up (once)
```powershell
cd C:\Users\Hithisha\HRMS_backend\backend
npm install                       # adds multer (file uploads)
npm run seed:employees            # 15 sample employees; links admin/hr/manager/employee@buvvas.com to their records
npm run dev
```
`FIELD_ENCRYPTION_KEY` was added to `backend/.env`.
- **Back it up.** Without it, stored PAN, account and Aadhaar numbers cannot be read.
- **Never change it** once data exists.

| Login | Employee record | Sees in full |
|---|---|---|
| admin@buvvas.com | BV-1001 Meera Iyer | everyone + audit log |
| hr@buvvas.com | BV-1013 Lavanya Kumar | everyone |
| manager@buvvas.com | BV-1008 Sanjay Rao | himself + his reporting line |
| employee@buvvas.com | BV-1021 Priya Sharma | only herself |
| tester@buvvas.com | the same person as the role chosen in **View as** | depends on the role |

To link another login to an employee record, run `npm run employee:link -- <login email> <employee ID>`.

A new employee whose work email matches an existing login is linked to that login automatically.

### Roles (enforced by the server)
| | ADMIN | HR | MANAGER | EMPLOYEE |
|---|---|---|---|---|
| List / open records | all | all | self + team | self |
| Bank, PAN, Aadhaar, UAN, CTC | ✓ | ✓ | ✗ | own only |
| HR notes | ✓ | ✓ | ✗ | ✗ |
| Create, edit, bulk update, CSV import, promotion/transfer, salary, exit | ✓ | ✓ (not an Admin's exit/deactivation) | ✗ | ✗ |
| Probation review | ✓ | ✓ | own team | ✗ |
| Documents | all | all | team, non-restricted, view only | own: view, upload, replace |
| Correction requests | approve/reject | approve/reject (not their own) | ✗ | create for self |
| Own contact details and photo | ✓ | ✓ | ✓ | ✓ |
| Audit log | ✓ | ✗ | ✗ | ✗ |

**Directory for everyone.** Every signed-in user receives a small directory of all employees: name, designation, department, manager, office, status, work email and joining date. The org chart, leave and attendance screens need it. Nothing private is in it.

**IDs in requests.** Changing an ID in a request doesn't give access. Each record is checked against the signed-in user's scope.

### MongoDB collections
| Collection | What | Links |
|---|---|---|
| `employees` | the record: Basic, Personal, Job, Bank & Statutory, Family & Emergency, Education & Experience, HR notes, leave quota, salary structure | `user` → users, `reportingManager` → employees |
| `employment_history` | Joined, Record update, Promotion, Transfer, Reporting change, Salary revision, Bulk update, Profile correction, Probation, Exit, with who and when | `employee` |
| `employee_documents` | category, title, restricted, expiry, current file + earlier versions (stored file name, size, SHA-256) | `employee` |
| `correction_requests` | field, old → new value (encrypted), reason, proof file, status, decision | `employee` |
| `employee_exits` | type, resignation date, last working day, reason, rehire, checklist, status | `employee` |
| `salary_revisions` | monthly gross from an effective month (payroll applies it from then; past payroll is never edited) | `employee` |
| `audit_logs` | who, role, what, which record, which fields (never the values) | |
| `import_batches` | a checked CSV waiting for "Import"; single use, deleted after 1 hour | |
| `hr_masters` | departments, designations, offices, shifts the data is checked against (kept in step with the Offices screen) | |
| `counters` | next BV-, D, PC, EX numbers | |

**Employee schema (main fields):**
- `employeeId` (unique, BV-1001), `user`, `name`, `designation`, `department`, `reportingManager`, `office`, `dateOfJoining`
- `workEmail` (unique), `phone` (unique), `status` (Active, Probation, On leave, Exited)
- `employmentType`, `grade`, `shift`, `probationMonths`, `probationEnd`, `noticeDays`, `ctc`
- `personal {dob, gender, bloodGroup, maritalStatus, aadhaar*, pan*, personalEmail, altMobile, currentAddress, permanentAddress}`
- `bank {bankName, accountHolder, accountNumber*, ifsc, pfNumber*, uan*, esiNumber*, healthInsuranceNumber*}`
- `family[]`, `emergencyContacts[]`, `education[]`, `experience[]`, `hrNotes[]` (hidden unless asked for)
- `leaveOverrides`, `salaryStructure`
- `isActive`, `deactivatedAt`, `deactivationReason`, `exitedAt`, `createdBy`, `updatedBy`, timestamps

`*` = stored encrypted (AES-256-GCM). PAN and Aadhaar also have a keyed hash, so duplicates are refused. The API uses the page's field names (`des`, `dep`, `mgr`, `loc`, `st`, `bank`, `pfNo` and so on); the mapping is in `backend/services/employeeFields.js`.

In Compass, open `buvvas_hrms` → `employees`: `personal.pan` and `bank.accountNumber` start with `enc:v1:`. There is no password field.

### API (all need a token; HR = ADMIN or HR)
| Method | Endpoint | Who | What |
|---|---|---|---|
| GET | `/api/employees?q=&dep=&loc=&st=&type=&sort=name\|doj\|dep\|id&page=&limit=` | all (scoped) | search, filter, sort, pages |
| GET | `/api/employees/sync` | all | everything the screens need, scoped |
| GET | `/api/employees/me` · `/api/employees/:id` | all (scoped) | profile |
| POST | `/api/employees` | HR | create (409 for duplicate email, mobile, PAN, Aadhaar; 400 for invalid fields) |
| PUT | `/api/employees/:id` | HR | edit any tab |
| PATCH | `/api/employees/:id/self` | the person | mobile, personal email, address, emergency contact |
| PUT | `/api/employees/:id/photo` | the person, HR | profile photo |
| POST | `/api/employees/:id/deactivate` · `/reactivate` | HR | soft deactivation (login disabled; record kept) |
| GET | `/api/employees/:id/history` | scoped | employment history |
| POST/DELETE | `/api/employees/:id/notes[/:noteId]` | HR | private HR notes |
| POST | `/api/employees/:id/changes` | HR | promotion, transfer, reporting change, salary revision, employment type |
| POST | `/api/employees/:id/salary-revisions` · PUT `/salary-structure` · PUT `/leave-policy` | HR | payroll and leave settings for one person |
| POST | `/api/employees/:id/probation` | HR, their manager | confirm, extend, do not confirm |
| GET/POST | `/api/employees/:id/documents` | scoped / HR + the person | list / upload (form-data: `file`, `cat`, `title`, `expiry`) |
| PUT | `/api/documents/:docId/file` | HR, the person | replace (old file kept as a version) |
| GET | `/api/documents/:docId/download` · `/versions/:v/download` | scoped | download |
| DELETE | `/api/documents/:docId` | HR | hide (file and history kept) |
| POST | `/api/employees/:id/corrections` | the person | form-data: `field` (bank, ifsc, pan, uan, dob), `val`, `reason`, `proof` (required for bank and PAN) |
| GET | `/api/corrections` · `/api/corrections/:id/proof` | HR all, others their own | list / proof file |
| POST | `/api/corrections/:id/approve` · `/reject` | HR | the record changes only on approval |
| POST | `/api/employees/bulk` | HR | `{ field: loc\|dep\|mgr\|shift\|type\|grade, value, effective, ids }` → result per person |
| POST | `/api/employees/import/preview` | HR | form-data `file` (.csv up to 1 MB) → row-by-row problems; nothing saved |
| POST | `/api/employees/import/:importId/commit` | HR | saves the valid rows; second commit → 409 |
| POST | `/api/employees/:id/exit` | HR | exit form; a last day already past exits now |
| PATCH | `/api/exits/:id/checklist/:i` · POST `/api/exits/:id/approve\|reject\|withdraw\|complete` | HR | complete = status Exited, login disabled, signed out everywhere |
| GET/PUT | `/api/employees/meta` | all / HR | department, designation, office, shift lists |
| GET | `/api/audit-logs?target=&area=&limit=` | ADMIN | audit log |

**Checks:**
- Uploads: PDF, JPG or PNG only, checked by the file's content (a renamed .exe is refused), up to 5 MB.
- Input: keys starting with `$` or containing `.` are removed, and angle brackets are stripped from text. Unknown fields are ignored.
- Rate limit: 600 changes per 15 minutes per IP.

### Postman
1. Import `postman/Buvvas_HRMS_Employees.postman_collection.json`.
2. Run the folders in order, starting with **0. Sign in**.
3. For requests with files (3a, 3c, 3g, 4a, 5c), select the files from `postman/samples` in **Body → form-data** if Postman shows them as missing.
4. Request **2a** has cookies switched off, so it really sends no token.

Tested with Newman: 52 requests and 64 assertions, all passing, twice in a row.

### Environment variables (Employees)
| Variable | |
|---|---|
| `FIELD_ENCRYPTION_KEY` | **required**, 64 hex characters. Already generated in `.env` |
| `DOCUMENT_STORAGE_DIR` | optional; default `backend/storage/employee-files` |
| `DOCUMENT_MAX_MB` | optional; default 5 |
| `RATE_LIMIT_EMPLOYEE_WRITES` | optional; default 600 per 15 minutes |

### Good to know
- **Names must be unique among active employees**, because the page links people by name everywhere (leave, attendance, payroll).
- **Other screens** (leave, attendance, payroll runs, assets, recruitment) still keep their own data in the browser. Only their links to employee records go through MongoDB: shift assignment, salary revision and structure, leave quota, and hiring a candidate.
- **"Reset demo data"** (Settings) resets the browser's sample data only. Employees are reloaded from MongoDB.
- **Documents and photos** are stored on this computer's disk. For production, back up `storage/` (or point `DOCUMENT_STORAGE_DIR` at backed-up storage).
- **Before production:** remove the sample employees and test logins, and serve over HTTPS.
