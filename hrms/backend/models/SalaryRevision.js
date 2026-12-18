const mongoose = require('mongoose');

/**
 * A pay change that payroll applies from its effective month. Past payroll runs are never edited:
 * payroll reads the revision when it calculates that month and later.
 */
const revSchema = new mongoose.Schema(
  {
    revisionId: { type: String, required: true, unique: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    effectiveMonth: { type: String, match: /^\d{4}-\d{2}$/, required: true },
    effectiveDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ }, // HR-080: a mid-month change; that month is pro-rated by calendar days
    monthlyGross: { type: Number, min: 1, required: true },
    previousGross: Number,
    note: { type: String, maxlength: 300 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'salary_revisions' }
);
// HR-080 (decided 16 Dec 2026): several revisions in one month are kept, one per date (a revision from the 1st has no effectiveDate)
revSchema.index({ employee: 1, effectiveMonth: 1, effectiveDate: 1 }, { unique: true });

module.exports = mongoose.model('SalaryRevision', revSchema);
