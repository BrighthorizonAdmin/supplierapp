const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const User = require('../models/User');
const Session = require('../models/Session');
const OtpChallenge = require('../models/OtpChallenge');
const { createChallenge, resendChallenge, verifyChallenge, describe, OtpError, sha256 } = require('../services/otp');
const { canDeliver, DeliveryUnavailableError, DeliveryFailedError } = require('../services/notify');
const { checkSignIn } = require('../services/loginRules');
const { COOKIE_NAME, startSession, clearAuthCookie, sidFromToken, revokeSession, revokeAllForUser } = require('../services/session');
const { isEmail, normalizeMobile, maskEmail, maskMobile, passwordProblem } = require('../utils/contact');
const { mfaRequired } = require('../services/security');
const SecuritySettings = require('../models/SecuritySettings');

const INVALID_CREDENTIALS = 'Invalid email or password';
const NO_ROLE = 'Your account has no valid role, so it cannot be used. Contact your HR administrator.';
/** 403 for an account whose stored role cannot be read; the server log says how to repair it. */
function refuseNoRole(res, user) {
  console.error(`Sign-in refused for user ${user._id}: the role stored in MongoDB is not valid. Check with: npm run migrate:roles`);
  return res.status(403).json({ success: false, code: 'INVALID_ROLE', message: NO_ROLE });
}
const RESET_TOKEN_TTL = 10 * 60 * 1000;

// Compared against when the email does not exist, so a wrong email takes as long as a wrong
// password and response times do not reveal which emails are registered.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 12);

/** Turns service errors into JSON responses with the right status code. */
function sendError(res, next, err) {
  if (err instanceof OtpError) return res.status(err.status).json({ success: false, code: err.code, message: err.message, ...err.extra });
  if (err instanceof DeliveryUnavailableError) return res.status(503).json({ success: false, code: 'DELIVERY_NOT_CONFIGURED', message: 'Reset codes cannot be sent yet: no email or SMS provider is configured on the server.' });
  if (err instanceof DeliveryFailedError) return res.status(502).json({ success: false, code: 'DELIVERY_FAILED', message: 'We could not send the code. Please try again in a moment.' });
  return next(err);
}

/* ───────────── sign-in ───────────── */

/** POST /api/auth/login  { email, password, remember? } → session cookie + token */
async function login(req, res, next) {
  try {
    const { email, password, remember } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required' });
    }

    const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+password');
    const passwordOk = await bcrypt.compare(password, user ? user.password : DUMMY_HASH);
    if (!user || !passwordOk) return res.status(401).json({ success: false, message: INVALID_CREDENTIALS });

    // Checked only after the password, so it reveals nothing to someone who doesn't know it
    if (!user.isActive) return res.status(403).json({ success: false, message: 'Your account is deactivated. Contact your HR administrator.' });

    if (!user.hasValidRole()) return refuseNoRole(res, user);
    // this person's login hours and trusted devices (Users & access); refusals are audit-logged
    const rule = await checkSignIn(req, res, user);
    if (rule) return res.status(403).json({ success: false, code: 'SIGNIN_RESTRICTED', message: rule });

    // Two-step verification: a 6-digit code to the account's email; no session until it is checked
    if (await mfaRequired(user)) {
      const ch = await createChallenge({ purpose: 'login', user, channel: 'email', to: user.email, destination: maskEmail(user.email), ip: req.ip });
      return res.status(200).json({ success: true, mfaRequired: true, message: `Enter the 6-digit code sent to ${ch.destination}`, challenge: describe(ch) });
    }
    const token = await startSession(req, res, user, { remember });
    return res.status(200).json({ success: true, message: 'Login successful', token, user: user.toSafeObject() });
  } catch (err) {
    return sendError(res, next, err);
  }
}

