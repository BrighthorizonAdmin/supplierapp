const mongoose = require('mongoose');

/** A salary advance or personal loan. EMIs are deducted in payroll from the start month; the balance is what paid payroll has not yet recovered. */
const schema = new mongoose.Schema(
  {
    loanId: { type: String, required: true, unique: true }, // LN101
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    type: { type: String, enum: ['Salary advance', 'Personal loan'], required: true },
    amount: { type: Number, required: true, min: 1000 },
    emi: { type: Number, required: true, min: 1 },
    startMonth: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
    purpose: { type: String, maxlength: 200, default: '' },
    status: { type: String, enum: ['Active', 'Closed'], default: 'Active', index: true },
    // HR-076 (decided 16 Dec 2026): EMI changes from a month, months without an EMI, and repayment outside payroll (early closure)
    emiChanges: [{ _id: false, fromMonth: { type: String, match: /^\d{4}-(0[1-9]|1[0-2])$/ }, emi: { type: Number, min: 1 }, reason: String, by: String, at: Date }],
    pauses: [{ _id: false, month: { type: String, match: /^\d{4}-(0[1-9]|1[0-2])$/ }, reason: String, by: String, at: Date }],
    repayments: [{ _id: false, amount: { type: Number, min: 1 }, date: String, reason: String, by: String, at: Date }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    createdByName: String,
  },
  { timestamps: true, collection: 'loans' }
);

module.exports = mongoose.model('Loan', schema);
