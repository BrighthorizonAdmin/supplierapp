const mongoose = require('mongoose');

/** A manager's approvals handed to someone else (a manager, HR or Admin) for a date range. Removing it keeps the record. */
const schema = new mongoose.Schema(
  {
    delegationId: { type: String, required: true, unique: true }, // DG101
    from: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    to: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    start: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    end: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    note: { type: String, maxlength: 200, default: '' },
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, removedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, removedAt: Date,
  },
  { timestamps: true, collection: 'leave_delegations' }
);
module.exports = mongoose.model('LeaveDelegation', schema);
