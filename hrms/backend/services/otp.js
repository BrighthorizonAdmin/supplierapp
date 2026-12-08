/**
 * 6-digit OTP challenges (used for password reset): create, resend and verify.
 * - Codes come from crypto.randomInt (cryptographically secure), 000000–999999.
 * - Only an HMAC-SHA256 of the code (keyed with OTP_SECRET and the challenge id) is stored.
 * - A code expires after OTP_TTL_SECONDS (default 300 = 5 minutes) and works once.
 * - At most 5 wrong guesses per code; a resend issues a new code and resets the counter,
 *   but resends are limited (OTP_MAX_SENDS, default 5) and spaced out (OTP_RESEND_COOLDOWN_SECONDS, default 30).
 */
const crypto = require('crypto');
const OtpChallenge = require('../models/OtpChallenge');
const { deliverCode } = require('./notify');

const TTL = () => (Number(process.env.OTP_TTL_SECONDS) || 300) * 1000;
const COOLDOWN = () => Math.min(Math.max(Number(process.env.OTP_RESEND_COOLDOWN_SECONDS) || 30, 30), 60) * 1000;
const MAX_SENDS = () => Number(process.env.OTP_MAX_SENDS) || 5;
const MAX_ATTEMPTS = 5;
const PURGE_AFTER = 60 * 60 * 1000; // MongoDB deletes the record 1 hour after it was created

const newCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');
const newId = () => crypto.randomBytes(16).toString('hex');
const hashCode = (challengeId, code) => crypto.createHmac('sha256', process.env.OTP_SECRET).update(`${challengeId}:${code}`).digest('hex');
const sha256 = v => crypto.createHash('sha256').update(v).digest('hex');
const sameHash = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const isSixDigits = v => typeof v === 'string' && /^\d{6}$/.test(v);

class OtpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    Object.assign(this, { status, code, extra });
  }
}

/** Public, non-sensitive description of a challenge for the browser */
function describe(ch) {
  const now = Date.now();
  return {
    challengeId: ch._id,
    channel: ch.channel,
    destination: ch.destination,
    expiresIn: Math.max(0, Math.round((ch.expiresAt - now) / 1000)),
    resendIn: Math.max(0, Math.round((ch.lastSentAt.getTime() + COOLDOWN() - now) / 1000)),
  };
}

/**
 * Creates a challenge and sends the code.
 * `to` is the real address (not stored); `destination` is the masked version shown to the user.
 * With user = null a decoy is created and nothing is sent (no account enumeration).
 * `sendInBackground` answers immediately and sends afterwards, so timing doesn't reveal whether the account exists.
 */
async function createChallenge({ purpose, user, channel, to, destination, ip, sendInBackground = false }) {
  const _id = newId();
  const code = newCode();
  const now = new Date();
  const ch = await OtpChallenge.create({
    _id, purpose, user: user ? user._id : null, channel, destination,
    codeHash: hashCode(_id, user ? code : newCode() + 'x'), // a decoy can never match
    expiresAt: new Date(now.getTime() + TTL()), lastSentAt: now, maxAttempts: MAX_ATTEMPTS, ip,
    purgeAt: new Date(now.getTime() + PURGE_AFTER),
  });
  if (user) {
    const send = deliverCode({ channel, to, code, purpose });
    if (sendInBackground) send.catch(() => {});
    else {
      try { await send; } catch (err) { await OtpChallenge.deleteOne({ _id }); throw err; }
    }
  }
  return ch;
}

