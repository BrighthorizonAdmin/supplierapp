const mongoose = require('mongoose');

/** An in-app notification for one login (the bell). Old ones are removed automatically after 180 days. */
const schema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    icon: { type: String, default: 'bell', maxlength: 40 },
    text: { type: String, required: true, maxlength: 300 },
    link: { type: String, maxlength: 80, default: '' }, // a screen of the app, e.g. hr-leave
    readAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { collection: 'notifications', versionKey: false }
);
schema.index({ user: 1, createdAt: -1 });
schema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 86400 });

module.exports = mongoose.model('Notification', schema);
