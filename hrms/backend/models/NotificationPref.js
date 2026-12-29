const mongoose = require('mongoose');

/**
 * What one login wants to receive. Everything is on unless switched off here.
 * Essential categories (security, official HR) cannot be switched off: the server ignores them in these lists.
 */
const schema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    pushEnabled: { type: Boolean, default: true }, // all devices of this login
    inAppOff: { type: [String], default: [] }, // categories not shown in the bell
    pushOff: { type: [String], default: [] }, // categories not pushed to devices
    emailOff: { type: [String], default: [] }, // email categories switched off (services/mail/events.js); essential ones are ignored
    updatedAt: { type: Date, default: Date.now },
  },
  { collection: 'notification_prefs', versionKey: false }
);

module.exports = mongoose.model('NotificationPref', schema);
