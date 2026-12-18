const mongoose = require('mongoose');

/**
 * HR-048: every punch received from a device, kept as received (the raw log), with what happened to it:
 *   Applied    matched to an employee and written to that day's attendance
 *   Unmatched  the device user number is not linked to anyone yet (applied later when HR links it)
 *   Locked     the month's attendance is locked for payroll (not applied)
 *   Kept       the day was set by HR or a correction, which a device punch does not override
 * The same punch (device, user number, time) is stored once, so a re-sent file or push is harmless.
 */
const schema = new mongoose.Schema(
  {
    device: { type: mongoose.Schema.Types.ObjectId, ref: 'BiometricDevice', required: true, index: true },
    deviceUserId: { type: String, required: true, trim: true, maxlength: 30 },
    at: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/ }, // device local time, to the minute
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null, index: true },
    status: { type: String, enum: ['Applied', 'Unmatched', 'Locked', 'Kept'], default: 'Unmatched', index: true },
    note: { type: String, default: '' },
    via: { type: String, enum: ['Push', 'File'], required: true },
    importId: String,
  },
  { timestamps: true, collection: 'biometric_punches' }
);
schema.index({ device: 1, deviceUserId: 1, at: 1 }, { unique: true });
module.exports = mongoose.model('BiometricPunch', schema);
