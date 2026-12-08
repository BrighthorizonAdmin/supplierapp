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
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    createdByName: String,
  },
  { timestamps: true, collection: 'loans' }
);

module.exports = mongoose.model('Loan', schema);
