const mongoose = require('mongoose');

/**
 * A leave request with the two-step approval: reporting manager first, then HR (final).
 * The manager's approval moves it to 'Manager approved' only. It becomes 'Approved' when HR/Admin gives the final approval.
 * Requests are never deleted: cancelling or rejecting only changes the status.
 */
const TYPES = ['Casual leave', 'Sick leave', 'Earned leave', 'Comp-off', 'Maternity leave', 'Paternity leave', 'Loss of pay', 'Optional holiday'];
const STATUSES = ['Pending', 'Manager approved', 'Approved', 'Rejected', 'Cancelled'];
const decision = { by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, at: Date, comment: { type: String, maxlength: 1000 } };
const schema = new mongoose.Schema(
  {
    requestId: { type: String, required: true, unique: true }, // LV101
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    type: { type: String, required: true, maxlength: 60 }, // one of TYPES or a type in the leave policy (checked when applying, HR-065)
    from: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    to: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    days: { type: Number, required: true, min: 0.5 },
    halfDay: { type: Boolean, default: false },
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    status: { type: String, enum: STATUSES, default: 'Pending', index: true },
    managerDecision: { ...decision, outcome: { type: String, enum: ['Approved', 'Rejected'] }, onBehalfOf: String }, // HR-059: a delegate's step names who they stood in for
    hrDecision: { ...decision, outcome: { type: String, enum: ['Approved', 'Rejected'] } },
    attachment: { storageName: String, originalName: String, mimeType: String, size: Number, sha256: String },
    cancelledBy: String, cancelReason: String,
    history: [{ _id: false, at: { type: Date, default: Date.now }, by: String, action: String }],
    recordedBy: String, // HR-057: recorded by HR/Admin for the employee (already approved)
    // HR-057: approved on days locked for payroll; payroll settles the difference as an arrears adjustment
    arrears: { _id: false, open: Boolean, at: Date, by: String, reason: String, lock: String, settledAt: Date, settledBy: String, note: String },
  },
  { timestamps: true, collection: 'leave_requests' }
);
schema.index({ employee: 1, from: 1, to: 1 });

module.exports = mongoose.model('LeaveRequest', schema);
module.exports.TYPES = TYPES;
module.exports.STATUSES = STATUSES;
