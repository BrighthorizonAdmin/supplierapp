const mongoose = require('mongoose');

/** One employee's frozen pay for a month, written when HR review is completed. Never edited afterwards; this is the payslip. */
const line = new mongoose.Schema({ label: String, amount: Number, kind: String, loan: { type: mongoose.Schema.Types.ObjectId, ref: 'Loan' } }, { _id: false });
const schema = new mongoose.Schema(
  {
    run: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollRun', required: true },
    month: { type: String, required: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    employeeId: String, name: String, designation: String, department: String, office: String, state: String, dateOfJoining: String,
    daysInMonth: Number, paidDays: Number, lopDays: Number, monthlyGross: Number,
    earnings: [line], deductions: [line],
    gross: Number, reimbursements: Number, totalDeductions: Number, net: Number,
    notes: [String],
    employer: { esi: { type: Number, default: 0 } }, // employer contributions (not on the payslip; in the journal)
    absenceDates: [String], // dates counted as unauthorised absence (loss of pay)
    overtimeHours: { type: Number, default: 0 },
    lopParts: { leave: Number, leaveIds: [String], absence: Number, manual: Number, notEmployed: Number }, // HR-061
  },
  { timestamps: true, collection: 'payroll_entries' }
);
schema.index({ run: 1, employee: 1 }, { unique: true });
schema.index({ month: 1, employee: 1 });

module.exports = mongoose.model('PayrollEntry', schema);
