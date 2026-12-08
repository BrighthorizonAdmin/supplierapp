const mongoose = require('mongoose');

/**
 * One password-reset code in progress.
 * The code itself is never stored: only an HMAC-SHA256 hash of it.
 * Records are deleted automatically by MongoDB one hour after creation (TTL index on purgeAt).
 */
const otpChallengeSchema = new mongoose.Schema(
  {
    _id: { type: String }, // random 128-bit id, not guessable
    purpose: { type: String, enum: ['password_reset', 'login', 'mfa_test'], required: true },
    // null for a decoy challenge (unknown email/mobile), so responses don't reveal who is registered
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    channel: { type: String, enum: ['email', 'sms'], required: true },
    destination: { type: String, required: true }, // masked, for display only, e.g. a***@buvvas.com
    codeHash: { type: String, required: true },
    expiresAt: { type: Date, required: true }, // the code stops working at this time (5 minutes)
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    sendCount: { type: Number, default: 1 },
    lastSentAt: { type: Date, required: true },
    consumedAt: { type: Date, default: null }, // set once the code is used; it can never be used again
    // password reset only: a one-time token issued after the code is verified
    resetTokenHash: { type: String, default: null },
    resetTokenExpiresAt: { type: Date, default: null },
    resetCompletedAt: { type: Date, default: null },
    ip: String,
    purgeAt: { type: Date, required: true },
  },
  { timestamps: true, collection: 'otp_challenges', versionKey: false }
);

otpChallengeSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });
otpChallengeSchema.index({ resetTokenHash: 1 }, { sparse: true });

module.exports = mongoose.model('OtpChallenge', otpChallengeSchema);
