const mongoose = require('mongoose');

/** An Admin confirming that a login's access (role, status) is still right. One row per review; never changed. */
const schema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    role: String, roles: [String], isActive: Boolean,
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    reviewedByName: String,
    note: { type: String, maxlength: 300 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'access_reviews' }
);
schema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('AccessReview', schema);
