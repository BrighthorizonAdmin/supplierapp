const mongoose = require('mongoose');

/**
 * Message IDs already handled by the Meta (WhatsApp) webhook.
 * Meta can deliver the same message more than once; this keeps every message to one lead / one timeline line.
 * Entries are removed automatically after 30 days.
 */
const metaWebhookEventSchema = new mongoose.Schema({
  msgId: { type: String, required: true, unique: true, trim: true },
  kind: { type: String, trim: true, default: 'whatsapp' },
  lead: { type: mongoose.Schema.Types.ObjectId, ref: 'CrmLead' },
  createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 30 },
});

module.exports = mongoose.model('MetaWebhookEvent', metaWebhookEventSchema);
