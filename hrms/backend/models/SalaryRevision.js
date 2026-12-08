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
    monthlyGross: { type: Number, min: 1, required: true },
    previousGross: Number,
    note: { type: String, maxlength: 300 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'salary_revisions' }
);
revSchema.index({ employee: 1, effectiveMonth: 1 }, { unique: true });

module.exports = mongoose.model('SalaryRevision', revSchema);
