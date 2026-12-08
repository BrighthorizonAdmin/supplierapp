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
    rehire: { type: String, enum: ['Yes', 'No'], default: 'Yes' },
    status: { type: String, enum: ['Pending approval', 'Serving notice', 'Completed', 'Rejected', 'Withdrawn'], default: 'Serving notice', index: true },
    checklist: [{ _id: false, t: String, done: Boolean }],
    fnf: { status: { type: String, default: 'Not started' }, amt: { type: Number, default: 0 } },
    hist: [String],
    loginDisabled: { type: Boolean, default: false },
    completedAt: Date,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'employee_exits' }
);

module.exports = mongoose.model('EmployeeExit', exitSchema);