/** POST /api/auth/login/verify  { challengeId, otp, remember? } – second step of sign-in when two-step verification is on */
async function verifyLogin(req, res, next) {
  try {
    const { challengeId, otp, remember } = req.body || {};
    const ch = await verifyChallenge(challengeId, otp, ['login']);
    const user = await User.findById(ch.user);
    if (!user) return res.status(401).json({ success: false, message: INVALID_CREDENTIALS });
    if (!user.isActive) return res.status(403).json({ success: false, message: 'Your account is deactivated. Contact your HR administrator.' });
    if (!user.hasValidRole()) return refuseNoRole(res, user);
    const rule = await checkSignIn(req, res, user);
    if (rule) return res.status(403).json({ success: false, code: 'SIGNIN_RESTRICTED', message: rule });
    const token = await startSession(req, res, user, { remember, method: 'password+email code' });
    return res.status(200).json({ success: true, message: 'Login successful', token, user: user.toSafeObject() });
  } catch (err) {
    return sendError(res, next, err);
  }
}

/** POST /api/auth/login/resend  { challengeId } */
async function resendLoginCode(req, res, next) {
  try {
    const ch = await resendChallenge((req.body || {}).challengeId, async c => { const u = await User.findById(c.user, 'email isActive'); return u && u.isActive ? u.email : null; });
    if (ch.purpose !== 'login') return res.status(400).json({ success: false, message: 'This verification has ended. Please start again.' });
    return res.status(200).json({ success: true, message: `A new code was sent to ${ch.destination}`, challenge: describe(ch) });
  } catch (err) {
    return sendError(res, next, err);
  }
}

/**
 * POST /api/auth/switch-role  { role }  (protected)
 * Only for accounts that have more than one role in MongoDB (allowedRoles), e.g. the tester account.
 * The requested role must be one of the roles stored for this user; anything else is 403.
 */
async function switchRole(req, res, next) {
  try {
    const role = req.body && req.body.role;
    const roles = req.user.availableRoles();
    if (roles.length < 2) return res.status(403).json({ success: false, message: 'This account has a single role and cannot switch.' });
    if (!roles.includes(role)) return res.status(403).json({ success: false, message: `This account cannot use the role ${typeof role === 'string' ? role : '(none)'}.` });
    await Session.updateOne({ _id: req.session._id }, { $set: { activeRole: role } });
    return res.status(200).json({ success: true, message: `Now using the ${role} role`, user: req.user.toSafeObject(role) });
  } catch (err) {
    return next(err);
  }
}

/* ───────────── forgot password (6-digit code by email or SMS) ───────────── */

/** POST /api/auth/password/forgot  { identifier }  (registered email or mobile) */
async function forgotPassword(req, res, next) {
  try {
    const raw = String((req.body && (req.body.identifier || req.body.email || req.body.mobile)) || '').trim();
    let channel, query, to, destination;
    if (isEmail(raw)) { channel = 'email'; to = raw.toLowerCase(); query = { email: to }; destination = maskEmail(to); }
    else {
      const m = normalizeMobile(raw);
      if (!m) return res.status(400).json({ success: false, message: 'Enter your registered work email or mobile number.' });
      channel = 'sms'; to = m; query = { mobile: m }; destination = maskMobile(m);
    }
    if (!canDeliver(channel)) {
      return res.status(503).json({ success: false, code: 'DELIVERY_NOT_CONFIGURED', message: `Password reset by ${channel === 'email' ? 'email' : 'SMS'} is not available yet: no ${channel === 'email' ? 'email' : 'SMS'} provider is configured on the server.` });
    }
    const user = await User.findOne({ ...query, isActive: true });
    // Unknown accounts get a decoy: same answer, nothing sent, can never verify
    const ch = await createChallenge({ purpose: 'password_reset', user, channel, to, destination, ip: req.ip, sendInBackground: true });
    return res.status(200).json({ success: true, message: `If an account matches, we sent a 6-digit code to ${destination}.`, ...describe(ch) });
  } catch (err) {
    return sendError(res, next, err);
  }
}

const recipientOf = async ch => {
  const u = await User.findById(ch.user);
  if (!u || !u.isActive) return null;
  return ch.channel === 'email' ? u.email : u.mobile;
};

/** POST /api/auth/password/resend  { challengeId } */
async function resendResetCode(req, res, next) {
  try {
    const challengeId = req.body && req.body.challengeId;
    if (typeof challengeId !== 'string' || !/^[a-f0-9]{32}$/.test(challengeId)) throw new OtpError(400, 'OTP_NOT_FOUND', 'This reset has ended. Please start again.');
    const ch = await resendChallenge(challengeId, recipientOf);
    return res.status(200).json({ success: true, message: `A new code was sent to ${ch.destination}.`, ...describe(ch) });
  } catch (err) {
    return sendError(res, next, err);
  }
}

