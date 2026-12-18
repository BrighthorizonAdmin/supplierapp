/**
 * HR-013: GET /api/me/workspace – everything the My workspace page shows, in one call.
 * Each section is the answer of the route that already serves it (same checks, same figures), so the page can never differ
 * from the Leave, Attendance, Helpdesk and other screens. A section that is switched off for the role, or needs an employee record
 * the login does not have, is null; any other failure is listed in `failed` and the rest still loads.
 */
const { offList } = require('../middleware/moduleGate');
const T = require('../services/teamScope');
const C = n => require('./' + n);

/** Runs a route handler and returns what it would have sent. */
function ask(handler, req, query = {}) {
  return new Promise((resolve, reject) => {
    const r = Object.create(req); r.query = query; r.params = {}; r.body = {};
    const res = { statusCode: 200, set() { return this; }, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; } };
    Promise.resolve(handler(r, res, reject)).catch(reject);
  });
}

exports.workspace = async (req, res) => {
  const today = T.today(), yr = +today.slice(0, 4), month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(req.query.month || '')) ? req.query.month : today.slice(0, 7);
  const mon = T.addDays(today, -((new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7));
  const SS = C('selfServiceController'), AX = C('attendanceExtraController'), HO = C('holidayController'), P = C('payrollController');
  const parts = {
    today: [AX.today], settings: [AX.settings], attendance: [SS.myAttendance, { month }], corrections: [SS.myCorrections], overtime: [AX.listOvertime, { view: 'mine', limit: 100 }],
    leaves: [SS.myLeaves], leavePolicy: [C('leaveExtraController').getPolicy],
    tickets: [C('helpdeskController').list, {}, 'helpdesk'], announcements: [C('announcementController').list, {}, 'announcements'],
    shifts: [C('shiftController').list, {}, 'shifts'], holidays: [HO.list, { year: String(yr) }, 'holidays'], holidaysNext: [HO.list, { year: String(yr + 1) }, 'holidays'],
    payslips: [P.myPayslips], loans: [P.myLoans], assets: [C('assetController').mine, {}, 'assets'],
    performance: [C('performanceController').myPerformance, {}, 'performance'],
    // my own record (page header) and profile-change requests; my shift this week, Monday to Sunday, from the roster
    record: [C('employeeController').myRecord], week: [C('shiftController').roster, { self: '1', from: mon, to: T.addDays(mon, 6) }, 'shifts'],
  };
  const off = req.role === 'ADMIN' ? [] : await offList(), out = {}, failed = [];
  await Promise.all(Object.entries(parts).map(async ([k, [h, q, mod]]) => {
    out[k] = null;
    if (mod && off.includes(`${mod}:${req.role}`)) return;
    try {
      const r = await ask(h, req, q);
      if (r.status < 400) { const { success, ...data } = r.body; out[k] = data; } else if (![403, 404].includes(r.status)) failed.push(k);
    } catch (e) { console.error('[workspace]', k, e.message); failed.push(k); }
  }));
  res.json({ success: true, date: today, month, sections: out, failed });
};
