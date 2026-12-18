const mongoose = require('mongoose');

/** HR-048: who an enrolled user number on a device is. One person per user number on a device, and one number per person on it. */
const schema = new mongoose.Schema(
  {
    device: { type: mongoose.Schema.Types.ObjectId, ref: 'BiometricDevice', required: true },
    deviceUserId: { type: String, required: true, trim: true, maxlength: 30 },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    by: String,
  },
  { timestamps: true, collection: 'biometric_users' }
);
schema.index({ device: 1, deviceUserId: 1 }, { unique: true });
schema.index({ device: 1, employee: 1 }, { unique: true });
module.exports = mongoose.model('BiometricUser', schema);
