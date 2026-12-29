const mongoose = require('mongoose');

/** Delivery record of each push message to each device. Kept 90 days. Holds no message text and no device secrets. */
const schema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true }, // the login whose device it was
    device: { type: mongoose.Schema.Types.ObjectId, ref: 'PushSubscription' },
    notification: { type: mongoose.Schema.Types.ObjectId, ref: 'Notification', default: null },
    key: { type: String, index: true }, // same event for the same login (duplicate guard)
    category: { type: String, maxlength: 30 },
    status: { type: String, enum: ['sent', 'failed', 'expired'], required: true },
    error: { type: String, maxlength: 200, default: '' },
    at: { type: Date, default: Date.now },
  },
  { collection: 'push_logs', versionKey: false }
);
schema.index({ at: 1 }, { expireAfterSeconds: 90 * 86400 });

module.exports = mongoose.model('PushLog', schema);
