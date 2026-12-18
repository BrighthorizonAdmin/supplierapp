const mongoose = require('mongoose');

/** Overtime hours for one employee on one day: claimed by the employee, or recorded by their manager/HR. One decision. */
const schema = new mongoose.Schema(
  {
    otId: { type: String, required: true, unique: true }, // OT101
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    hours: { type: Number, required: true, min: 0.5, max: 12 }, // up to 6 on a working day, 12 on a weekly off or holiday
    // HRM-005: work on a weekly off or holiday is never paid; on approval it earns comp-off instead (0 = ordinary paid overtime)
    compDays: { type: Number, min: 0, max: 1 }, compExpires: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    reason: { type: String, required: true, maxlength: 500 },
    source: { type: String, enum: ['Claim', 'Recorded'], default: 'Claim' },
    status: { type: String, enum: ['Pending', 'Approved', 'Rejected'], default: 'Pending', index: true },
    raisedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, raisedByName: String,
    decision: { by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, at: Date, comment: String },
  },
  { timestamps: true, collection: 'overtime' }
);
// one open or approved claim per person per day
schema.index({ employee: 1, date: 1 }, { unique: true, partialFilterExpression: { status: { $in: ['Pending', 'Approved'] } } });

module.exports = mongoose.model('Overtime', schema);
