const mongoose = require('mongoose');
const { ROLES } = require('./User');

/**
 * A signed-in session. Every JWT carries its session id (sid), and protected requests check
 * that the session still exists and is not revoked. This is what makes logout and
 * "sign out everywhere after a password reset" take effect immediately.
 * MongoDB deletes expired sessions automatically (TTL index on expiresAt).
 */
const sessionSchema = new mongoose.Schema(
  {
    _id: { type: String }, // random session id, stored in the JWT as "sid"
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    method: { type: String, default: 'password' },
    // For accounts with several roles (tester): the role chosen for this session. Always re-checked
    // against the user's roles in MongoDB on every request.
    activeRole: { type: String, enum: [...ROLES, null], default: null },
    ip: String,
    userAgent: String,
    deviceId: String, // services/loginRules.js device id (cookie or X-Device-Id)
    expiresAt: { type: Date, required: true },
    lastSeenAt: { type: Date, default: null }, // last request (updated at most once a minute); used for the inactivity sign-out
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: null },
  },
  { timestamps: true, collection: 'sessions', versionKey: false }
);

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('Session', sessionSchema);
