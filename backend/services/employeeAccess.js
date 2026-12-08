/**
 * Who may see and change which employee records. Every employee API goes through these checks;
 * hiding buttons in the page is only for convenience.
 *
 *   ADMIN, HR  → every employee
 *   MANAGER    → themselves and everyone who reports to them (directly or indirectly)
 *   EMPLOYEE   → only themselves
 *
 * Everyone can see a small public directory (name, designation, department, manager, office, status)
 * because the org chart, leave and attendance screens show colleagues by name.
 */
const Employee = require('../models/Employee');

const HR_ROLES = ['ADMIN', 'HR'];
const isHR = req => HR_ROLES.includes(req.role);

/** The employee record of the signed-in user (or, for a multi-role test account, the one set for its current role). */
async function selfEmployee(req) {
  if (req._self !== undefined) return req._self;
  let emp = null;
  const persona = req.user.personas && req.user.personas.get && req.user.personas.get(req.role);
  if (persona) emp = await Employee.findOne({ employeeId: persona });
  if (!emp) emp = await Employee.findOne({ user: req.user._id });
  req._self = emp;
  return emp;
}

/** _ids of everyone below this employee in the reporting line. */
async function reportsUnder(managerId) {
  const out = [];
  let level = [managerId];
  for (let depth = 0; depth < 20 && level.length; depth++) {
    const next = await Employee.find({ reportingManager: { $in: level } }, '_id').lean();
    const ids = next.map(e => e._id).filter(id => !out.some(o => o.equals(id)) && !id.equals(managerId));
    out.push(...ids);
    level = ids;
  }
  return out;
}

/**
 * The set of employee _ids this request may open in full (or null = everyone).
 * Cached on the request.
 */
async function scopeIds(req) {
  if (req._scope !== undefined) return req._scope;
  if (isHR(req)) { req._scope = null; return null; }
  const me = await selfEmployee(req);
  if (!me) { req._scope = []; return []; }
  req._scope = req.role === 'MANAGER' ? [me._id, ...(await reportsUnder(me._id))] : [me._id];
  return req._scope;
}

/**
 * How much of a record this request may see:
 *   'hr'     everything including HR notes
 *   'self'   own record, everything except HR notes
 *   'team'   a manager looking at someone in their team: job, contact and emergency details; no bank, PAN, Aadhaar, pay or HR notes
 *   'public' directory fields only
 */
async function accessLevel(req, emp) {
  if (isHR(req)) return 'hr';
  const me = await selfEmployee(req);
  if (me && me._id.equals(emp._id)) return 'self';
  const scope = await scopeIds(req);
  if (scope && scope.some(id => id.equals(emp._id))) return 'team';
  return 'public';
}

module.exports = { HR_ROLES, isHR, selfEmployee, reportsUnder, scopeIds, accessLevel };
