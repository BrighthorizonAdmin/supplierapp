/**
 * Gives an employee a login through the existing sign-in system: a User with role EMPLOYEE (never more), linked to the
 * employee record, with a random password nobody knows. The person sets their own password with "Forgot password"
 * (the existing email code flow). An invite email is sent when NOTIFY_EMAIL_ENABLED=true.
 * Used by Onboarding (and Users & Access).
 */
const crypto = require('crypto');
const User = require('../models/User');
const Employee = require('../models/Employee');
const { sendNotice } = require('./notify');

const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function inviteLogin(emp, email, { role = 'EMPLOYEE' } = {}) {
  const addr = String(email || '').trim().toLowerCase();
  if (!EMAIL_RX.test(addr)) return { ok: false, message: 'A work email is needed to create the login.' };
  if (emp.user) return { ok: false, message: `${emp.name} already has a login.` };
  let user = await User.findOne({ email: addr });
  if (user) {
    if (await Employee.exists({ user: user._id })) return { ok: false, message: 'That email already belongs to another person\'s login.' };
  } else {
    // a random password that is never shown or sent: the person sets their own through "Forgot password"
    user = await User.create({ name: emp.name, email: addr, password: crypto.randomBytes(24).toString('base64url') + 'Aa1!', role });
  }
  await Employee.updateOne({ _id: emp._id, user: { $exists: false } }, { $set: { user: user._id } });
  const mail = await sendNotice([addr], 'Your Buvvas One account', `Hello ${emp.name},\n\nAn account has been created for you in Buvvas One with this email address.\nTo set your password, open the sign-in page, choose "Forgot password" and enter this email. You will get a code to set your password.\n\n— HR`, undefined, { event: 'account_invite' });
  return { ok: true, userId: user._id, email: addr, emailed: mail.sent > 0, message: mail.sent ? `Login created for ${addr}; an invite email was sent.` : `Login created for ${addr}. No email was sent (${mail.reason}); tell them to use "Forgot password" on the sign-in page to set their password.` };
}

/**
 * HRM-002: a login follows its employee record. Why the login of this user must stay off, or '' when it may be switched on.
 * Someone deactivated, exited or past their last working day is let back in by changing the record, never the login alone.
 */
async function loginStaysOff(userId) {
  const emp = await Employee.findOne({ user: userId }, 'name status isActive').lean();
  if (!emp) return '';
  if (emp.status === 'Exited') return `${emp.name} has left the company, so the login stays off.`;
  if (emp.isActive === false) return `${emp.name}'s employee record is deactivated. Reactivate the record in Employees; the login is switched on with it.`;
  if (await require('../models/EmployeeExit').exists({ employee: emp._id, status: 'Serving notice', loginDisabled: true })) return `${emp.name}'s last working day has passed. Change the last working day in Employees › Resigned; the login is switched on with it.`;
  return '';
}

module.exports = { inviteLogin, loginStaysOff };
