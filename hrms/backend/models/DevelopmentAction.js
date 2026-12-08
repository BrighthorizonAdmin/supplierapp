const mongoose = require('mongoose');
/** A development action (training, certification, mentoring, stretch assignment) for one employee. */
const schema = new mongoose.Schema(
  {
    devId: { type: String, required: true, unique: true }, // DV101
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    kind: { type: String, enum: ['Training', 'Certification', 'Mentoring', 'Stretch assignment'], required: true },
    action: { type: String, required: true, maxlength: 300 },
    due: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    status: { type: String, enum: ['Planned', 'In progress', 'Done', 'Dropped'], default: 'Planned' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, createdByName: String,
  },
  { timestamps: true, collection: 'development_actions' }
);
module.exports = mongoose.model('DevelopmentAction', schema);
