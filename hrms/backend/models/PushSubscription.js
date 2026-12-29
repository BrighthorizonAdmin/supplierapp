const mongoose = require('mongoose');

/**
 * One browser or installed app (PWA) that may receive push notifications for one login.
 * The endpoint and keys are secrets of that device: they are never sent back to any client.
 * sid is the sign-in session that turned it on; ending that session (sign-out, sign out everywhere,
 * deactivation) deletes the subscription, so a signed-out device gets nothing more.
 */
const schema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sid: { type: String, index: true },
    endpoint: { type: String, required: true, unique: true, maxlength: 1000, select: false },
    endpointHash: { type: String, required: true, index: true }, // lets a browser recognise its own row without seeing the endpoint
    keys: { type: { p256dh: String, auth: String, _id: false }, select: false },
    label: { type: String, maxlength: 80, default: 'Browser' },
    createdAt: { type: Date, default: Date.now },
    lastOkAt: { type: Date, default: null },
    failures: { type: Number, default: 0 },
  },
  { collection: 'push_subscriptions', versionKey: false }
);

module.exports = mongoose.model('PushSubscription', schema);
