const mongoose = require('mongoose');

/**
 * HR-048: a biometric attendance device (fingerprint / face reader) at an office. Vendor-neutral: punches arrive by a CSV
 * export from the device software, or pushed by the device (or a small bridge) to POST /api/biometric/push with its own key.
 * The key itself is never stored – only its SHA-256 hash and the last four characters, so it can be recognised but not read.
 */
const schema = new mongoose.Schema(
  {
    deviceId: { type: String, required: true, unique: true }, // BD101
    name: { type: String, required: true, trim: true, maxlength: 80 },
    serial: { type: String, required: true, trim: true, maxlength: 60 },
    serialKey: { type: String, required: true, unique: true }, // upper-case serial: the same device cannot be registered twice
    office: { type: String, required: true, trim: true, maxlength: 80 },
    place: { type: String, trim: true, maxlength: 120, default: '' }, // e.g. "Reception, ground floor"
    vendor: { type: String, trim: true, maxlength: 60, default: '' }, // free text until the company confirms the model
    active: { type: Boolean, default: true },
    keyHash: { type: String, select: false },
    keyLast4: { type: String, default: '' },
    keyIssuedAt: Date,
    lastSeenAt: Date,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, createdByName: String,
  },
  { timestamps: true, collection: 'biometric_devices' }
);
module.exports = mongoose.model('BiometricDevice', schema);
