/**
 * Shift definitions, read-only.
 * The Shifts module (creating and editing shifts, the roster, assignments and change requests) has been removed.
 * The shift definitions stay because attendance uses them: late arrival and early departure are checked against
 * each employee's shift (services/schedule.js), and the employee record keeps its shift.
 */
const Shift = require('../models/Shift');
const Employee = require('../models/Employee');
const T = require('../services/teamScope');
const SC = require('../services/schedule');
const { isHR, selfEmployee, reportsUnder } = require('../services/employeeAccess');

const ok = (res, data = {}, status = 200) => res.status(status).json({ success: true, ...data });
const shiftOut = (s, people) => ({ id: s.shiftId, name: s.name, start: s.start, end: s.end, days: s.days, grace: s.grace, color: s.color, active: s.active, ...(people !== undefined ? { people } : {}) });
const ACTIVE_EMP = { isActive: true, status: { $ne: 'Exited' } };

/** Employees this request may count: everyone for HR/Admin, self + reporting tree for a manager, self otherwise. */
async function scopeOf(req) {
  if (isHR(req)) return null; // no restriction
  const me = await selfEmployee(req);
  if (!me) return [];
  return req.role === 'MANAGER' ? [me._id, ...(await reportsUnder(me._id))] : [me._id];
}

/** GET /api/shifts – active shifts, how many people (in your scope) work each today, and the company default */
exports.list = async (req, res) => {
  await SC.ensureShifts();
  const scope = await scopeOf(req);
  const emps = await Employee.find({ ...ACTIVE_EMP, ...(scope ? { _id: { $in: scope } } : {}) }, 'shift dateOfJoining').lean();
  const today = T.today(), on = await SC.shiftsOn(emps, today, today), counts = {};
  on.forEach(d => { counts[d[today]] = (counts[d[today]] || 0) + 1; });
  const shifts = await Shift.find(req.query.all === 'true' && isHR(req) ? {} : { active: true }).sort({ shiftId: 1 }).lean();
  ok(res, { items: shifts.map(s => shiftOut(s, counts[s.shiftId] || 0)), defaultShiftId: await SC.defaultShiftId() });
};
