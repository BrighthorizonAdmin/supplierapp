/**
 * Is attendance for a date locked? Locked dates cannot get corrections, edits, punches or overtime.
 *  - a month whose payroll has started (attendance locked step done), or
 *  - the lock date (Attendance › Payroll cut-off): months before its month, and its own month once the date has passed.
 */
const PayrollRun = require('../models/PayrollRun');
const { getSecurity } = require('./security');

async function lockReason(date, today) {
  const month = String(date).slice(0, 7);
  if (await PayrollRun.exists({ month, step: { $gte: 1 } })) return `Attendance for ${month} is locked for payroll.`;
  const L = (await getSecurity()).attendanceLockDate;
  if (L && (month < L.slice(0, 7) || (month === L.slice(0, 7) && today > L))) return `Attendance for ${month} is locked (cut-off ${L}).`;
  return '';
}

module.exports = { lockReason };
