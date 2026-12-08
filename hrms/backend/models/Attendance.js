const mongoose = require('mongoose');

/**
 * One row per employee per day (collection "attendance").
 * Written only by HR/Admin (or by the employee's own punch); managers can read their team's rows but never change them.
 * Records are never deleted: a correction approved by HR updates the row and keeps the old values in `revisions`.
 */
const STATUSES = ['Present', 'Absent', 'Late', 'On leave', 'Half day', 'Holiday', 'Weekly off'];
const attSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // YYYY-MM-DD (office local date)
    checkIn: { type: String, match: /^\d{2}:\d{2}$/ },
    checkOut: { type: String, match: /^\d{2}:\d{2}$/ },
    status: { type: String, enum: STATUSES, required: true },
    workedMinutes: { type: Number, min: 0, default: 0 },
    breaks: [{ _id: false, start: String, end: String }], // breaks taken during the day (punch)
    breakMinutes: { type: Number, min: 0, default: 0 },
    source: { type: String, enum: ['Punch', 'Biometric', 'HR entry', 'Correction'], default: 'Punch' },
    revisions: [{ _id: false, at: Date, by: String, checkIn: String, checkOut: String, status: String, reason: String }],
  },
  { timestamps: true, collection: 'attendance' }
);
attSchema.index({ employee: 1, date: 1 }, { unique: true });
attSchema.index({ date: 1, status: 1 });

module.exports = mongoose.model('Attendance', attSchema);
module.exports.STATUSES = STATUSES;
