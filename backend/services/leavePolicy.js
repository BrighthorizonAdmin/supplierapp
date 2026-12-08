/** The leave policy from MongoDB (created from config/leavePolicy.js the first time), and carry-forward from the last year-end close. */
const LeaveSettings = require('../models/LeaveSettings');
const LeaveYearEnd = require('../models/LeaveYearEnd');
const { POLICY, START_YEAR } = require('../config/leavePolicy');

const DOC_AFTER = { 'Sick leave': 2 };
const CARRY = { 'Earned leave': 30 };
let cache = { at: 0, p: null };
async function getPolicy() {
  if (cache.p && Date.now() - cache.at < 5000) return cache.p;
  let s = await LeaveSettings.findById('leave').lean();
  if (!s) {
    try { await LeaveSettings.create({ _id: 'leave', policy: POLICY.map(p => ({ type: p.t, days: p.days, base: p.base, carry: CARRY[p.t] || 0, docAfter: DOC_AFTER[p.t] || 0 })) }); } catch (e) { if (e.code !== 11000) throw e; }
    s = await LeaveSettings.findById('leave').lean();
  }
  cache = { at: Date.now(), p: s.policy };
  return s.policy;
}
const clearPolicyCache = () => { cache = { at: 0, p: null }; };
/** Earned leave carried into `year` by the previous year's close. */
async function carryInto(empId, year) {
  const ye = await LeaveYearEnd.findOne({ year: year - 1, 'rows.employee': empId }, { 'rows.$': 1 }).lean();
  return ye && ye.rows[0] ? ye.rows[0].carry || 0 : 0;
}
/** Days used before the system started: only in the year it started. */
const baseFor = (p, year) => (+year === START_YEAR ? p.base || 0 : 0);
module.exports = { baseFor, getPolicy, clearPolicyCache, carryInto };
