/**
 * HR-057 (decided 15 Dec 2026): leave on days locked for payroll (cut-off passed or the month's payroll started, see
 * attLock.js). Employees cannot apply for or move leave onto them; HR/Admin can record it, and it is flagged for arrears.
 */
const { lockReason } = require('./attLock');
const SC = require('./schedule');

/** The first locked date in from..to with its reason, or null. */
async function firstLocked(from, to, today) {
  for (const d of SC.dates(from, to)) { const why = await lockReason(d, today); if (why) return { date: d, why }; }
  return null;
}

module.exports = { firstLocked };
