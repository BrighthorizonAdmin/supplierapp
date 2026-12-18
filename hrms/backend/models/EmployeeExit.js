const mongoose = require('mongoose');

/** Exit (resignation, termination and so on) with its checklist. The employee record is kept; only its status changes. */
const exitSchema = new mongoose.Schema(
  {
    exitId: { type: String, required: true, unique: true }, // EX2
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    type: { type: String, enum: ['Resignation', 'Termination', 'Retirement', 'End of contract', 'Absconding'], required: true },
    resignationDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/, required: true },
    lastWorkingDay: { type: String, match: /^\d{4}-\d{2}-\d{2}$/, required: true },
    reason: { type: String, trim: true, maxlength: 1000, required: true },
    rehire: { type: String, enum: ['Yes', 'No'] }, // HR-042: no default – HR decides (exit form, or when approving a resignation)
    status: { type: String, enum: ['Pending approval', 'Serving notice', 'Completed', 'Rejected', 'Withdrawn'], default: 'Serving notice', index: true },
    checklist: [{ _id: false, t: String, done: Boolean }],
    // HR-087: amt below zero = the leaver owes the company. lines / estimate: the working saved with the amount; reason when
    // the amount differs from the estimate; previous: earlier saves
    fnf: {
      status: { type: String, default: 'Not started' }, amt: { type: Number, default: 0 },
      lines: mongoose.Schema.Types.Mixed, estimate: Number, reason: String, by: String, at: Date, paidBy: String, paidAt: Date, closedLoans: [String],
      previous: [{ _id: false, status: String, amt: Number, estimate: Number, reason: String, by: String, at: Date }],
    },
    hist: [String],
    loginDisabled: { type: Boolean, default: false },
    completedAt: Date,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'employee_exits' }
);

module.exports = mongoose.model('EmployeeExit', exitSchema);
