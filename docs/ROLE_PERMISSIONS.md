# Buvvas HRMS: Role-Permission Mapping (PROPOSAL, for review)

Built from the **actual existing app** (`index (3) 1 4 1.html`). Every screen was rendered as each of the four demo roles in a headless browser, recording its cards, table columns, row counts and action buttons. "Today" in this document is what the app does now. Nothing has been implemented yet.

**Legend:** **Full** = view, create, edit, delete and approve · **All** = every employee · **Team** = the user's reporting tree (direct and indirect reports) · **Own** = the user's own records only · **—** = hidden, and the route and API return 403.

**Role values (new enum):** `ADMIN`, `HR`, `MANAGER`, `EMPLOYEE`. The current backend values migrate as follows: `Super Admin` → `ADMIN`, `HR Manager` → `HR`, `Manager` → `MANAGER`, `Employee` → `EMPLOYEE`.

**Self-service applies to everyone:** HR users and managers are employees too, so every role keeps its own self-service screens (My workspace, My attendance, Leave apply, My payslips and so on).

---

## 1. Login redirect (dashboard per role)

The app has **one** HR dashboard plus a personal "My workspace" page. No separate per-role dashboards exist, so no new ones will be created.

| Role | Lands on | What it shows |
|---|---|---|
| ADMIN | `#hr-dashboard` | Everything (company-wide stats, payroll card, approvals). The workspace switcher keeps CRM and Finance available |
| HR | `#hr-dashboard` | Company-wide HR stats and approvals |
| MANAGER | `#hr-dashboard` | **Team-only.** Today a manager sees company headcount and the **November payroll ₹24,02,350** card, which is a leak. Proposed: hide the payroll card and scope the stats to the team |
| EMPLOYEE | `#hr-me` (My workspace) | Own attendance, leave balance, payslips, assets, goals and announcements. Today Employee already cannot open `hr-dashboard` |

---

## 2. Screen access (navigation tabs)

### Overview
| Screen | ADMIN | HR | MANAGER | EMPLOYEE | Today |
|---|---|---|---|---|---|
| Dashboard | Full | Full | Team view, approve team leave (no Add employee) | — | Same, except manager sees company payroll |
| My workspace | Own | Own | Own | Own | Same |

### People
| Screen | ADMIN | HR | MANAGER | EMPLOYEE | Today |
|---|---|---|---|---|---|
| Employees | Full (add, edit, bulk update, exit, approve profile corrections, export) | Full | **Team view only** (5 rows for Sanjay Rao), export team | — | Same |
| Employee profile | All tabs, Promote/transfer, Edit, Exit form, Custom leave policy, **Notes** | Same as ADMIN | Team members: **Overview + Job tabs only** | Own: all tabs except Notes; *Edit my details* (contact, emergency, photo); *Request a correction* | Manager can see team members' Personal and Bank tabs → **restrict** |
| Org chart | View + Add employee | View + Add employee | View (names, designations) | View | Same |
| Documents | All docs, upload, delete, policy acknowledgements, expiring docs | Same | Own + company policies; *Request a document* | Own + company policies; *Request a document* | Same |
| Onboarding | Full | Full | View team joiners (no Add joiner) | — | Same |
| Performance | All goals and reviews | All | Team: add/remove goals, reviews | Own goals, self-review | Same |
| Exit | Start exit, settlement, experience/relieving letters | Same | Own resignation; view team exits | Own resignation | Same |

### Time
| Screen | ADMIN | HR | MANAGER | EMPLOYEE | Today |
|---|---|---|---|---|---|
| My attendance | Own (punch, correction, OT claim) | Own | Own | Own | Same |
| Attendance | All: grid, check-in log, monthly summary, **Edit login/logout, Enter times**, approve corrections, payroll cut-off | Same | **Team**: view, approve team corrections, ask to regularise (no direct edit) | — | Same |
| Timesheets | Own + Time record report (all) | Same | Own + report (team) | Own (add, edit, delete) | Same |
| Leave | All requests, approve/reject, bulk approve, delegation, **liability & year-end processing** | Same | **Team** approve/reject, delegation, own requests | Own: apply, edit, cancel | Same |
| Leave settings | Full | Full | — | — | Same |
| Shifts | Create/edit shifts, assign to team, roster (all) | Same | Team roster view, request change | Own roster, request change | Same |
| Holidays | Add/edit/remove holidays and state lists | Same | View, apply optional holiday | Same as Manager | Same |

