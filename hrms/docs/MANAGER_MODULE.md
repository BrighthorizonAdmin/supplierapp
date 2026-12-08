
# Manager module (backend)

All rules are enforced on the server. The role comes from the signed-in MongoDB user (`req.role`), the "team" is computed from `Employee.reportingManager` on every request (direct and indirect), and an employee ID in a URL or body is never trusted: it is looked up and checked against the team (`services/teamScope.js`). Outside the team → **403**.

## Models

New (nothing existed to reuse): `Attendance`, `AttendanceCorrection`, `LeaveRequest`, `WorkLog`, `Task`, `Goal`, `PerformanceReview`.
Reused: `Employee` (reporting tree, job fields), `User`, `Session`, `AuditLog` (every approval, rejection, task and performance change), `Counter` (LV101, AC101, T101, G101, R101).
Records are never deleted (leave and corrections change status, goals are marked Removed, cancelled tasks stay). Only an employee's own timesheet entry can be deleted.

## Endpoints (`/api/manager/*`: MANAGER, ADMIN, HR; EMPLOYEE gets 403)

| Area        | Endpoints                                                                                                                                                                                                                                      |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard   | `GET /dashboard`                                                                                                                                                                                                                             |
| Team        | `GET /team` (q, department, office, status, level=direct\|indirect, page, limit) · `GET /team/export` (CSV) · `GET /team/:employeeId` · `GET /org-chart`                                                                            |
| Attendance  | `GET /attendance?date=` · `GET /attendance/summary?month=` · `GET /attendance/records?employeeId&from&to` · `GET /attendance/corrections` · `POST /attendance/corrections/:id/approve\|reject` · `POST /attendance/regularise` |
| Leave       | `GET /leaves` · `GET /leaves/on-leave` · `GET /leaves/:id` (with balance) · `POST /leaves/:id/approve\|reject`                                                                                                                       |
| Timesheets  | `GET /timesheets?employeeId&from&to&project&status` · `POST /timesheets/:id/approve\|reject`                                                                                                                                               |
| Tasks       | `GET/POST /tasks` · `GET/PATCH /tasks/:taskId` · `POST /tasks/:taskId/cancel`                                                                                                                                                          |
| Performance | `GET/POST /performance/goals` · `PATCH/DELETE /performance/goals/:goalId` · `GET /performance/reviews` · `PUT /performance/reviews` · `GET /performance/history/:employeeId`                                                     |

Employee self-service (needed so managers have something to act on) and the HR final steps:
`POST /api/leaves` · `GET /api/leaves/mine` · `POST /api/leaves/:id/cancel` · `GET /api/leaves` (HR) · `POST /api/leaves/:id/hr-approve|hr-reject` (HR/Admin)
`GET /api/attendance/mine` · `POST /api/attendance/corrections` · `GET /api/attendance/corrections/mine` · `POST /api/attendance/corrections/:id/apply|reject` (HR/Admin)
`GET/POST/PUT/DELETE /api/worklogs` · `GET /api/tasks/mine` · `PATCH /api/tasks/:id/status` · `GET /api/performance/mine` · `PUT /api/performance/self-review`

## Decisions to review

1. **Attendance corrections are two-step**, like leave: manager approval sets `Manager approved`; HR/Admin applies it (`/apply`) and only then is the attendance row written (old values kept in `revisions`). This keeps "managers never modify attendance". If you want the manager's approval to apply immediately, that is one change in `decideCorrection`.
2. **Leave is two-step** exactly as specified: manager → `Manager approved`, HR → `Approved`. Someone with no reporting manager goes straight to HR.
3. **Birthdays are not on the dashboard.** Date of birth is personal data a manager may not see. Work anniversaries use the date of joining (a job field).
4. **Recent activity** on the dashboard is the manager's own logged actions, not other people's.
5. A rejection always needs a comment (3+ characters). Approvals take an optional comment.
6. Leave days are counted as calendar days inclusive (same as the page's `lvDays`). Public holidays are not deducted because there is no holiday model yet.
7. Timesheet approval by the manager is available (`Submitted → Approved/Rejected`); the existing UI has no approve button yet.

## Known gaps

- The existing Employees API (`accessLevel 'team'`) returns contact and emergency details to a manager. `ROLE_PERMISSIONS.md` says managers get Overview + Job only. The new `/api/manager/team/:id` follows the document; the old endpoint is untouched. Postman 9c checks this.
- Shifts, holidays, overtime claims and attendance punching/biometric import have no backend yet.
