const mongoose = require('mongoose');

/**
 * An attendance correction (separate from CorrectionRequest, which is for profile fields).
 * Flow: Employee raises it → reporting manager approves or rejects → HR/Admin applies it to the attendance row.
 * A manager's decision never edits the attendance record itself.
 * A manager can also ask an employee to regularise a day (raisedBy = 'MANAGER', status 'Awaiting employee').
 */
const STATUSES = ['Pending', 'Manager approved', 'Applied', 'Rejected', 'Awaiting employee'];
const schema = new mongoose.Schema(
  {
    requestId: { type: String, required: true, unique: true }, // AC101
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    type: { type: String, required: true, enum: ['Missed check-out', 'Missed check-in', 'Marked absent but present', 'Wrong time', 'Regularisation'] },
    checkIn: { type: String, match: /^\d{2}:\d{2}$/ },
    checkOut: { type: String, match: /^\d{2}:\d{2}$/ },
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    raisedBy: { type: String, enum: ['EMPLOYEE', 'MANAGER'], default: 'EMPLOYEE' },
    status: { type: String, enum: STATUSES, default: 'Pending', index: true },
    managerDecision: { by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, at: Date, comment: { type: String, maxlength: 1000 } },
    hrDecision: { by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, at: Date, comment: { type: String, maxlength: 1000 } },
    history: [{ _id: false, at: { type: Date, default: Date.now }, by: String, action: String }],
  },
  { timestamps: true, collection: 'attendance_corrections' }
);
schema.index({ employee: 1, date: 1, status: 1 });

module.exports = mongoose.model('AttendanceCorrection', schema);
module.exports.STATUSES = STATUSES;
