const mongoose = require('mongoose');

/**
 * One login's own Microsoft 365 (Outlook) mailbox, connected through Microsoft's sign-in and consent.
 * Tokens are stored only encrypted (services/mail/crypto.js) and are never returned by any API.
 * Used only for emails that person writes in the HRMS; every automatic email goes from the official mailbox.
 */
const schema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    provider: { type: String, enum: ['microsoft'], default: 'microsoft' },
    address: { type: String, required: true, lowercase: true, trim: true, maxlength: 200 }, // verified = the login's own email
    displayName: { type: String, maxlength: 120, default: '' },
    tenantId: { type: String, maxlength: 60 },
    msUserId: { type: String, maxlength: 60 },
    refreshTokenEnc: { type: String, select: false },
    accessTokenEnc: { type: String, select: false },
    accessExpiresAt: { type: Date, default: null },
    status: { type: String, enum: ['connected', 'reconnect'], default: 'connected' }, // reconnect: Microsoft refused the refresh token
    connectedAt: { type: Date, default: Date.now },
    lastUsedAt: { type: Date, default: null },
  },
  { collection: 'mail_accounts', versionKey: false }
);

module.exports = mongoose.model('MailAccount', schema);
