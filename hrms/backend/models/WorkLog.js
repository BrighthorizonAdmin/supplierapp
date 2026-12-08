const mongoose = require('mongoose');

/** One timesheet entry (what the employee worked on). Submitted entries can be approved or rejected by the reporting manager. */
const schema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    task: { type: String, required: true, trim: true, maxlength: 200 },
    project: { type: String, trim: true, maxlength: 120, default: '' },
    start: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
    end: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
    hours: { type: Number, required: true, min: 0.1, max: 24 },
    status: { type: String, enum: ['Submitted', 'Approved', 'Rejected'], default: 'Submitted', index: true },
    review: { by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, at: Date, comment: { type: String, maxlength: 1000 } },
  },
  { timestamps: true, collection: 'work_logs' }
);
schema.index({ employee: 1, date: -1 });

module.exports = mongoose.model('WorkLog', schema);
