// Loads the signed-in user's data from the backend into the store, in the shapes the screens use.
// What each role receives is decided by the server (scope = own / team / all); the page only shows it.
import { reportsApi, assetsApi, onboardingApi, claimsApi, employeesApi, leavesApi, attendanceApi, managerApi, performanceApi, tasksApi, worklogsApi, shiftsApi, holidaysApi, officesApi, announcementsApi, helpdeskApi, recruitmentApi, payrollApi, notificationsApi, policiesApi } from '../api/services.js';
import { errorText } from '../api/client.js';
import { store, setData, setSelf, setLoading, getRole } from './store.js';
import { TODAY } from '../data/constants.js';
import { addDays } from '../utils/format.js';
import { toast } from '../utils/ui.js';

const lead = () => getRole() !== 'employee';       // manager, HR, admin: may call /api/manager/*
const me = () => (store.self && store.self.name) || (store.auth.user && store.auth.user.name) || '';
const monthEnd = ym => addDays(addDays(ym + '-28', 4).slice(0, 7) + '-01', -1);
const byId = list => { const m = new Map(); list.forEach(x => m.set(x.id, { ...(m.get(x.id) || {}), ...x })); return [...m.values()]; };
// 403 "not linked to an employee record" and similar: show nothing for that part instead of failing the whole page
const soft = p => p.catch(err => { if (err.status === 403 || err.status === 404) return null; throw err; });

/* ───────────── employees, history, exits, profile corrections, documents, salary revisions ───────────── */
export async function loadCore() {
  const d = await employeesApi.sync();
  setSelf(d.self);
  const masters = d.masters || null;
  setData({
    emp: d.employees || [], history: d.history || [], exits: d.exits || [], corrReqs: d.corrReqs || [],
    docs: d.docs || [], salRev: d.salRev || [], masters,
  });
}

/* ───────────── leave ───────────── */
export const mapLeave = (l, fallbackName) => {
  const s = l.status;
  return {
    id: l.id, name: l.name || fallbackName, empId: l.employeeId, type: l.type, from: l.from, to: l.to, days: l.days, halfDay: !!l.halfDay,
    reason: l.reason, srv: s, attachment: !!l.attachment, cancelReason: l.cancelReason || '', awaitingMe: !!l.awaitingMe,
    // the screens know Pending / Approved / Rejected / Cancelled; "Manager approved" is a pending request waiting for HR
    status: s === 'Manager approved' ? 'Pending' : s,
    mgrOk: s === 'Manager approved' || l.managerStatus === 'Approved' ? 'Manager' : undefined,
    rejReason: s === 'Rejected' ? (l.hrComment || l.managerComment || undefined) : undefined,
  };
};
export async function loadLeaves() {
  const [mine, team, policy, dg] = await Promise.all([soft(leavesApi.mine()), lead() ? soft(managerApi.leaves()) : null, soft(leavesApi.policy()), soft(leavesApi.delegations())]);
  // the leave policy and approval delegations come from the server
  if (policy) setData({ leavePolicy: policy.items.map(p => ({ t: p.type, days: p.days, base: p.base, carry: p.carry, docAfter: p.docAfter })), leaveCarried: policy.carried || {} });
  if (dg) setData({ delegations: dg.items.map(d => ({ id: d.id, from: d.from, fromId: d.fromId, to: d.to, toId: d.toId, start: d.start, end: d.end, note: d.note })), delegateTo: dg.approvers || [] });
  const rows = [...(team ? team.items.map(l => mapLeave(l)) : []), ...(mine ? mine.items.map(l => mapLeave(l, me())) : [])];
  setData({ leaves: byId(rows).sort((a, b) => b.from.localeCompare(a.from)), myBalance: mine ? mine.balance : null });
}

