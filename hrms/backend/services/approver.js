/**
 * Who has to decide a request (leave, attendance correction, overtime, probation) raised by an employee.
 *
 * The backend lets a MANAGER decide for anyone in their reporting tree (any depth) and HR / ADMIN decide for everyone.
 * So the approver is the nearest person up the reporting line who is active and whose login can approve
 * (role MANAGER, HR or ADMIN). A reporting manager whose own login is an EMPLOYEE (or who has no login, or is inactive)
 * cannot act on the request, so they are skipped and never asked to decide.
 * Returns the approver's user _id, or null when nobody in the line can approve (the caller then asks HR).
 */
const Employee = require('../models/Employee');
const User = require('../models/User');

const APPROVER_ROLES = ['MANAGER', 'HR', 'ADMIN'];
const MAX_DEPTH = 25; // guards against a loop in bad data

async function approverOf(emp, { cache = new Map() } = {}) {
  let id = emp && emp.reportingManager;
  const seen = new Set(emp && emp._id ? [String(emp._id)] : []);
  for (let depth = 0; id && depth < MAX_DEPTH; depth++) {
    const key = String(id);
    if (seen.has(key)) return null;
    seen.add(key);
    let hit = cache.get(key);
    if (hit === undefined) {
      const m = await Employee.findById(id, 'user reportingManager isActive status').lean();
      let ok = null;
      if (m && m.isActive !== false && m.status !== 'Exited' && m.user) {
        const u = await User.findOne({ _id: m.user, isActive: true, role: { $in: APPROVER_ROLES } }, '_id').lean();
        if (u) ok = u._id;
      }
      hit = { user: ok, next: m ? m.reportingManager : null };
      cache.set(key, hit);
    }
    if (hit.user) return hit.user;
    id = hit.next;
  }
  return null;
}

module.exports = { approverOf, APPROVER_ROLES };
