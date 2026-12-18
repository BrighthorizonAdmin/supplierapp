const mongoose = require('mongoose');

/** The leave policy (one document): days a year, days used before the system started, carry-forward and when a document is needed. */
const schema = new mongoose.Schema(
  {
    _id: { type: String, default: 'leave' },
    policy: [{ _id: false, type: { type: String, required: true }, days: { type: Number, min: 0, max: 365 }, base: { type: Number, min: 0, default: 0 }, carry: { type: Number, min: 0, default: 0 }, docAfter: { type: Number, min: 0, default: 0 },
      // HRM-005 / HR-065: how the quota is credited, whether half days are allowed, and types HR added (custom) or switched off
      credit: { type: String, enum: ['Yearly', 'Monthly'], default: 'Yearly' }, halfDay: { type: Boolean, default: true }, custom: { type: Boolean, default: false }, active: { type: Boolean, default: true }, expires: { type: Number, min: 1, max: 365 } }], // expires: days a comp-off can be used after the day worked
    updatedBy: String,
  },
  { timestamps: true, collection: 'leave_settings' }
);
module.exports = mongoose.model('LeaveSettings', schema);
