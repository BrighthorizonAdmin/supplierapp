/**
 * Approval delegation: while a manager is away, the person they chose acts as approver for that manager's reporting tree
 * (leave, attendance corrections, overtime, claims). The delegate never decides their own requests.
 */
const LeaveDelegation = require('../models/LeaveDelegation');
const { reportsUnder } = require('./employeeAccess');

/** _ids of people this employee may approve for today because someone delegated to them. */
async function delegatedTree(meId, today) {
  if (!meId) return [];
  const ds = await LeaveDelegation.find({ to: meId, active: true, start: { $lte: today }, end: { $gte: today } }, 'from').lean();
  const out = [];
  for (const d of ds) { out.push(...(await reportsUnder(d.from))); }
  return out.filter(id => !id.equals(meId));
}

/**
 * HR-059: the logins standing in today for the approver with this login (their active delegations), so notices and
 * reminders reach the person who can act while the approver is away. `cache` is optional (Map).
 */
async function delegatesOf(approverUserId, today, cache) {
  if (!approverUserId) return [];
  const key = String(approverUserId) + '|' + today;
  if (cache && cache.has(key)) return cache.get(key);
  const Employee = require('../models/Employee'), User = require('../models/User');
  const from = await Employee.findOne({ user: approverUserId }, '_id').lean();
  let out = [];
  if (from) {
    const ds = await LeaveDelegation.find({ from: from._id, active: true, start: { $lte: today }, end: { $gte: today } }, 'to').lean();
    const emps = await Employee.find({ _id: { $in: ds.map(d => d.to) }, isActive: true, status: { $ne: 'Exited' } }, 'user').lean();
    const users = await User.find({ _id: { $in: emps.map(e => e.user).filter(Boolean) }, isActive: true, role: { $in: ['MANAGER', 'HR', 'ADMIN'] } }, '_id').lean();
    out = users.map(u => u._id);
  }
  if (cache) cache.set(key, out);
  return out;
}

/** HR-059: when meId may decide for empId only through a delegation (not their own tree), the name of who they stand in for; else ''. */
async function actingFor(meId, empId, today) {
  if (!meId || (await reportsUnder(meId)).some(id => id.equals(empId))) return '';
  const ds = await LeaveDelegation.find({ to: meId, active: true, start: { $lte: today }, end: { $gte: today } }, 'from').lean();
  for (const d of ds) if ((await reportsUnder(d.from)).some(id => id.equals(empId))) return ((await require('../models/Employee').findById(d.from, 'name').lean()) || {}).name || 'the manager';
  return '';
}
module.exports = { delegatedTree, delegatesOf, actingFor };
