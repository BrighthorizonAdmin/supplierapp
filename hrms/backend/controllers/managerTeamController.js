/** Manager dashboard, team members and team org chart. Everything is limited to the caller's reporting tree. */
const Employee = require('../models/Employee');
const Attendance = require('../models/Attendance');
const AttendanceCorrection = require('../models/AttendanceCorrection');
const LeaveRequest = require('../models/LeaveRequest');
const WorkLog = require('../models/WorkLog');
const Task = require('../models/Task');
const AuditLog = require('../models/AuditLog');
const T = require('../services/teamScope');
const S = require('../services/employeeService');

const ok = (res, data = {}) => res.json({ success: true, ...data });
const row = (e, myId, names) => ({
  employeeId: e.employeeId, name: e.name, designation: e.designation, department: e.department, office: e.office,
  reportingManager: e.reportingManager ? (names.get(String(e.reportingManager)) || null) : null,
  dateOfJoining: e.dateOfJoining ? e.dateOfJoining.toISOString().slice(0, 10) : null, status: e.status, employmentType: e.employmentType,
  grade: e.grade, shift: e.shift, workEmail: e.workEmail || '', photo: e.photo || '', isActive: e.isActive,
  level: myId && e.reportingManager && e.reportingManager.equals(myId) ? 'Direct' : 'Indirect',
});

