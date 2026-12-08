const mongoose = require('mongoose');

/**
 * Which shift an employee works from a date onwards. The shift on any day is the latest assignment whose `from` is on or
 * before that day, so the history is never rewritten: a change adds a row. One row per employee per start date
 * (assigning again on the same date replaces that day's choice), which makes repeated requests harmless.
 */
const schema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    shiftId: { type: String, required: true, match: /^S\d{1,4}$/ },
    from: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    source: { type: String, enum: ['Baseline', 'Individual', 'Team', 'Change request'], required: true },
    reason: { type: String, maxlength: 300 },
    requestId: String, // the shift change request that caused it
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: String,
  },
  { timestamps: true, collection: 'shift_assignments' }
);
schema.index({ employee: 1, from: 1 }, { unique: true });

module.exports = mongoose.model('ShiftAssignment', schema);
