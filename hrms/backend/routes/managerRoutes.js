const express = require('express');
const rateLimit = require('express-rate-limit');
const { protect, authorize } = require('../middleware/authMiddleware');
const sanitize = require('../middleware/sanitize');
const TM = require('../controllers/managerTeamController');
const TI = require('../controllers/managerTimeController');
const WK = require('../controllers/managerWorkController');
const SS = require('../controllers/selfServiceController');
const AX = require('../controllers/attendanceExtraController');
const LX = require('../controllers/leaveExtraController');
const { uploadDoc } = require('../services/fileStore');

// Express 4 does not pass rejected promises to the error handler by itself
const a = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const HR = authorize('ADMIN', 'HR');
const { moduleGate } = require('../middleware/moduleGate');

const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: Number(process.env.RATE_LIMIT_MANAGER_WRITES) || 600, standardHeaders: 'draft-7', legacyHeaders: false,
  skip: req => req.method === 'GET', message: { success: false, message: 'Too many changes in a short time. Please wait a few minutes.' },
});
const base = () => { const r = express.Router(); r.use(protect, sanitize, writeLimiter); return r; };

/* /api/manager – the team screens. MANAGER sees their reporting tree; ADMIN and HR see everyone. EMPLOYEE gets 403. */
const manager = base();
manager.use(authorize('MANAGER', 'ADMIN', 'HR'));
manager.get('/dashboard', a(TM.dashboard));
/* performance of the reporting team (HR-037, HR-038): goals, reviews, history */
const PF = require('../controllers/performanceController');
manager.get('/performance/goals', a(PF.listGoals));
manager.post('/performance/goals', a(PF.createGoal));
manager.patch('/performance/goals/:goalId', a(PF.updateGoal));
manager.delete('/performance/goals/:goalId', a(PF.removeGoal));
manager.get('/performance/reviews', a(PF.listReviews));
manager.put('/performance/reviews', a(PF.saveReview));
manager.get('/performance/history/:employeeId', a(PF.history));
manager.get('/org-chart', a(TM.orgChart));
manager.get('/team', a(TM.list));
manager.get('/team/export', a(TM.exportCsv));
manager.get('/team/:employeeId', a(TM.getOne));

manager.get('/attendance', a(TI.attendanceByDate));
manager.get('/attendance/summary', a(TI.attendanceSummary));
manager.get('/attendance/records', a(TI.attendanceRecords));
manager.get('/attendance/corrections', a(TI.corrections));
manager.post('/attendance/corrections/:requestId/approve', a(TI.approveCorrection));
manager.post('/attendance/corrections/:requestId/reject', a(TI.rejectCorrection));
manager.post('/attendance/regularise', a(TI.requestRegularisation));

manager.get('/leaves', a(TI.leaves));
manager.get('/leaves/on-leave', a(TI.onLeave));
manager.get('/leaves/:requestId', a(TI.leaveOne));
manager.post('/leaves/:requestId/approve', a(TI.approveLeave));
manager.post('/leaves/:requestId/reject', a(TI.rejectLeave));

manager.get('/timesheets', a(TI.timesheets));
manager.get('/timesheets/activity', a(TI.activity));                       // HR-055: shift vs attended vs logged
manager.post('/timesheets/:id/approve', a(TI.approveEntry));
manager.post('/timesheets/:id/reject', a(TI.rejectEntry));

manager.get('/tasks', a(WK.listTasks));
manager.post('/tasks', a(WK.createTask));
manager.get('/tasks/:taskId', a(WK.getTask));
manager.patch('/tasks/:taskId', a(WK.updateTask));
manager.post('/tasks/:taskId/cancel', a(WK.cancelTask));


