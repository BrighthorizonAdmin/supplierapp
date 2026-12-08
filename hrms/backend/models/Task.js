const mongoose = require('mongoose');

/** A task a manager (or HR) assigns to an employee. Cancelled tasks stay in the collection. */
const STATUSES = ['To do', 'In progress', 'Done', 'Cancelled'];
const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
const schema = new mongoose.Schema(
  {
    taskId: { type: String, required: true, unique: true }, // T101
    title: { type: String, required: true, trim: true, minlength: 2, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 4000, default: '' },
    priority: { type: String, enum: PRIORITIES, default: 'Medium' },
    due: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    status: { type: String, enum: STATUSES, default: 'To do', index: true },
    progress: { type: Number, min: 0, max: 100, default: 0 },
    completedAt: Date,
    history: [{ _id: false, at: { type: Date, default: Date.now }, by: String, action: String }],
  },
  { timestamps: true, collection: 'tasks' }
);

module.exports = mongoose.model('Task', schema);
module.exports.STATUSES = STATUSES;
module.exports.PRIORITIES = PRIORITIES;