### Pay
| Screen | ADMIN | HR | MANAGER | EMPLOYEE | Today |
|---|---|---|---|---|---|
| Payroll | Full, incl. **Finalise** and **Bank file** | Prepare: incentives/bonus/LOP, Complete HR review, payslips, loans, hold salary. **Proposed: Finalise and Bank file ADMIN-only** | — | — | HR can finalise today |
| Salary structure | Full (edit structure, hikes) | Full | — | — | Same |
| My payslips | Own (+ any employee's from Payroll) | Same | Own | Own | Same |
| Income tax | Everyone: verify proofs, Form 16 | Same | Own declaration | Own declaration | Same |
| Full & final | Full, incl. Mark as paid | Prepare settlement, statement PDF | — | — | Same |
| Reimbursements | All claims, approve | All claims, approve | Own + **approve team claims** | Own: new claim, withdraw | Same |
| Payroll settings | Full (company PAN/TAN, statutory rates, PT slabs) | Full | — | — | Same |

### Hiring
| Screen | ADMIN | HR | MANAGER | EMPLOYEE | Today |
|---|---|---|---|---|---|
| Job requests | All, **approve/reject** | View all, raise | Raise, view own | — | Same |
| Job posts | Full, publish/close | Full | — | — | Same |
| Candidates | All | All | Candidates for own openings | — | Same |
| Pipeline (openings, requisitions) | Full, approve requisitions | Full except approve | Own openings, raise requisition | — | Same |
| Interviews | All, schedule, cancel | Same | Own interviews: feedback | — | Same |
| Offers (CTC) | Full | Full | — | — | Same |

### Company
| Screen | ADMIN | HR | MANAGER | EMPLOYEE | Today |
|---|---|---|---|---|---|
| Announcements | Create, pin, delete, "seen by" | Same | View (targeted to them) | View (targeted to them) | Same |
| Handbook & policies | Add, new version, visibility, remind to sign | Same | View, download, sign | Same | Same |
| Tasks | All tasks, assign, edit, delete | Same | Assign to team, own tasks | Own tasks | Same |
| Assets | Add, check in/out, edit, history | Same | Own assets, request asset | Same | Same |
| Helpdesk | All tickets, assign, resolve, SLA | Same | Own requests | Own requests | Same |

### Reports & settings
| Screen | ADMIN | HR | MANAGER | EMPLOYEE | Today |
|---|---|---|---|---|---|
| HR reports | Full, export, schedules | Full | — (team reports via Attendance › Monthly summary, Leave › Who is away, Timesheets › report) | — | Same |
| **Access settings** (users, roles, sessions, screen access, devices/login slots) | **Full: only role that can assign roles** | **— (proposed)** | — | — | **HR can open it today** (code comment "review item 5"). The spec makes role management Admin-only |
| Offices | Full | Full | — | — | Same |
| Data & security | Backup/restore, sign-in settings, retention, access review | **Import employees (CSV) only** | — | — | HR sees backup and settings today |
| Audit log | View, export | View (read-only) | — | — | Same |

### Other workspaces (outside HRMS)
| Area | ADMIN | HR | MANAGER | EMPLOYEE | Today |
|---|---|---|---|---|---|
| Workspace picker (`#select`) | Yes | — | — | — | Everyone |
| Sales CRM (8 screens) | Full | **Decision needed** | **Decision needed** | **Decision needed** | **Open to all four roles** |
| Finance (6 screens incl. P&L, GST) | Full | **Decision needed** | **Decision needed** | **Decision needed** | **Open to all four roles** |

### Controls removed for real users
- **"View as" role switcher** (top bar): removed for everyone. It lets any user change their role in the browser.
- Per-employee "Screen access" overrides (Access settings): kept as an extra *narrowing* filter that is ADMIN-managed and can never widen a role.

---

## 3. Sensitive field groups

| Field group | Fields | ADMIN | HR | MANAGER | EMPLOYEE |
|---|---|---|---|---|---|
| Directory | Name, ID, designation, department, reports-to, location, photo | All | All | All | All (org chart) |
| Job | DOJ, status, probation, shift, grade | All | All | Team | Own |
| Personal | Address, personal email, phone, family, emergency contact, education | All | All | — | Own |
| Bank & statutory | Bank account, IFSC, PAN, UAN, Aadhaar | All | All | — | Own (masked) |
| Compensation | CTC, salary structure, payroll figures, loans, tax | All | All | — | Own |
| HR notes, restricted documents | Profile notes, restricted docs | All | All | — | — |

---

## 4. How enforcement will work

- **Config, not code:** `backend/config/permissions.js` holds `{ screen: { ADMIN: 'full', HR: 'full', MANAGER: 'team', EMPLOYEE: null } }` plus action keys such as `leave.approve` and `payroll.finalise`. `GET /api/auth/me` returns the user's resolved permissions, and the page builds its navigation from that list instead of the hard-coded `HR_ACCESS`.
- **Backend:** `authorize('payroll.finalise')` returns 403. A scope helper limits queries to `all | team | own` using `employeeId` and the reporting tree. The role is always read from MongoDB, never from the request body.
- **Limit:** see Decision 1.
