const mongoose = require('mongoose');
/** A performance improvement plan. Visible only to the employee, their reporting line and HR/Admin. Never deleted. */
const schema = new mongoose.Schema(
  {
    pipId: { type: String, required: true, unique: true }, // PIP101
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    reason: { type: String, required: true, maxlength: 2000 },
    actions: [{ type: String, maxlength: 300 }],
    start: { type: String, required: true }, end: { type: String, required: true },
    status: { type: String, enum: ['Active', 'Completed', 'Not met'], default: 'Active', index: true },
    checkins: [{ _id: false, date: String, by: String, note: { type: String, maxlength: 2000 } }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, createdByName: String,
  },
  { timestamps: true, collection: 'improvement_plans' }
);
module.exports = mongoose.model('ImprovementPlan', schema);
