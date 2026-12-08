const mongoose = require('mongoose');

/** A request by an employee to correct a restricted field. The record changes only when HR or Admin approves. */
const corrSchema = new mongoose.Schema(
  {
    requestId: { type: String, required: true, unique: true }, // PC3
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    field: { type: String, required: true, enum: ['bank', 'ifsc', 'pan', 'uan', 'dob'] },
    label: String,
    oldValue: String, // encrypted
    newValue: { type: String, required: true }, // encrypted
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    proof: { storageName: String, originalName: String, mimeType: String, size: Number, sha256: String },
    status: { type: String, enum: ['Pending', 'Approved', 'Rejected'], default: 'Pending', index: true },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    decidedByName: String,
    decidedAt: Date,
    rejectReason: { type: String, maxlength: 1000 },
    history: [{ _id: false, at: { type: Date, default: Date.now }, by: String, action: String }],
  },
  { timestamps: true, collection: 'correction_requests' }
);

module.exports = mongoose.model('CorrectionRequest', corrSchema);