/** GET /api/manager/dashboard */
exports.dashboard = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const ids = await T.teamIds(req);
  const today = T.today(), month = today.slice(0, 7), mStart = month + '-01', soon = T.addDays(today, 30);
  // HR-010: people who work here today (not before their joining day), with their office and shift for holidays and weekly offs
  const team = await Employee.find({ _id: { $in: ids }, isActive: true, status: { $ne: 'Exited' }, $or: [{ dateOfJoining: null }, { dateOfJoining: { $lte: new Date(today + 'T23:59:59Z') } }] }, 'employeeId name designation department dateOfJoining status photo office shift').lean();
  const teamIdsActive = team.map(e => e._id);
  const byId = new Map(team.map(e => [String(e._id), e]));

  const TI = require('./managerTimeController'), kinds = await TI.dayKinds(team, today, today);
  const [attToday, leavesToday, openLeaves, openCorr, attMonth, tasks, recent] = await Promise.all([
    Attendance.find({ employee: { $in: teamIdsActive }, date: today }, 'employee status').lean(),
    LeaveRequest.find({ employee: { $in: teamIdsActive }, status: 'Approved', from: { $lte: today }, to: { $gte: today } }, 'employee').lean(),
    LeaveRequest.find({ employee: { $in: ids }, status: { $in: ['Pending', 'Manager approved'] } }, 'employee status').lean(),
    AttendanceCorrection.find({ employee: { $in: ids }, status: { $in: ['Pending', 'Manager approved'] } }, 'employee status').lean(),
    Attendance.aggregate([{ $match: { employee: { $in: teamIdsActive }, date: { $gte: mStart, $lte: today } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Task.find({ assignedTo: { $in: teamIdsActive }, assignedBy: m._id }, 'status due progress').lean(),
    AuditLog.find({ actor: req.user._id, area: { $in: ['Leave', 'Attendance', 'Tasks', 'Performance', 'Timesheets'] } }).sort({ createdAt: -1 }).limit(10).lean(),
  ]);

  const status = new Map(attToday.map(a => [String(a.employee), a.status]));
  const onLeave = new Set([...leavesToday.map(l => String(l.employee)), ...attToday.filter(a => a.status === 'On leave').map(a => String(a.employee))]);
  let present = 0, absent = 0, late = 0, notMarked = 0, holiday = 0, weeklyOff = 0;
  for (const e of team) {
    const k = String(e._id), s = status.get(k);
    if (onLeave.has(k)) continue;
    if (!s) { const kd = kinds.get(k)[today]; if (kd === 'hol') holiday++; else if (kd === 'off') weeklyOff++; else notMarked++; }
    else if (s === 'Absent') absent++;
    else if (['Present', 'Late', 'Half day'].includes(s)) { present++; if (s === 'Late') late++; }
  }
  // what waits for this user's decision: the same rule as "To approve" on the Leave and Attendance screens
  const [lvFlags, coFlags] = await Promise.all([TI.awaitingFlags(req, m, openLeaves), TI.awaitingFlags(req, m, openCorr)]), pendingLeaves = lvFlags.filter(Boolean).length, pendingCorr = coFlags.filter(Boolean).length;
  const monthSummary = Object.fromEntries(attMonth.map(a => [a._id, a.n]));
  const open = tasks.filter(t => !['Done', 'Cancelled'].includes(t.status));
  const taskStats = {
    total: tasks.filter(t => t.status !== 'Cancelled').length, toDo: tasks.filter(t => t.status === 'To do').length,
    inProgress: tasks.filter(t => t.status === 'In progress').length, done: tasks.filter(t => t.status === 'Done').length,
    overdue: open.filter(t => t.due < today).length,
  };
  taskStats.completionPct = taskStats.total ? Math.round((taskStats.done / taskStats.total) * 100) : 0;

  // Work anniversaries from the date of joining (a job field). Birthdays are NOT shown: date of birth is personal data a manager may not see.
  const anniversaries = team.filter(e => e.dateOfJoining).map(e => {
    const d = new Date(e.dateOfJoining), next = new Date(Date.UTC(+today.slice(0, 4), d.getUTCMonth(), d.getUTCDate())).toISOString().slice(0, 10);
    const when = next < today ? new Date(Date.UTC(+today.slice(0, 4) + 1, d.getUTCMonth(), d.getUTCDate())).toISOString().slice(0, 10) : next;
    return { employeeId: e.employeeId, name: e.name, date: when, years: +when.slice(0, 4) - d.getUTCFullYear() };
  }).filter(a => a.date <= soon && a.years > 0).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 10);

  // HR-010: headcount (a manager's own record counts too, as on the Employees page), payroll status and what is coming up
  const D = require('../services/dashboard'), hr = ['ADMIN', 'HR'].includes(req.role);
  const seen = await Employee.find({ _id: { $in: hr ? ids : [...ids, m._id] }, isActive: true, status: { $ne: 'Exited' } }, 'employeeId name department office status dateOfJoining probationMonths probationEnd' + (hr ? ' personal.dob' : '')).lean();
  const [payroll, coming] = await Promise.all([D.payrollStatus(req), D.comingUp(req, seen, today)]);

  ok(res, {
    date: today,
    headcount: D.headcount(seen), payroll, comingUp: coming,
    stats: {
      teamSize: team.length, present, absent, onLeave: onLeave.size, late, notMarked, holiday, weeklyOff, pendingApprovals: pendingLeaves + pendingCorr,
      pendingLeaveApprovals: pendingLeaves, pendingAttendanceCorrections: pendingCorr,
    },
    attendanceSummary: { month, ...monthSummary },
    tasks: taskStats,
    upcomingAnniversaries: anniversaries,
    recentActivity: recent.map(a => ({ when: a.createdAt, area: a.area, action: a.action })),
  });
};

/** GET /api/manager/team?q=&department=&office=&status=&level=direct|indirect&page=&limit= */
exports.list = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const ids = await T.teamIds(req), q = req.query, pg = T.page(q);
  const f = { _id: { $in: ids } };
  if (q.q) { const rx = new RegExp(T.esc(T.clean(q.q, 60)), 'i'); f.$or = [{ name: rx }, { employeeId: rx }, { designation: rx }]; }
  for (const k of ['department', 'office', 'status']) if (q[k]) f[k] = T.clean(q[k], 60);
  if (String(q.level).toLowerCase() === 'direct') f.reportingManager = m._id;
  if (String(q.level).toLowerCase() === 'indirect') f.reportingManager = { $ne: m._id };
  const [total, items] = await Promise.all([Employee.countDocuments(f), Employee.find(f).select(T.TEAM_FIELDS).sort({ name: 1 }).skip(pg.skip).limit(pg.limit).lean()]);
  const names = await T.directory(items.map(e => e.reportingManager).filter(Boolean));
  const nm = new Map([...names].map(([k, v]) => [k, v.name]));
  ok(res, { items: items.map(e => row(e, m._id, nm)), pagination: T.pageMeta(pg, total) });
};

/** GET /api/manager/team/export  (CSV of the same permitted fields) */
exports.exportCsv = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const ids = await T.teamIds(req);
  const items = await Employee.find({ _id: { $in: ids } }).select(T.TEAM_FIELDS).sort({ name: 1 }).lean();
  const nm = new Map([...(await T.directory(items.map(e => e.reportingManager).filter(Boolean)))].map(([k, v]) => [k, v.name]));
  const cols = [['Employee ID', 'employeeId'], ['Name', 'name'], ['Designation', 'designation'], ['Department', 'department'], ['Reporting manager', 'reportingManager'], ['Office', 'office'], ['Date of joining', 'dateOfJoining'], ['Status', 'status'], ['Level', 'level']];
  // A cell starting with = + - @ would run as a formula in Excel, so it is prefixed with an apostrophe
  const cell = v => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const rows = items.map(e => row(e, m._id, nm));
  const csv = [cols.map(c => cell(c[0])).join(','), ...rows.map(r => cols.map(c => cell(r[c[1]])).join(','))].join('\r\n');
  await S.audit(req, 'People', `Exported the team list (${rows.length} people)`);
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="team-members.csv"' }).send(csv);
};

