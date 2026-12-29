const SecuritySettings = require('../models/SecuritySettings');

async function getSecurity() {
  let s = await SecuritySettings.findById('security');
  if (!s) { try { s = await SecuritySettings.create({ _id: 'security' }); } catch (e) { if (e.code !== 11000) throw e; s = await SecuritySettings.findById('security'); } }
  return s;
}
/** Two-step verification is on unless the emergency switch SECURITY_MFA_OFF=true is set on the server (lock-out recovery). */
async function mfaRequired(user) {
  if (process.env.SECURITY_MFA_OFF === 'true') return false;
  const m = (await getSecurity()).mfa;
  if (!m.enabled) return false;
  // HR-129: Admin may force it only for chosen roles; no roles chosen = everyone. A person with several roles (allowedRoles)
  // is asked for the code if ANY role they can switch to needs it: one sign-in gives every role.
  if (!(m.roles && m.roles.length) || !user) return true;
  return [user.role, ...(user.allowedRoles || [])].some(r => m.roles.includes(r));
}

module.exports = { getSecurity, mfaRequired };
