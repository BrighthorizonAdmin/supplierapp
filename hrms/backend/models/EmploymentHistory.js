const mongoose = require('mongoose');

/** Employment history: joining, promotions, transfers, reporting changes, salary revisions, bulk updates, exits. */
const historySchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    type: { type: String, required: true, trim: true, maxlength: 40 },
    detail: { type: String, trim: true, maxlength: 1000 },
    effectiveDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/, required: true }, // YYYY-MM-DD
    changes: [{ _id: false, field: String, from: String, to: String }],
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String, trim: true, maxlength: 100 },
    payRelated: { type: Boolean, default: false }, // mentions pay: amounts hidden from people without pay access
  },
  { timestamps: true, collection: 'employment_history' }
);

module.exports = mongoose.model('EmploymentHistory', historySchema);