/** GET /api/manager/team/:employeeId  – Overview and Job details only */
exports.getOne = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const e = await T.teamMember(req, res, req.params.employeeId); if (!e) return;
  const names = await T.directory([e.reportingManager].filter(Boolean));
  const nm = new Map([...names].map(([k, v]) => [k, v.name]));
  const directReports = await Employee.countDocuments({ reportingManager: e._id, isActive: true });
  ok(res, { employee: { ...row(e.toObject(), m._id, nm), probationMonths: e.probationMonths, probationEnd: e.probationEnd || '', directReports } });
};

/** GET /api/manager/org-chart – the manager and everyone below them, built from reportingManager links */
exports.orgChart = async (req, res) => {
  const m = await T.me(req, res); if (!m) return;
  const ids = await T.teamIds(req);
  const rows = await Employee.find({ _id: { $in: [m._id, ...ids] }, isActive: true }, 'employeeId name designation department office photo status reportingManager').lean();
  const node = e => ({ employeeId: e.employeeId, name: e.name, designation: e.designation, department: e.department, office: e.office, photo: e.photo || '', status: e.status, reports: [] });
  const map = new Map(rows.map(e => [String(e._id), { e, n: node(e) }]));
  const root = map.get(String(m._id));
  for (const { e, n } of map.values()) {
    const p = e.reportingManager && map.get(String(e.reportingManager));
    if (p && n !== p.n) p.n.reports.push(n);
  }
  let count = 0;
  const walk = (n, level, seen = new Set()) => { if (seen.has(n.employeeId)) { n.reports = []; return; } seen.add(n.employeeId); n.level = level === 0 ? 'Manager' : level === 1 ? 'Direct' : 'Indirect'; n.reports.sort((a, b) => a.name.localeCompare(b.name)); n.reports.forEach(c => { count++; walk(c, level + 1, seen); }); };
  walk(root.n, 0);
  const above = m.reportingManager ? await T.directory([m.reportingManager]) : new Map();
  const up = above.get(String(m.reportingManager));
  ok(res, { reportsTo: up ? T.person(up) : null, manager: root.n, teamSize: count });
};
