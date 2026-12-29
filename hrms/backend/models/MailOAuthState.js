const mongoose = require('mongoose');

/** A Microsoft sign-in in progress (state + PKCE verifier). Single use; MongoDB deletes it after 10 minutes. */
const schema = new mongoose.Schema(
  {
    _id: { type: String }, // the random "state" sent to Microsoft
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    verifier: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { collection: 'mail_oauth_states', versionKey: false }
);
schema.index({ createdAt: 1 }, { expireAfterSeconds: 600 });

module.exports = mongoose.model('MailOAuthState', schema);