/* ───────────── attendance and attendance corrections ───────────── */
const mapAtt = (a, fallbackName) => ({ name: a.name || fallbackName, empId: a.employeeId, date: a.date, in: a.checkIn || '', out: a.checkOut || '', brk: a.breakMinutes || 0, status: a.status, worked: a.workedMinutes || 0 });
export async function loadAttendance(month = store.db.attMonth) {
  const from = month + '-01', to = monthEnd(month);
  const [mine, team, settings, today, otMine, otTeam] = await Promise.all([soft(attendanceApi.mine(month)), lead() ? soft(managerApi.attendanceRecords(from, to)) : null,
    soft(attendanceApi.settings()), soft(attendanceApi.today()), soft(attendanceApi.overtime('mine')), lead() ? soft(attendanceApi.overtime('team')) : null]);
  // today's punch (breaks included), the payroll cut-off and the overtime threshold come from the server
  const t = today && today.item, me0 = me();
  const mapOt = o => ({ id: o.id, name: o.name || me0, empId: o.employeeId, date: o.date, hrs: o.hours, reason: o.reason, source: o.source, status: o.status, rejReason: o.status === 'Rejected' ? o.comment : undefined, canDecide: o.canDecide });
  setData({
    punchToday: t ? { date: t.date, in: t.checkIn, out: t.checkOut || null, breaks: (t.breaks || []).map(b => ({ s: b.start, e: b.end })) } : null,
    settings: { ...store.db.settings, attLock: settings ? settings.lockDate : '', otMin: settings ? settings.overtimeMinutes : 30 },
    ot: [...(otTeam ? otTeam.items.map(mapOt) : []), ...(otMine ? otMine.items.map(mapOt) : [])].filter((o, i, a) => a.findIndex(x => x.id === o.id) === i),
  });
  const all = [...(team ? team.items.map(a => mapAtt(a)) : []), ...(mine ? mine.items.map(a => mapAtt(a, me())) : [])];
  const seen = new Set(), days = all.filter(a => { const k = a.name + a.date; if (seen.has(k)) return false; seen.add(k); return true; });
  setData({ attMonth: month, attDays: days, attLog: days.filter(a => a.in && a.out) });
}
export const mapCorr = (c, fallbackName) => ({ id: c.id, name: c.name || fallbackName, empId: c.employeeId, date: c.date, type: c.type, in: c.checkIn || '', out: c.checkOut || '', reason: c.reason, status: c.status, raisedBy: c.raisedBy, mgrComment: c.managerComment || '', awaitingMe: !!c.awaitingMe });
export async function loadCorrections() {
  const [mine, team] = await Promise.all([soft(attendanceApi.myCorrections()), lead() ? soft(managerApi.corrections()) : null]);
  const rows = [...(team ? team.items.map(c => mapCorr(c)) : []), ...(mine ? mine.items.map(c => mapCorr(c, me())) : [])];
  setData({ corrections: byId(rows).sort((a, b) => b.date.localeCompare(a.date)) });
}

/* ───────────── tasks ───────────── */
const mapTask = (t, fallbackName) => ({ id: t.id, title: t.title, desc: t.description || '', priority: t.priority, due: t.due, status: t.status, progress: t.progress || 0, overdue: !!t.overdue, name: t.assignedTo ? t.assignedTo.name : fallbackName, empId: t.assignedTo ? t.assignedTo.employeeId : undefined, by: t.assignedBy ? t.assignedBy.name : '' });
export async function loadTasks() {
  const [mine, team] = await Promise.all([soft(tasksApi.mine()), lead() ? soft(managerApi.tasks()) : null]);
  setData({ tasks: byId([...(team ? team.items.map(t => mapTask(t)) : []), ...(mine ? mine.items.map(t => mapTask(t, me())) : [])]) });
}

/* ───────────── timesheets ───────────── */
const mapLog = (w, fallbackName) => ({ id: w.id, name: w.name || fallbackName, empId: w.employeeId, date: w.date, task: w.task, project: w.project || '', start: w.start, end: w.end, hours: w.hours, status: w.status, comment: w.reviewComment || '' });
export async function loadWorklogs(from = addDays(TODAY, -30), to = TODAY) {
  const [mine, team] = await Promise.all([soft(worklogsApi.mine(from, to)), lead() ? soft(managerApi.timesheets({ from, to })) : null]);
  setData({ worklogs: mine ? mine.items.map(w => mapLog(w, me())) : [], teamLogs: team ? team.items.map(w => mapLog(w)) : [] });
}