/** POST /api/auth/password/verify  { challengeId, otp } → one-time reset token (10 minutes) */
async function verifyResetOtp(req, res, next) {
  try {
    const ch = await verifyChallenge(req.body && req.body.challengeId, req.body && req.body.otp, ['password_reset']);
    const resetToken = crypto.randomBytes(32).toString('base64url');
    await OtpChallenge.updateOne({ _id: ch._id }, { $set: { resetTokenHash: sha256(resetToken), resetTokenExpiresAt: new Date(Date.now() + RESET_TOKEN_TTL) } });
    return res.status(200).json({ success: true, message: 'Code verified. Choose a new password.', resetToken, expiresIn: RESET_TOKEN_TTL / 1000 });
  } catch (err) {
    return sendError(res, next, err);
  }
}

/** POST /api/auth/password/reset  { resetToken, password, confirmPassword } */
async function resetPassword(req, res, next) {
  try {
    const { resetToken, password, confirmPassword } = req.body || {};
    if (typeof resetToken !== 'string' || !resetToken) return res.status(400).json({ success: false, message: 'Your reset session has expired. Please start again.' });
    const problem = passwordProblem(password);
    if (problem) return res.status(400).json({ success: false, code: 'WEAK_PASSWORD', message: problem });
    if (password !== confirmPassword) return res.status(400).json({ success: false, code: 'PASSWORD_MISMATCH', message: 'The two passwords do not match.' });

    // Claim the token atomically so it can be used only once
    const ch = await OtpChallenge.findOneAndUpdate(
      { resetTokenHash: sha256(resetToken), purpose: 'password_reset', resetCompletedAt: null, resetTokenExpiresAt: { $gt: new Date() } },
      { $set: { resetCompletedAt: new Date() } },
      { new: true }
    );
    if (!ch) return res.status(400).json({ success: false, message: 'Your reset session has expired or was already used. Please start again.' });

    const user = await User.findById(ch.user).select('+password');
    if (!user || !user.isActive) return res.status(400).json({ success: false, message: 'Your reset session has expired. Please start again.' });
    if (await bcrypt.compare(password, user.password)) {
      await OtpChallenge.updateOne({ _id: ch._id }, { $set: { resetCompletedAt: null } }); // let them pick another one
      return res.status(400).json({ success: false, code: 'PASSWORD_REUSED', message: 'Choose a password different from your current one.' });
    }

    user.password = password; // hashed by the pre-save hook
    await user.save();
    await revokeAllForUser(user._id, 'password_reset'); // signs the user out on every device
    clearAuthCookie(res);
    return res.status(200).json({ success: true, message: 'Password updated. Sign in with your new password.' });
  } catch (err) {
    return sendError(res, next, err);
  }
}

/* ───────────── session ───────────── */

/** POST /api/auth/logout — revokes the server-side session, then clears the cookie */
async function logout(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : req.cookies[COOKIE_NAME];
    const sid = token && sidFromToken(token);
    if (sid) await revokeSession(sid, 'logout');
    clearAuthCookie(res);
    return res.status(200).json({ success: true, message: 'Logged out' });
  } catch (err) {
    return next(err);
  }
}

/** GET /api/auth/me  (protected) — the user with the role active in this session */
async function me(req, res, next) {
  try {
    const s = await SecuritySettings.findById('security', 'moduleOff sessionIdleMinutes').lean();
    const off = ((s && s.moduleOff) || []).filter(x => x.endsWith(':' + req.role)).map(x => x.split(':')[0]);
    return res.status(200).json({ success: true, user: req.user.toSafeObject(req.role), modulesOff: req.role === 'ADMIN' ? [] : off, screensOff: req.role === 'ADMIN' ? [] : ((req.user.restrictions && req.user.restrictions.screensOff) || []), sessionIdleMinutes: (s && s.sessionIdleMinutes) || 30 });
  } catch (err) { return next(err); }
}

module.exports = { verifyLogin, resendLoginCode, login, switchRole, forgotPassword, resendResetCode, verifyResetOtp, resetPassword, logout, me };
