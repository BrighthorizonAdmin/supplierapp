const mongoose = require('mongoose');

/**
 * Every email the HRMS hands to a provider (or decides not to send), one row per message.
 * status: queued (in the outbox), accepted (Microsoft or the SMTP server took it; delivery is NOT confirmed),
 * failed (refused, or retries used up), skipped (not sent on purpose: preference, allow-list, duplicate, not configured).
 * payload keeps the message only while it may still be retried; login codes are never stored.
 */
const who = { user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, name: { type: String, maxlength: 120, default: '' }, _id: false };
const schema = new mongoose.Schema(
  {
    emailId: { type: String, required: true, unique: true }, // EM-…
    event: { type: String, maxlength: 60, required: true }, // e.g. otp_login, leave_decided, compose
    category: { type: String, maxlength: 30, default: 'general' },
    official: { type: Boolean, default: true }, // sent from the official HR mailbox
    sender: { type: String, maxlength: 200, default: '' }, // the mailbox address it goes from
    provider: { type: String, enum: ['graph', 'smtp', 'console', 'none'], default: 'none' },
    to: { type: [String], default: [] },
    subject: { type: String, maxlength: 300, default: '' },
    composedBy: { type: who, default: () => ({}) }, // a person who wrote it (compose); empty for automatic emails
    approvedBy: { type: who, default: () => ({}) }, // if an approval step is used; empty otherwise
    status: { type: String, enum: ['queued', 'accepted', 'failed', 'skipped'], default: 'queued', index: true },
    reason: { type: String, maxlength: 300, default: '' },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 3 },
    nextAttemptAt: { type: Date, default: null, index: true },
    providerRef: { type: String, maxlength: 120, default: '' }, // Microsoft request-id or SMTP message id
    dedupeKey: { type: String, index: true },
    payload: { type: Object, select: false, default: null },
    createdAt: { type: Date, default: Date.now, index: true },
    acceptedAt: { type: Date, default: null },
    updatedAt: { type: Date, default: Date.now },
  },
  { collection: 'email_logs', versionKey: false }
);

module.exports = mongoose.model('EmailLog', schema);
