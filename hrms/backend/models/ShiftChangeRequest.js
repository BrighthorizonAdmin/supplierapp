const mongoose = require('mongoose');

/** A request to move an employee to another shift from a date. HR or Admin approves it; approval adds a ShiftAssignment. */
const STATUSES = ['Pending', 'Approved', 'Rejected', 'Cancelled'];
const schema = new mongoose.Schema(
  {
    requestId: { type: String, required: true, unique: true }, // SC101
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    fromShiftId: String,
    toShiftId: { type: String, required: true },
    from: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    reason: { type: String, required: true, maxlength: 500 },
    status: { type: String, enum: STATUSES, default: 'Pending', index: true },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    requestedByName: String,
    decision: { by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, at: Date, comment: { type: String, maxlength: 500 } },
    history: [{ _id: false, at: { type: Date, default: Date.now }, by: String, action: String }],
  },
  { timestamps: true, collection: 'shift_change_requests' }
);
// at most one open request per employee and start date
schema.index({ employee: 1, from: 1 }, { unique: true, partialFilterExpression: { status: 'Pending' } });

module.exports = mongoose.model('ShiftChangeRequest', schema);
module.exports.STATUSES = STATUSES;
