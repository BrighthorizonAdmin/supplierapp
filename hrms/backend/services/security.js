const SecuritySettings = require('../models/SecuritySettings');

async function getSecurity() {
  let s = await SecuritySettings.findById('security');
  if (!s) { try { s = await SecuritySettings.create({ _id: 'security' }); } catch (e) { if (e.code !== 11000) throw e; s = await SecuritySettings.findById('security'); } }
  return s;
}
/** Two-step verification is on unless the emergency switch SECURITY_MFA_OFF=true is set on the server (lock-out recovery). */
async function mfaRequired() {
  if (process.env.SECURITY_MFA_OFF === 'true') return false;
  return Boolean((await getSecurity()).mfa.enabled);
}

module.exports = { getSecurity, mfaRequired };