/* ───────────── shifts and shift change requests, offices, holidays (this year and next, so January shows in December) ───────────── */
const mapHol = h => ({ id: h.id, name: h.name, date: h.date, type: h.type, state: h.state, dept: h.department, desc: h.description || '' });
export async function loadSchedule() {
  const yr = +TODAY.slice(0, 4);
  const [shifts, offices, h1, h2, reqs] = await Promise.all([
    shiftsApi.list(), officesApi.list(), holidaysApi.list({ year: yr }), soft(holidaysApi.list({ year: yr + 1 })), soft(shiftsApi.requests()),
  ]);
  setData({
    shifts: shifts.items, defaultShift: shifts.defaultShiftId, offices: offices.items, states: offices.states,
    holidays: [...h1.items, ...(h2 ? h2.items : [])].map(mapHol), holStates: h1.states || [], myState: h1.myState || null,
    holNotice: h1.notice || '', optHol: h1.optional, shiftReqs: reqs ? reqs.items : [],
  });
}

/* ───────────── announcements (the server sends only those meant for this user; HR and Admin get read counts) ───────────── */
const mapAnn = a => ({ id: a.id, title: a.title, cat: a.category, aud: a.audience, body: a.body, by: a.by, date: a.date, pinned: a.pinned, read: a.read, edited: a.edited, seen: a.seenBy, total: a.audienceSize });
export async function loadAnnouncements() {
  const d = await announcementsApi.list();
  setData({ ann: d.items.map(mapAnn), annUnread: d.unread || 0, annLoaded: true });
}

/* ───────────── helpdesk: every request this user may see (own, assigned to them, and the queues they handle) ───────────── */
const stampOf = d => { const x = new Date(d); return `${x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${x.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`; };
const mapTicket = t => ({
  id: t.id, by: t.raisedBy, cat: t.category, subj: t.subject, pri: t.priority, status: t.status, created: t.created, due: t.dueDate, overdue: t.overdue,
  queue: t.queue, queueLabel: t.queueLabel, assignee: t.assignee || `Unassigned · ${t.queueLabel}`, assigneeId: t.assigneeId, assigned: !!t.assignee,
  mine: t.mine, assignedToMe: t.assignedToMe, canManage: t.canManage, canAssign: t.canAssign, canComment: t.canComment, nextStatus: t.nextStatus || [],
  thread: (t.thread || []).map(m => ({ who: m.who, when: stampOf(m.at), text: m.text })), hist: (t.history || []).map(h => `${stampOf(h.at)} · ${h.by}: ${h.action}`),
});
export async function loadTickets() {
  const [cats, list] = await Promise.all([helpdeskApi.categories(), helpdeskApi.list()]);
  setData({ tickets: list.items.map(mapTicket), tkCats: cats.categories, tkSla: cats.slaDays, ticketsLoaded: true });
}

/* ───────────── recruitment (Admin, HR, managers: the server limits a manager to their openings and interviews) ───────────── */
const mapJob = j => ({ id: j.id, title: j.title, dep: j.department, loc: j.location, open: j.openings, band: j.band, desc: j.description || '', post: j.post || { published: true, channels: ['Careers page'] }, onCareers: !!j.onCareersPage, mgr: j.hiringManager, mgrId: j.hiringManagerId, status: j.status, posted: j.postedOn || (j.requisition ? String(j.requisition.raisedOn).slice(0, 10) : ''), inProcess: j.inProcess,
  ...(j.requisition ? { reqBy: j.requisition.raisedBy, kind: j.requisition.kind, just: j.requisition.justification, rejReason: j.requisition.rejectReason || undefined } : {}) });
const mapCand = c => ({ id: c.id, job: c.jobId, name: c.name, phone: c.phone, email: c.email, src: c.source, stage: c.stage, exp: c.experience, ctc: c.expectedCtc, applied: c.appliedOn, resume: c.resume, rejReason: c.rejectReason, hiredOn: c.hiredOn,
  interviews: c.interviews.map(i => ({ id: i.id, round: i.round, date: i.date, time: i.time, by: i.interviewer, byId: i.interviewerId, mode: i.mode, fb: i.feedback, rating: i.rating, rec: i.recommendation, mine: i.mine })),
  offer: c.offer ? { ctc: c.offer.ctc, doj: c.offer.joiningDate, status: c.offer.status, via: c.offer.via, linkExpires: c.offer.linkExpires, linkOpened: c.offer.linkOpened } : null, onboardingId: c.onboardingId || '',
  history: (c.history || []).map(h => ({ at: h.at, by: h.by, action: h.action })), notes: (c.notes || []).map(n => ({ id: n.id, at: n.at, by: n.by, text: n.text })) });
