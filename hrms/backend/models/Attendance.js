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
    earlyMinutes: { type: Number, min: 0, default: 0 }, // HR-049: minutes before the shift end at check-out
    overBreakMinutes: { type: Number, min: 0, default: 0 }, // HR-068: break minutes beyond the shift's break allowance (a flag only)
    source: { type: String, enum: ['Punch', 'Biometric', 'HR entry', 'Correction'], default: 'Punch' },
    // HRM-008 / HR-045: where the punch was made (from the browser or app); `error` says why it could not be captured
    // decided 26 Dec 2026: distance (metres) to the person's office and whether it was within the office radius, for Office check-ins
    inLocation: { _id: false, lat: Number, lng: Number, accuracy: Number, error: String, distance: Number, atOffice: Boolean },
    outLocation: { _id: false, lat: Number, lng: Number, accuracy: Number, error: String, distance: Number, atOffice: Boolean },
    // decided 26 Dec 2026: the type the employee chose at check-in (missing on older records). Only HR / Admin change it later.
    mode: { type: String, enum: ['Office', 'Field'] },
    revisions: [{ _id: false, at: Date, by: String, checkIn: String, checkOut: String, status: String, reason: String, lockOverride: String, modeFrom: String, modeTo: String }],
    // HR-051: Admin changed this day after it was locked; payroll settles the difference as an arrears adjustment
    arrears: { _id: false, open: Boolean, at: Date, by: String, reason: String, lock: String, settledAt: Date, settledBy: String, note: String },
  },
  { timestamps: true, collection: 'attendance' }
);
attSchema.index({ employee: 1, date: 1 }, { unique: true });
attSchema.index({ date: 1, status: 1 });
attSchema.index({ 'arrears.open': 1 }, { sparse: true });

module.exports = mongoose.model('Attendance', attSchema);
module.exports.STATUSES = STATUSES;
