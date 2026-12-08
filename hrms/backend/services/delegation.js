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
module.exports = { delegatedTree };