export async function loadRecruitment() {
  if (getRole() === 'employee') { setData({ jobs: [], cands: [], recStats: null, interviewers: [] }); return; }
  const hr = ['admin', 'hr'].includes(getRole());
  const [jobs, cands, stats, ivs] = await Promise.all([recruitmentApi.jobs(), recruitmentApi.candidates(), recruitmentApi.stats(), hr ? recruitmentApi.interviewers() : null]);
  setData({ jobs: jobs.items.map(mapJob), cands: cands.items.map(mapCand), recStats: stats, interviewers: ivs ? ivs.items : [], recLoaded: true });
}

/* ───────────── reimbursements: my claims, claims waiting for me, and (HR, Admin) every claim ───────────── */
const mapClaim = c => ({ id: c.id, name: c.name, empId: c.employeeId, cat: c.category, date: c.date, amt: c.amount, desc: c.description, bill: c.bill, status: c.status, hist: c.history.length ? c.history : ['—'], rejReason: c.rejectReason || undefined, payMonth: c.payrollMonth, canApprove: c.canApprove, canPay: c.canPay, canWithdraw: c.canWithdraw });
export async function loadClaims() {
  const hr = ['admin', 'hr'].includes(getRole());
  const [policy, mine, appr, all] = await Promise.all([claimsApi.policy(), soft(claimsApi.list('mine')), lead() ? soft(claimsApi.list('approve')) : null, hr ? soft(claimsApi.list('all')) : null]);
  const rows = [...(all ? all.items : []), ...(appr ? appr.items : []), ...(mine ? mine.items.map(c => ({ ...c, name: c.name || me() })) : [])].map(mapClaim);
  setData({ claims: byId(rows), claimLimits: policy.limits, claimsLoaded: true });
}

/* ───────────── assets: the inventory for Admin, who holds what for HR (exit clearance), and everyone's own ───────────── */
const mapAsset = a => ({ tag: a.tag, type: a.type, model: a.model, serial: a.serial || '', cond: a.condition || '', status: a.status, holder: a.holder, holderId: a.holderId, since: a.since, value: a.value || 0, warranty: a.warrantyUntil || '' });
export async function loadAssets() {
  const role = getRole();
  const [mine, inv] = await Promise.all([soft(assetsApi.mine()), role === 'admin' ? assetsApi.list() : role === 'hr' ? soft(assetsApi.assigned()) : null]);
  setData({ myAssets: mine ? mine.items.map(mapAsset) : [], assets: inv ? inv.items.map(mapAsset) : [], assetCounts: inv && inv.counts ? inv.counts : null, assetsLoaded: true });
}

/* ───────────── performance: goals, reviews, cycles, plans, development (HR-037/038/039) ───────────── */
const mapGoal = (g, fallbackName) => ({ id: g.id, name: g.name || fallbackName, empId: g.employeeId, title: g.title, kpi: g.kpi || '', target: g.target || '', prog: g.progress || 0, due: g.due || '', quarter: g.quarter || '', weight: g.weight || 0, status: g.status, setBySelf: !!g.setBySelf, history: g.history || [] });
const mapReview = (r, fallbackName) => ({ id: r.id, name: r.name || fallbackName, empId: r.employeeId, cycle: r.cycle, status: r.status, selfR: r.selfRating || 0, selfT: r.selfText || '', mgrR: r.managerRating || 0, mgrT: r.managerText || '', reviewer: r.reviewer || '', reviewedBy: r.reviewedBy || '', reviewedAt: r.reviewedAt || null, history: r.history || [] });
export async function loadPerformance() {
  const [mine, goals, reviews, cycles, plans, devs] = await Promise.all([soft(performanceApi.mine()), lead() ? soft(managerApi.goals()) : null, lead() ? soft(managerApi.reviews()) : null,
    soft(performanceApi.cycles()), soft(performanceApi.plans()), soft(performanceApi.development())]);
  const meName = me();
  setData({
    settings: { ...store.db.settings, cycle: cycles && cycles.current ? cycles.current : '' },
    perfCycles: cycles ? cycles.items : [],
    pips: plans ? plans.items.map(p => ({ id: p.id, name: p.name, empId: p.employeeId, start: p.start, end: p.end, reason: p.reason, actions: p.actions, status: p.status, checkins: p.checkins, mine: p.mine, by: p.by })) : [],
    devs: devs ? devs.items.map(d => ({ id: d.id, name: d.name, empId: d.employeeId, kind: d.kind, action: d.action, due: d.due, status: d.status })) : [],
    goals: byId([...(goals ? goals.items.map(g => mapGoal(g)) : []), ...(mine ? mine.goals.map(g => mapGoal(g, meName)) : [])]).filter(g => g.status !== 'Removed'),
    // a person's own quarter can come back in both lists (HR sees themselves in the team): keep one
    goalSummaries: [...(goals ? goals.summaries || [] : []), ...(mine ? (mine.summaries || []).map(s => ({ ...s, name: s.name || meName })) : [])]
      .filter((x, i, all) => all.findIndex(y => y.name === x.name && y.quarter === x.quarter) === i),
    reviews: byId([...(reviews ? reviews.items.map(r => mapReview(r)) : []), ...(mine ? mine.reviews.map(r => mapReview(r, meName)) : [])]),
    perfLoaded: true,
  });
}