/** Issues a new code for an existing challenge, respecting the cooldown and the resend limit. */
async function resendChallenge(challengeId, resolveRecipient) {
  const ch = await OtpChallenge.findById(challengeId);
  if (!ch || ch.consumedAt || ch.resetTokenHash) throw new OtpError(400, 'OTP_NOT_FOUND', 'This verification has ended. Please start again.');
  const wait = ch.lastSentAt.getTime() + COOLDOWN() - Date.now();
  if (wait > 0) throw new OtpError(429, 'OTP_COOLDOWN', `Please wait ${Math.ceil(wait / 1000)} seconds before requesting a new code.`, { retryAfter: Math.ceil(wait / 1000) });
  if (ch.sendCount >= MAX_SENDS()) throw new OtpError(429, 'OTP_SEND_LIMIT', 'Too many codes requested. Please start again later.');

  const code = newCode();
  const now = new Date();
  const updated = await OtpChallenge.findOneAndUpdate(
    { _id: ch._id, lastSentAt: ch.lastSentAt, consumedAt: null }, // guards against two resends at once
    { $set: { codeHash: hashCode(ch._id, ch.user ? code : newCode() + 'x'), expiresAt: new Date(now.getTime() + TTL()), lastSentAt: now, attempts: 0 }, $inc: { sendCount: 1 } },
    { new: true }
  );
  if (!updated) throw new OtpError(429, 'OTP_COOLDOWN', 'A new code was just sent. Please wait.', { retryAfter: COOLDOWN() / 1000 });
  if (updated.user) {
    const to = await resolveRecipient(updated);
    if (to) await deliverCode({ channel: updated.channel, to, code, purpose: updated.purpose });
  }
  return updated;
}

/**
 * Checks a code. On success the challenge is marked used (atomically, so it can never be reused)
 * and returned. On failure throws an OtpError with the right HTTP status.
 */
async function verifyChallenge(challengeId, code, purposes) {
  if (typeof code !== 'string' && typeof code !== 'number') throw new OtpError(400, 'OTP_FORMAT', 'Enter the 6-digit code.');
  code = String(code).trim();
  if (!/^\d+$/.test(code)) throw new OtpError(400, 'OTP_FORMAT', 'The code must contain digits only.');
  if (!isSixDigits(code)) throw new OtpError(400, 'OTP_FORMAT', `The code must be exactly 6 digits (you entered ${code.length}).`);
  if (typeof challengeId !== 'string' || !/^[a-f0-9]{32}$/.test(challengeId)) throw new OtpError(400, 'OTP_NOT_FOUND', 'This verification has ended. Please start again.');

  const ch = await OtpChallenge.findById(challengeId);
  if (!ch || !purposes.includes(ch.purpose)) throw new OtpError(400, 'OTP_NOT_FOUND', 'This verification has ended. Please start again.');
  if (ch.consumedAt) throw new OtpError(401, 'OTP_USED', 'This code has already been used. Please start again.');
  if (ch.attempts >= ch.maxAttempts) throw new OtpError(429, 'OTP_LOCKED', 'Too many incorrect attempts. Request a new code.');
  if (ch.expiresAt.getTime() <= Date.now()) throw new OtpError(401, 'OTP_EXPIRED', 'This code has expired. Request a new code.');

  // count the attempt first (atomically), then compare
  const counted = await OtpChallenge.findOneAndUpdate(
    { _id: ch._id, consumedAt: null, attempts: { $lt: ch.maxAttempts } },
    { $inc: { attempts: 1 } },
    { new: true }
  );
  if (!counted) throw new OtpError(429, 'OTP_LOCKED', 'Too many incorrect attempts. Request a new code.');

  if (!counted.user || !sameHash(counted.codeHash, hashCode(counted._id, code))) {
    const left = counted.maxAttempts - counted.attempts;
    if (left <= 0) throw new OtpError(429, 'OTP_LOCKED', 'Too many incorrect attempts. Request a new code.', { attemptsLeft: 0 });
    throw new OtpError(401, 'OTP_INVALID', `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} left.`, { attemptsLeft: left });
  }

  const used = await OtpChallenge.findOneAndUpdate({ _id: counted._id, consumedAt: null }, { $set: { consumedAt: new Date() } }, { new: true });
  if (!used) throw new OtpError(401, 'OTP_USED', 'This code has already been used. Please start again.');
  return used;
}

module.exports = { createChallenge, resendChallenge, verifyChallenge, describe, OtpError, sha256, newId };
