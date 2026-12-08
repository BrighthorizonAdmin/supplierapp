const mongoose = require('mongoose');

/** The leave policy (one document): days a year, days used before the system started, carry-forward and when a document is needed. */
const schema = new mongoose.Schema(
  {
    _id: { type: String, default: 'leave' },
    policy: [{ _id: false, type: { type: String, required: true }, days: { type: Number, min: 0, max: 365 }, base: { type: Number, min: 0, default: 0 }, carry: { type: Number, min: 0, default: 0 }, docAfter: { type: Number, min: 0, default: 0 } }],
    updatedBy: String,
  },
  { timestamps: true, collection: 'leave_settings' }
);
module.exports = mongoose.model('LeaveSettings', schema);
