const mongoose = require('mongoose');

/** A performance goal set for an employee. Removing a goal only sets status 'Removed'; history is kept. */
const schema = new mongoose.Schema(
  {
    goalId: { type: String, required: true, unique: true }, // G101
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    title: { type: String, required: true, trim: true, minlength: 2, maxlength: 240 },
    kpi: { type: String, trim: true, maxlength: 120, default: '' },
    target: { type: String, trim: true, maxlength: 60, default: '' },
    weight: { type: Number, min: 0, max: 100, default: 0 },
    progress: { type: Number, min: 0, max: 100, default: 0 },
    due: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    quarter: { type: String, match: /^Q[1-4] \d{4}$/, index: true }, // HR-037: goals per quarter; weights total at most 100% per person per quarter
    status: { type: String, enum: ['Active', 'Completed', 'Removed'], default: 'Active', index: true },
    setBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
    history: [{ _id: false, at: { type: Date, default: Date.now }, by: String, action: String }],
  },
  { timestamps: true, collection: 'goals' }
);

module.exports = mongoose.model('Goal', schema);
