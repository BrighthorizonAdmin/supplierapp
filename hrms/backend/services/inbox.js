/**
 * In-app notifications. Every helper swallows its own errors: a notification can never make the action it reports fail.
 */
const Notification = require('../models/Notification');
const Employee = require('../models/Employee');
const User = require('../models/User');
const { approverOf } = require('./approver');

async function toUsers(userIds, { icon = 'bell', text, link = '' }, { except } = {}) {
  try {
    const ids = [...new Set((userIds || []).filter(Boolean).map(String))].filter(id => !except || id !== String(except));
    if (!ids.length || !text) return 0;
    await Notification.insertMany(ids.map(user => ({ user, icon, text: String(text).slice(0, 300), link })), { ordered: false });
    return ids.length;
  } catch (e) { console.error('[inbox]', e.message); return 0; }
}
/** To the logins of these employees (employee _ids). */
async function toEmployees(empIds, msg, opts) {
  try {
    const emps = await Employee.find({ _id: { $in: (empIds || []).filter(Boolean) } }, 'user').lean();
    return toUsers(emps.map(e => e.user), msg, opts);
  } catch (e) { console.error('[inbox]', e.message); return 0; }
}
/** To every active login with one of these roles. */
async function toRoles(roles, msg, opts) {
  try {
    const users = await User.find({ role: { $in: roles }, isActive: true }, '_id').lean();
    return toUsers(users.map(u => u._id), msg, opts);
  } catch (e) { console.error('[inbox]', e.message); return 0; }
}
/**
 * To the person who decides this employee's requests: the nearest active manager up the reporting line whose login can
 * approve (Manager, HR or Admin; see services/approver.js), or HR when nobody in the line can. A reporting manager whose
 * login is an Employee is never asked to approve.
 */
async function toApprover(emp, msg, opts) {
  let user = null;
  try { user = emp ? await approverOf(emp) : null; } catch (e) { console.error('[inbox]', e.message); }
  if (!user) return toRoles(['HR'], msg, opts);
  // HR-059: whoever the approver delegated to for today is told as well
  let deps = [];
  try { deps = await require('./delegation').delegatesOf(user, new Date().toLocaleDateString('en-CA') /* server-local day, as S.localToday() */); } catch (e) { console.error('[inbox]', e.message); }
  return toUsers([user, ...deps], msg, opts);
}

module.exports = { toUsers, toEmployees, toRoles, toApprover };