/* ───────────── reports: schedules, attendance trend and KPI values (HR, Admin) ───────────── */
export async function loadReports() {
  if (!['admin', 'hr'].includes(getRole())) { setData({ schedules: [], attTrend: [], kpis: [] }); return; }
  const [d, t, k] = await Promise.all([reportsApi.schedules(), reportsApi.attendanceTrend(), soft(reportsApi.kpis())]);
  setData({ schedules: d.items, reportNames: d.reports, reportEmailOn: d.emailOn, attTrend: t.items, kpis: k ? k.items : [] });
}

/* ───────────── onboarding (Admin, HR: everyone; a manager: joiners who will report to them, without pay or contact details) ───────────── */
const mapJoiner = o => ({ id: o.id, name: o.name, des: o.designation, dep: o.department, loc: o.location, doj: o.joiningDate, mgr: o.reportsTo, mgrId: o.reportsToId, status: o.status, progress: o.progress,
  ctc: o.ctc, phone: o.phone, workEmail: o.workEmail, fromRec: o.fromRecruitment, empId: o.employeeId || null, history: o.history || [],
  tasks: o.tasks.map(t => ({ i: t.index, t: t.title, owner: t.owner, done: t.done, doneBy: t.doneBy, canTick: t.canTick })) });
export async function loadOnboarding() {
  if (getRole() === 'employee') { setData({ onboard: [] }); return; }
  const d = await onboardingApi.list();
  setData({ onboard: d.items.map(mapJoiner), onboardLoaded: true });
}

/* ───────────── payroll: the runs and their figures (HR, Admin; calculated by the server), loans, and everyone's own payslips ───────────── */
// a payslip in the shape the screens use: earnings and deductions as [label, amount]
export const mapSlip = e => ({ empId: e.employeeId, name: e.name, des: e.designation, dep: e.department, loc: e.office, days: e.paidDays, dim: e.daysInMonth, lopDays: e.lopDays, mg: e.monthlyGross,
  onHold: !!e.onHold, earn: e.earnings.map(x => [x.label, x.amount, x.kind]), ded: e.deductions.map(x => [x.label, x.amount, x.kind]), g: e.gross + (e.reimbursements || 0), gross: e.gross, reimb: e.reimbursements || 0, net: e.net, notes: e.notes || [] });
const mapRun = r => ({ ym: r.month, step: r.step, holds: r.holds || [], status: r.status, paidOn: r.paidOn, frozen: r.frozen, canAdjust: r.canAdjust, next: r.next, steps: r.steps, excluded: r.excluded, notes: r.statutoryNotes, journal: r.journal, verified: r.settingsVerified,
  adds: r.adjustments.map(a => ({ id: a.id, name: a.name, empId: a.employeeId, type: a.type, amt: a.amount, note: a.note })),
  tot: r.totals ? { n: r.totals.employees, g: r.totals.gross, reimb: r.totals.reimbursements, pf: r.totals.pf, esi: r.totals.esi || 0, pt: r.totals.pt, tds: r.totals.tds, other: r.totals.lop + r.totals.loans, lop: r.totals.lop, loans: r.totals.loans, net: r.totals.net } : null });