/* /api/leaves – employee self-service and the HR final approval */
const leaves = base();
leaves.get('/mine', a(SS.myLeaves));
leaves.get('/policy', a(LX.getPolicy));
leaves.put('/policy', HR, a(LX.setPolicy));
leaves.get('/ledger', a(LX.ledger));               // HR-060: own; with an ID: HR/Admin anyone, a manager their team
leaves.get('/ledger/:employeeId', a(LX.ledger));
leaves.get('/delegations', a(LX.listDelegations));
leaves.post('/delegations', a(LX.addDelegation));
leaves.delete('/delegations/:id', a(LX.removeDelegation));
leaves.get('/year-end', HR, a(LX.yearEndPreview));
leaves.post('/year-end', HR, a(LX.yearEndRun));
leaves.get('/preview', a(LX.preview));                    // HR-057: days, balance and lock before applying
leaves.post('/record', HR, a(LX.record));                 // HR-057: HR records approved leave (locked days: arrears)
leaves.post('/', uploadDoc, a(SS.applyLeave));            // JSON, or multipart with an optional file (document)
leaves.put('/:requestId', a(LX.edit));
leaves.get('/:requestId/attachment', a(LX.attachment));
leaves.put('/:requestId/attachment', uploadDoc, a(LX.uploadAttachment));
leaves.post('/:requestId/hr-cancel', HR, a(LX.hrCancel));
leaves.get('/', HR, a(SS.allLeaves));
leaves.post('/:requestId/cancel', a(SS.cancelLeave));
leaves.post('/:requestId/hr-approve', HR, a(SS.hrApproveLeave));
leaves.post('/:requestId/hr-reject', HR, a(SS.hrRejectLeave));

/* /api/attendance – own attendance, corrections, and HR applying an approved correction */
const attendance = base();
attendance.get('/mine', a(SS.myAttendance));
attendance.get('/settings', a(AX.settings));
attendance.put('/lock', HR, a(AX.setLock));
attendance.get('/arrears', HR, a(AX.listArrears));                       // HR-051: locked days Admin changed
attendance.post('/arrears/:id/settle', HR, a(AX.settleArrears));
attendance.get('/today', a(AX.today));
attendance.post('/punch', a(AX.punch));
attendance.put('/records', HR, a(AX.editTimes));
attendance.put('/records/mode', HR, a(AX.setMode)); // Office ↔ Field / Offsite, with a reason (HR, Admin)
attendance.get('/overtime', a(AX.listOvertime));
attendance.get('/overtime/report', a(AX.overtimeReport));               // HR-052: month report (pay for HR/Admin)
attendance.post('/overtime', a(AX.addOvertime));
attendance.post('/overtime/:otId/approve', a(AX.decideOvertime(true)));
attendance.post('/overtime/:otId/reject', a(AX.decideOvertime(false)));
attendance.get('/corrections/mine', a(SS.myCorrections));
attendance.post('/corrections', a(SS.raiseCorrection));
attendance.post('/corrections/:requestId/apply', HR, a(SS.applyCorrection));
attendance.post('/corrections/:requestId/reject', HR, a(SS.hrRejectCorrection));

/* /api/me – HR-013: the My workspace page in one call */
const self = base();
self.get('/workspace', a(require('../controllers/workspaceController').workspace));

/* /api/worklogs – own timesheet entries */
const worklogs = base();
worklogs.get('/', a(SS.myLogs));
worklogs.post('/', a(SS.addLog));
worklogs.put('/:id', a(SS.editLog));
worklogs.delete('/:id', a(SS.deleteLog));

/* /api/tasks – own tasks */
const tasks = base();
tasks.get('/mine', a(SS.myTasks));
tasks.patch('/:taskId/status', a(SS.updateMyTask));

/* /api/performance – own goals and self-review, review cycles, improvement plans, development actions (HR-037/038/039) */
const performance = base();
performance.use(moduleGate('performance', 'Performance'));
performance.get('/mine', a(PF.myPerformance));
performance.put('/self-review', a(PF.saveSelfReview));
performance.post('/goals', a(PF.addOwnGoal));
performance.patch('/goals/:goalId', a(PF.updateGoal));
performance.delete('/goals/:goalId', a(PF.removeGoal));
performance.get('/cycles', a(PF.cycles));
performance.post('/cycles', HR, a(PF.startCycle));
performance.put('/reviews/:reviewId/reviewer', HR, a(PF.assignReviewer)); // HR-038: reviewer for anyone without a manager
performance.get('/plans', a(PF.listPlans));
performance.post('/plans', a(PF.addPlan));
performance.post('/plans/:pipId/checkins', a(PF.checkin));
performance.post('/plans/:pipId/outcome', a(PF.outcome));
performance.get('/development', a(PF.listDev));
performance.post('/development', a(PF.addDev));
performance.patch('/development/:devId', a(PF.devStatus));

module.exports = { performance, manager, leaves, attendance, worklogs, tasks, self };
