/**
 * In-app notifications. Every helper swallows its own errors: a notification can never make the action it reports fail.
 */
const Notification = require('../models/Notification');
const Employee = require('../models/Employee');
const User = require('../models/User');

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
/** To an employee's reporting manager, or to HR when they have none. */
async function toApprover(emp, msg, opts) {
  if (emp && emp.reportingManager) return toEmployees([emp.reportingManager], msg, opts);
  return toRoles(['HR'], msg, opts);
}

module.exports = { toUsers, toEmployees, toRoles, toApprover };