const mapLoan = l => ({ id: l.id, name: l.name, empId: l.employeeId, type: l.type, amt: l.amount, emi: l.emi, start: l.startMonth, note: l.purpose, status: l.status, balance: l.balance });
export async function loadPayroll() {
  const hr = ['admin', 'hr'].includes(getRole());
  const [mine, myLoans, runs, loans] = await Promise.all([soft(payrollApi.myPayslips()), soft(payrollApi.myLoans()), hr ? payrollApi.runs() : null, hr ? payrollApi.loans() : null]);
  // the last twelve months in detail (older months stay in the history list)
  const details = runs ? await Promise.all(runs.items.slice(0, 12).map(r => payrollApi.run(r.month).then(d => d.item))) : [];
  const payEntries = {}; details.forEach(r => { payEntries[r.month] = Object.fromEntries(r.entries.map(e => [e.name, mapSlip(e)])); });
  setData({
    payruns: details.map(mapRun), payHistory: runs ? runs.items : [], payEntries, payNextMonth: runs ? runs.nextMonth : null,
    loans: loans ? loans.items.map(mapLoan) : [], myLoans: myLoans ? myLoans.items.map(mapLoan) : [], myPayslips: mine ? mine.items : [], payrollLoaded: true,
  });
}

/* ───────────── notifications (the bell): your own, newest first ───────────── */
const ago = d => { const m = Math.round((Date.now() - new Date(d).getTime()) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); };
export async function loadNotifications() {
  const d = await notificationsApi.list();
  setData({ notifs: d.items.map(n => ({ id: n.id, ic: n.icon, text: n.text, link: n.link, read: n.read, when: ago(n.at) })), notifUnread: d.unread });
}

/* ───────────── company policies (shown with the documents) and who acknowledged them ───────────── */
export async function loadPolicies() {
  const d = await policiesApi.list(), mine = me();
  setData({
    policyDocs: d.items.map(p => ({ id: p.id, policy: true, emp: 'All', cat: 'Company policies', title: p.title, date: p.date, by: p.by, size: p.size, fileName: p.fileName, ver: p.version, restricted: false, lastNote: p.note || undefined, notYet: p.notYet })),
    acks: Object.fromEntries(d.items.map(p => [p.id, p.acknowledged || (p.acknowledgedByMe ? [mine] : [])])),
  });
}

/* ───────────── dashboard (team for a manager, company for HR and Admin) ───────────── */
export async function loadDashboard() {
  const d = lead() ? await soft(managerApi.dashboard()) : null;
  setData({ dash: d });
}

const LOADERS = { core: loadCore, schedule: loadSchedule, claims: loadClaims, onboarding: loadOnboarding, assets: loadAssets, reports: loadReports, performance: loadPerformance, announcements: loadAnnouncements, tickets: loadTickets, recruitment: loadRecruitment, payroll: loadPayroll, notifications: loadNotifications, policies: loadPolicies, leaves: loadLeaves, attendance: () => loadAttendance(), corrections: loadCorrections, tasks: loadTasks, worklogs: () => loadWorklogs(), dashboard: loadDashboard };

/** Reloads some parts after a change, e.g. reload('leaves', 'dashboard'). Failures are shown, never hidden. */
export async function reload(...parts) {
  const list = parts.length ? parts.filter(p => LOADERS[p]) : Object.keys(LOADERS);
  const res = await Promise.allSettled(list.map(p => LOADERS[p]()));
  const failed = res.map((r, i) => [r, list[i]]).filter(([r]) => r.status === 'rejected');
  if (failed.length) {
    const err = failed[0][0].reason;
    if (err && err.status !== 401) toast(`Some data could not be loaded (${failed.map(f => f[1]).join(', ')}): ${errorText(err)}`);
  }
  return !failed.length;
}

/** Everything after sign-in: the employee directory first (names are needed by the rest), then the other modules together. */
export async function loadAll() {
  setLoading(true);
  try {
    const ok = await reload('core');
    if (!ok && !store.db.emp.length) return false;
    await reload('schedule', 'claims', 'announcements', 'tickets', 'assets', 'recruitment', 'onboarding', 'reports', 'performance', 'payroll', 'notifications', 'policies', 'leaves', 'attendance', 'corrections', 'tasks', 'worklogs', 'dashboard');
    return true;
  } finally { setLoading(false); }
}
