const mongoose = require('mongoose');

/**
 * One month's payroll. Steps: 0 open → 1 attendance locked → 2 incentives confirmed → 3 HR review done (figures frozen into
 * PayrollEntry) → 4 Finance (Admin) approved → 5 salaries paid (payslips released). Never deleted.
 */
const ADJ_TYPES = ['Sales incentive', 'Performance bonus', 'Spot bonus', 'Arrears', 'Loss of pay (days)', 'TDS (entered by HR)'];
const schema = new mongoose.Schema(
  {
    month: { type: String, required: true, unique: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
    step: { type: Number, default: 0, min: 0, max: 5 },
    adjustments: [{
      employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
      type: { type: String, enum: ADJ_TYPES, required: true },
      amount: { type: Number, min: 0 }, // rupees (days for loss of pay)
      note: { type: String, maxlength: 200 },
      by: String, at: { type: Date, default: Date.now },
      source: String, // HR-085: 'projection' when HR accepted the tax projection's suggestion
    }],
    steps: [{ _id: false, step: Number, label: String, by: String, byId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, at: Date }],
    totals: { employees: Number, gross: Number, reimbursements: Number, pf: Number, pt: Number, tds: Number, lop: Number, loans: Number, net: Number },
    excluded: [{ _id: false, employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }, name: String, employeeId: String, reason: String }],
    paidOn: String,
    // salaries held back: left out of the bank file until released; a release after payment goes into a separate bank file
    holds: [{
      _id: false, employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
      reason: { type: String, maxlength: 300 }, by: String, at: Date,
      releasedAt: Date, releasedBy: String, releaseReason: { type: String, maxlength: 300 }, releasedAfterPayment: Boolean,
    }],
    startedBy: String,
  },
  { timestamps: true, collection: 'payroll_runs' }
);

module.exports = mongoose.model('PayrollRun', schema);
module.exports.ADJ_TYPES = ADJ_TYPES;
